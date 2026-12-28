import type { Db } from '../db/port';
import { withTransaction } from '../db/port';
import { TOOL_DEFS, type ToolName, type Permission } from './tools';
import { decideMeal } from './mealTime';
import { synthConfidence, widthRatio, type Confidence } from './confidence';
import { coverageOfItems, type Category } from './categories';
import {
  audit,
  ensureTurn,
  findToolCallByKey,
  insertMealItem,
  insertMemoryFact,
  itemsOnDate,
  recordMeal,
  recordToolCall,
  revokeMemoryFact,
  searchFoodByName,
  upsertGoal,
  upsertPlan,
} from './store';

export interface ToolRequest {
  turnId: string;
  callIndex: number;
  tool: ToolName;
  args: unknown;
  conversationId: string;
  messageId?: string | null;
  /** must_confirm 类工具必须显式带上 */
  confirm?: boolean;
}

export interface ToolReceipt {
  ok: boolean;
  status: 'ok' | 'rejected' | 'failed';
  tool: ToolName;
  code: string;
  summary: string;
  payload?: unknown;
  idempotencyKey: string;
  needsConfirm: boolean;
}

const CODE_TEXT: Record<string, string> = {
  schema: '参数不合契约',
  permission: '这类操作必须先确认',
  duplicate: '这一调用已经执行过',
  failed: '执行失败',
};

interface HandlerCtx {
  db: Db;
  conversationId: string;
  messageId: string | null;
  /** 幂等键，审计行复用同一个键 */
  key: string;
}

function permissionGate(defPermission: Permission, confirm: boolean): { allow: boolean; dryRun: boolean; needsConfirm: boolean; code?: string } {
  switch (defPermission) {
    case 'auto':
      return { allow: true, dryRun: false, needsConfirm: false };
    case 'record_then_ask':
      return { allow: true, dryRun: false, needsConfirm: true };
    case 'ask_first':
      // 先问后记：带确认来就执行，不带就只出提案
      return confirm ? { allow: true, dryRun: false, needsConfirm: false } : { allow: false, dryRun: true, needsConfirm: true };
    case 'must_confirm':
      if (confirm) return { allow: true, dryRun: false, needsConfirm: false };
      return { allow: false, dryRun: true, needsConfirm: true, code: 'permission' };
  }
}

/** 先问后记的工具：只算不写，返回待确认的提案 */
async function dryRun(tool: ToolName, ctx: HandlerCtx, args: never): Promise<{ summary: string; payload?: unknown }> {
  if (tool === 'delete') {
    const id = (args as { record_id: string }).record_id;
    const rows = await ctx.db.all<{ id: string; local_date: string; meal_type: string }>(
      'SELECT id, local_date, meal_type FROM meal_records WHERE id = ? AND deleted_at IS NULL',
      [id],
    );
    if (!rows[0]) return { summary: '没找到这顿饭', payload: { recordId: id, found: false } };
    return { summary: `将删除 ${rows[0].local_date} 的${rows[0].meal_type}记录`, payload: { recordId: id, found: true } };
  }
  if (tool === 'forget') {
    const id = (args as { fact_id: string }).fact_id;
    const rows = await ctx.db.all<{ id: string; value: string }>('SELECT id, value FROM memory_facts WHERE id = ? AND revoked_at IS NULL', [id]);
    return { summary: rows[0] ? `将忘记「${rows[0].value}」` : '没找到这条记忆', payload: { factId: id, found: Boolean(rows[0]) } };
  }
  if (tool === 'set_goal') {
    const a = args as { kcal: number; protein_g?: number; fat_g?: number; carb_g?: number };
    return {
      summary: `把每日热量目标改为 ${a.kcal} kcal`,
      payload: { kcal: a.kcal, protein_g: a.protein_g ?? null, fat_g: a.fat_g ?? null, carb_g: a.carb_g ?? null },
    };
  }
  if (tool === 'correct') {
    const a = args as { record_id: string; changes: Record<string, unknown> };
    return { summary: `将修改 ${a.record_id}：${JSON.stringify(a.changes)}`, payload: a };
  }
  if (tool === 'plan') {
    const a = args as { date: string; focus?: Category[] };
    return { summary: `为 ${a.date} 拟一份排膳（确认后才写入）`, payload: { date: a.date, focus: a.focus ?? [] } };
  }
  return { summary: '需要确认后执行' };
}

async function runTool(tool: ToolName, ctx: HandlerCtx, args: never): Promise<{ summary: string; payload?: unknown }> {
  const { db } = ctx;

  if (tool === 'log') {
    const a = args as {
      items: { name: string; grams_low: number; grams_high: number; grams?: number; categories: Category[]; confidence?: string }[];
      meal_type?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
      note?: string;
    };
    const decision = decideMeal(a.note ?? a.items[0]?.name ?? '', a.meal_type ?? null);
    const recordId = crypto.randomUUID();
    await recordMeal(db, {
      id: recordId,
      localDate: decision.localDate,
      mealType: decision.mealType,
      sourceMessageId: ctx.messageId,
      sourceConversationId: ctx.conversationId || null,
      confidence: 'medium',
      basis: 'estimated',
      note: a.note ?? null,
    });
    const written: unknown[] = [];
    for (const item of a.items) {
      const food = await searchFoodByName(db, item.name);
      const point = item.grams ?? Math.round(item.grams_low + (item.grams_high - item.grams_low) * 0.6);
      const confidence: Confidence = synthConfidence({
        declared: item.confidence ?? null,
        match: food ? (food.user_modified === 1 ? 'exact' : 'alias') : 'none',
        ratio: widthRatio(item.grams_low, item.grams_high, point),
        categoryKnown: item.categories.length > 0,
      });
      await insertMealItem(db, {
        id: crypto.randomUUID(),
        recordId,
        foodId: food?.id ?? null,
        nameSnapshot: item.name,
        grams: point,
        categories: item.categories,
        kcal100: food?.kcal_100 ?? null,
        protein100: food?.protein_100 ?? null,
        fat100: food?.fat_100 ?? null,
        carb100: food?.carb_100 ?? null,
        fiber100: food?.fiber_100 ?? null,
        sodium100: food?.sodium_100 ?? null,
        confidence,
        origin: food ? 'exact' : 'estimated',
      });
      written.push({ name: item.name, grams: point, categories: item.categories, confidence, matched: Boolean(food) });
    }
    return {
      summary: `${decision.receipt}，写入 ${written.length} 项`,
      payload: { recordId, localDate: decision.localDate, mealType: decision.mealType, basis: decision.basis, items: written },
    };
  }

  if (tool === 'adjust') {
    const a = args as { item_id: string; grams: number };
    const rows = await db.all<{ id: string; grams: number; record_id: string }>('SELECT * FROM meal_items WHERE id = ?', [a.item_id]);
    if (!rows[0]) throw new Error('没找到这个条目');
    await audit(db, { id: crypto.randomUUID(), actor: 'agent', action: 'adjust', targetTable: 'meal_items', targetId: a.item_id, beforeJson: JSON.stringify({ grams: rows[0].grams }), idempotencyKey: ctx.key });
    await db.run('UPDATE meal_items SET grams = ? WHERE id = ?', [a.grams, a.item_id]);
    return { summary: `已把克数改为 ${a.grams} g`, payload: { itemId: a.item_id, grams: a.grams } };
  }

  if (tool === 'correct') {
    const a = args as { record_id: string; changes: { meal_type?: 'breakfast' | 'lunch' | 'dinner' | 'snack'; note?: string; grams?: number } };
    const rows = await db.all<{ id: string }>('SELECT id FROM meal_records WHERE id = ? AND deleted_at IS NULL', [a.record_id]);
    if (!rows[0]) throw new Error('没找到这顿饭');
    await audit(db, { id: crypto.randomUUID(), actor: 'agent', action: 'correct', targetTable: 'meal_records', targetId: a.record_id, beforeJson: JSON.stringify(a.changes), idempotencyKey: ctx.key });
    if (a.changes.meal_type) await db.run('UPDATE meal_records SET meal_type = ?, updated_at = ? WHERE id = ?', [a.changes.meal_type, new Date().toISOString(), a.record_id]);
    if (a.changes.note !== undefined) await db.run('UPDATE meal_records SET note = ?, updated_at = ? WHERE id = ?', [a.changes.note, new Date().toISOString(), a.record_id]);
    if (a.changes.grams) await db.run('UPDATE meal_items SET grams = ? WHERE record_id = ?', [a.changes.grams, a.record_id]);
    return { summary: '已按你的更正修改', payload: { recordId: a.record_id, changes: a.changes } };
  }

  if (tool === 'delete') {
    const a = args as { record_id: string };
    const rows = await db.all<{ id: string; local_date: string; meal_type: string }>('SELECT * FROM meal_records WHERE id = ? AND deleted_at IS NULL', [a.record_id]);
    if (!rows[0]) throw new Error('没找到这顿饭');
    await audit(db, { id: crypto.randomUUID(), actor: 'agent', action: 'delete', targetTable: 'meal_records', targetId: a.record_id, beforeJson: JSON.stringify(rows[0]), idempotencyKey: ctx.key });
    await db.run('UPDATE meal_records SET deleted_at = ? WHERE id = ?', [new Date().toISOString(), a.record_id]);
    return { summary: `已删除 ${rows[0].local_date} 的记录`, payload: { recordId: a.record_id } };
  }

  if (tool === 'query_analysis') {
    const a = args as { date?: string; scope?: 'day' | 'week' };
    const date = a.date ?? new Date().toISOString().slice(0, 10);
    const items = await itemsOnDate(db, date);
    const coverage = coverageOfItems(date, items);
    const kcal = items.reduce((sum, item) => sum + (item.kcal_100 === null ? 0 : (item.kcal_100 * item.grams) / 100), 0);
    return {
      summary: `今日品类 ${coverage.covered}/${coverage.total}，缺口：${coverage.missing.length}`,
      payload: { date, scope: a.scope ?? 'day', coverage, kcal: Math.round(kcal), items: items.length },
    };
  }

  if (tool === 'plan') {
    const a = args as { date: string; focus?: Category[]; accept?: boolean };
    const payload = { date: a.date, focus: a.focus ?? [], swaps: [] as unknown[] };
    if (a.accept) {
      await upsertPlan(db, { id: crypto.randomUUID(), localDate: a.date, status: 'accepted', payloadJson: JSON.stringify(payload) });
      return { summary: `已接受 ${a.date} 的排膳`, payload: { date: a.date, accepted: true } };
    }
    return { summary: `为 ${a.date} 拟好排膳，确认后写入`, payload: { date: a.date, accepted: false } };
  }

  if (tool === 'remember') {
    const a = args as { kind: 'allergy' | 'preference' | 'habit' | 'fact'; subject: string; predicate: string; value: string };
    await insertMemoryFact(db, {
      id: crypto.randomUUID(),
      kind: a.kind,
      subject: a.subject,
      predicate: a.predicate,
      value: a.value,
      sourceMessageId: ctx.messageId,
      confidence: 'high',
    });
    return { summary: `记住了：${a.subject} ${a.predicate} ${a.value}`, payload: { kind: a.kind, subject: a.subject } };
  }

  if (tool === 'set_goal') {
    const a = args as { kcal: number; protein_g?: number; fat_g?: number; carb_g?: number; basis?: string };
    const today = new Date().toISOString().slice(0, 10);
    await upsertGoal(db, { id: `goal:${today}`, effectiveFrom: today, kcal: a.kcal, proteinG: a.protein_g ?? null, fatG: a.fat_g ?? null, carbG: a.carb_g ?? null, basisJson: JSON.stringify({ source: 'agent', basis: a.basis ?? null }) });
    return { summary: `目标已更新为 ${a.kcal} kcal`, payload: { kcal: a.kcal } };
  }

  if (tool === 'forget') {
    const a = args as { fact_id: string };
    const ok = await revokeMemoryFact(db, a.fact_id);
    return { summary: ok ? '已忘记这条' : '没找到这条记忆', payload: { factId: a.fact_id, revoked: ok } };
  }

  throw new Error(`未实现的工具：${tool}`);
}

/**
 * 执行一次工具调用：契约校验 → 权限分级 → 幂等 → SAVEPOINT 事务 → 审计。
 * 回复只用执行器回执，模型自由文本里的营养数字一律不进库。
 */
async function existingMessageId(db: Db, id: string | null): Promise<string | null> {
  if (!id) return null;
  const rows = await db.all<{ id: string }>('SELECT id FROM messages WHERE id = ?', [id]);
  return rows[0]?.id ?? null;
}

async function existingConversationId(db: Db, id: string): Promise<string | null> {
  const rows = await db.all<{ id: string }>('SELECT id FROM conversations WHERE id = ?', [id]);
  return rows[0]?.id ?? null;
}

export async function executeTool(db: Db, request: ToolRequest): Promise<ToolReceipt> {
  const def = TOOL_DEFS[request.tool];
  if (!def) {
    return { ok: false, status: 'rejected', tool: request.tool, code: 'schema', summary: '未知工具', idempotencyKey: '', needsConfirm: false };
  }
  const key = `${request.turnId}:${request.callIndex}`;

  const existing = await findToolCallByKey(db, key);
  if (existing) {
    return {
      ok: existing.status === 'ok',
      status: (existing.status as ToolReceipt['status']) ?? 'failed',
      tool: request.tool,
      code: existing.errorCode ?? 'duplicate',
      summary: '这一调用已经执行过，直接复用上次结果',
      payload: existing.resultJson ? JSON.parse(existing.resultJson) : undefined,
      idempotencyKey: key,
      needsConfirm: false,
    };
  }

  const parsed = def.schema.safeParse(request.args);
  if (!parsed.success) {
    return {
      ok: false,
      status: 'rejected',
      tool: request.tool,
      code: 'schema',
      summary: CODE_TEXT.schema ?? '参数不合契约',
      payload: { issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) },
      idempotencyKey: key,
      needsConfirm: false,
    };
  }

  const gate = permissionGate(def.permission, Boolean(request.confirm));
  if (gate.code === 'permission') {
    return {
      ok: false,
      status: 'rejected',
      tool: request.tool,
      code: 'permission',
      summary: CODE_TEXT.permission ?? '这类操作必须先确认',
      idempotencyKey: key,
      needsConfirm: true,
    };
  }

  const messageId = await existingMessageId(db, request.messageId ?? null);
  await ensureTurn(db, { id: request.turnId, conversationId: request.conversationId, messageId });
  const conversationId = await existingConversationId(db, request.conversationId);
  const ctx: HandlerCtx = { db, conversationId: conversationId ?? '', messageId, key };

  if (!gate.allow) {
    const dry = await dryRun(request.tool, ctx, parsed.data as never);
    return { ok: true, status: 'ok', tool: request.tool, code: 'needs_confirm', summary: dry.summary, payload: dry.payload, idempotencyKey: key, needsConfirm: true };
  }

  try {
    let result: { summary: string; payload?: unknown } = { summary: '' };
    await withTransaction(db, async () => {
      result = await runTool(request.tool, ctx, parsed.data as never);
      await recordToolCall(db, {
        id: crypto.randomUUID(),
        turnId: request.turnId,
        callIndex: request.callIndex,
        tool: request.tool,
        argsJson: JSON.stringify(parsed.data),
        status: 'ok',
        resultJson: JSON.stringify({ summary: result.summary, payload: result.payload }),
        idempotencyKey: key,
      });
    });
    return {
      ok: true,
      status: 'ok',
      tool: request.tool,
      code: 'ok',
      summary: result.summary,
      payload: result.payload,
      idempotencyKey: key,
      needsConfirm: gate.needsConfirm,
    };
  } catch (error) {
    await recordToolCall(db, {
      id: crypto.randomUUID(),
      turnId: request.turnId,
      callIndex: request.callIndex,
      tool: request.tool,
      argsJson: JSON.stringify(parsed.data),
      status: 'failed',
      errorCode: 'failed',
      idempotencyKey: `${key}:error`,
    }).catch(() => undefined);
    return {
      ok: false,
      status: 'failed',
      tool: request.tool,
      code: 'failed',
      summary: `${CODE_TEXT.failed ?? '执行失败'}：${(error as Error).message}`,
      idempotencyKey: key,
      needsConfirm: false,
    };
  }
}
