import type { Db } from '../db/port';
import { withTransaction } from '../db/port';

const now = (): string => new Date().toISOString();

export async function ensureConversation(db: Db, id: string, title?: string): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)`,
    [id, title ?? null, now(), now()],
  );
  await db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [now(), id]);
}

export async function insertMessage(db: Db, row: {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  kind: 'text' | 'voice' | 'photo' | 'card';
  rawText: string;
  clientMsgId: string;
  turnId?: string | null;
}): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO messages (id, conversation_id, role, kind, raw_text, client_msg_id, turn_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.conversationId, row.role, row.kind, row.rawText, row.clientMsgId, row.turnId ?? null, now()],
  );
}

export async function insertTurn(db: Db, row: {
  id: string;
  conversationId: string;
  messageId: string;
  inputKinds: string;
  model?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  latencyMs?: number | null;
}): Promise<void> {
  await db.run(
    `INSERT INTO agent_turns (id, conversation_id, message_id, input_kinds, model, prompt_tokens, completion_tokens, latency_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.conversationId, row.messageId, row.inputKinds, row.model ?? null, row.promptTokens ?? null, row.completionTokens ?? null, row.latencyMs ?? null, now()],
  );
}

export async function ensureTurn(db: Db, row: { id: string; conversationId: string; messageId: string | null; inputKinds?: string }): Promise<void> {
  await ensureConversation(db, row.conversationId);
  await db.run(
    `INSERT OR IGNORE INTO agent_turns (id, conversation_id, message_id, input_kinds, created_at) VALUES (?, ?, ?, ?, ?)`,
    [row.id, row.conversationId, row.messageId, row.inputKinds ?? 'text', now()],
  );
}

export interface ToolCallRow {
  id: string;
  resultJson: string | null;
  status: string;
  errorCode: string | null;
}

export async function findToolCallByKey(db: Db, key: string): Promise<ToolCallRow | null> {
  const rows = await db.all<ToolCallRow>('SELECT id, result_json AS resultJson, status, error_code AS errorCode FROM tool_calls WHERE idempotency_key = ?', [key]);
  return rows[0] ?? null;
}

export async function recordToolCall(db: Db, row: {
  id: string;
  turnId: string;
  callIndex: number;
  tool: string;
  argsJson: string;
  status: 'ok' | 'rejected' | 'failed';
  resultJson?: string | null;
  errorCode?: string | null;
  idempotencyKey: string;
}): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO tool_calls
       (id, turn_id, call_index, tool, args_json, status, result_json, error_code, idempotency_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.turnId, row.callIndex, row.tool, row.argsJson, row.status, row.resultJson ?? null, row.errorCode ?? null, row.idempotencyKey, now()],
  );
}

export async function audit(db: Db, row: {
  id: string;
  actor: 'user' | 'agent' | 'system';
  action: string;
  targetTable: string;
  targetId?: string | null;
  beforeJson?: string | null;
  afterJson?: string | null;
  idempotencyKey: string;
}): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO audit_log
       (id, actor, action, target_table, target_id, before_json, after_json, idempotency_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.actor, row.action, row.targetTable, row.targetId ?? null, row.beforeJson ?? null, row.afterJson ?? null, row.idempotencyKey, now()],
  );
}

export async function auditByIdempotencyKey(db: Db, key: string): Promise<string | null> {
  const rows = await db.all<{ id: string }>('SELECT id FROM audit_log WHERE idempotency_key = ?', [key]);
  return rows[0]?.id ?? null;
}

/** 按审计行撤销：用 before_json 还原（before 为空则删除该行） */
export async function undoAudit(db: Db, auditId: string): Promise<{ ok: boolean; reason?: string }> {
  const rows = await db.all<{
    id: string; action: string; target_table: string; target_id: string | null; before_json: string | null;
  }>('SELECT * FROM audit_log WHERE id = ?', [auditId]);
  const row = rows[0];
  if (!row) return { ok: false, reason: '没有这条审计记录' };
  const table = row.target_table;
  const id = row.target_id;
  if (!id) return { ok: false, reason: '这条审计没有记录目标 id，无法撤销' };

  await withTransaction(db, async () => {
    const existing = await db.all<{ id: string }>(`SELECT id FROM ${table} WHERE id = ?`, [id]);
    const before = row.before_json ? (JSON.parse(row.before_json) as Record<string, unknown>) : null;
    if (!before) {
      if (existing[0]) await db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
      return;
    }
    if (existing[0]) {
      const cols = Object.keys(before);
      const assignments = cols.map((c) => `${c} = ?`).join(', ');
      await db.run(`UPDATE ${table} SET ${assignments} WHERE id = ?`, [...cols.map((c) => (before[c] as string | number | null) ?? null), id]);
    } else {
      const cols = Object.keys(before);
      await db.run(
        `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        cols.map((c) => (before[c] as string | number | null) ?? null),
      );
    }
  });
  return { ok: true };
}

export async function recordMeal(db: Db, row: {
  id: string;
  localDate: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  sourceMessageId?: string | null;
  sourceConversationId?: string | null;
  confidence: 'high' | 'medium' | 'low';
  basis: 'exact' | 'estimated';
  sourceText?: string | null;
  note?: string | null;
}): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO meal_records
       (id, local_date, meal_type, source_message_id, source_conversation_id, confidence, basis, source_text, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.localDate, row.mealType, row.sourceMessageId ?? null, row.sourceConversationId ?? null, row.confidence, row.basis, row.sourceText ?? null, row.note ?? null, now(), now()],
  );
}

export async function insertMealItem(db: Db, row: {
  id: string;
  recordId: string;
  foodId: string | null;
  nameSnapshot: string;
  grams: number;
  categories: string[];
  kcal100?: number | null;
  protein100?: number | null;
  fat100?: number | null;
  carb100?: number | null;
  fiber100?: number | null;
  sodium100?: number | null;
  confidence: 'high' | 'medium' | 'low';
  origin: 'exact' | 'estimated';
}): Promise<void> {
  await db.run(
    `INSERT INTO meal_items
       (id, record_id, food_id, name_snapshot, grams, categories, kcal_100, protein_100, fat_100, carb_100, fiber_100, sodium_100, confidence, origin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id, row.recordId, row.foodId, row.nameSnapshot, row.grams, JSON.stringify(row.categories),
      row.kcal100 ?? null, row.protein100 ?? null, row.fat100 ?? null, row.carb100 ?? null,
      row.fiber100 ?? null, row.sodium100 ?? null, row.confidence, row.origin, now(),
    ],
  );
}

export async function itemsOnDate(db: Db, date: string): Promise<{ record_id: string; categories: string; name_snapshot: string; grams: number; kcal_100: number | null }[]> {
  return db.all(
    `SELECT mi.record_id, mi.categories, mi.name_snapshot, mi.grams, mi.kcal_100
       FROM meal_items mi JOIN meal_records mr ON mr.id = mi.record_id
      WHERE mr.local_date = ? AND mr.deleted_at IS NULL`,
    [date],
  );
}

export async function recordsOnDate(db: Db, date: string): Promise<{ id: string; meal_type: string; confidence: string; basis: string }[]> {
  return db.all('SELECT * FROM meal_records WHERE local_date = ? AND deleted_at IS NULL', [date]);
}

export interface FoodHit {
  id: string;
  name: string;
  category: string;
  kcal_100: number | null;
  protein_100: number | null;
  fat_100: number | null;
  carb_100: number | null;
  fiber_100: number | null;
  sodium_100: number | null;
  user_modified: number;
}

/** 本地候选清单（无模型时的确定性匹配池） */
export async function listFoodCandidates(db: Db): Promise<{ name: string; category: string }[]> {
  const rows = await db.all<{ name: string; category: string }>(
    "SELECT name, category FROM foods WHERE archived = 0 ORDER BY user_modified DESC, pinned DESC LIMIT 500",
  );
  return rows;
}

export async function searchFoodByName(db: Db, name: string): Promise<FoodHit | null> {
  const norm = name.toLowerCase();
  const exact = await db.all(
    `SELECT f.* FROM foods f LEFT JOIN food_aliases a ON a.food_id = f.id
      WHERE f.archived = 0 AND (f.name_norm = ? OR a.alias_norm = ?)
      ORDER BY f.user_modified DESC, f.pinned DESC LIMIT 1`,
    [norm, norm],
  );
  if (exact[0]) return (exact[0] as never) ?? null;
  const fuzzy = await db.all(
    `SELECT f.* FROM foods f WHERE f.archived = 0 AND (f.name_norm LIKE ? OR f.name LIKE ?)
      ORDER BY f.user_modified DESC, f.pinned DESC LIMIT 1`,
    [`%${name}%`, `%${name}%`],
  );
  return (fuzzy[0] as unknown as FoodHit) ?? null;
}

export async function insertMemoryFact(db: Db, row: {
  id: string;
  kind: 'allergy' | 'preference' | 'habit' | 'fact';
  subject: string;
  predicate: string;
  value: string;
  sourceMessageId?: string | null;
  confidence: 'high' | 'medium' | 'low';
}): Promise<void> {
  await db.run(
    `INSERT INTO memory_facts (id, kind, subject, predicate, value, source_message_id, confidence, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.kind, row.subject, row.predicate, row.value, row.sourceMessageId ?? null, row.confidence, now()],
  );
}

export async function revokeMemoryFact(db: Db, factId: string): Promise<boolean> {
  const rows = await db.all<{ id: string }>('SELECT id FROM memory_facts WHERE id = ? AND revoked_at IS NULL', [factId]);
  if (!rows[0]) return false;
  await db.run('UPDATE memory_facts SET revoked_at = ? WHERE id = ?', [now(), factId]);
  return true;
}

export async function upsertGoal(db: Db, row: {
  id: string;
  effectiveFrom: string;
  kcal: number;
  proteinG?: number | null;
  fatG?: number | null;
  carbG?: number | null;
  basisJson?: string | null;
}): Promise<void> {
  await db.run(
    `INSERT OR REPLACE INTO goals
       (id, effective_from, kcal, kcal_low, kcal_high, protein_g, fat_g, carb_g, fiber_g, sodium_mg, calcium_mg, iron_mg, basis_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 25, 2000, 800, 12, ?, ?)`,
    [row.id, row.effectiveFrom, row.kcal, Math.round(row.kcal * 0.9), Math.round(row.kcal * 1.1), row.proteinG ?? null, row.fatG ?? null, row.carbG ?? null, row.basisJson ?? '{"source":"agent"}', now()],
  );
}

export async function upsertPlan(db: Db, row: {
  id: string;
  localDate: string;
  status: 'proposed' | 'accepted' | 'rejected' | 'done';
  payloadJson: string;
}): Promise<void> {
  await db.run(
    `INSERT INTO meal_plans (id, local_date, status, payload_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, payload_json = excluded.payload_json, updated_at = excluded.updated_at`,
    [row.id, row.localDate, row.status, row.payloadJson, now(), now()],
  );
}

export async function enqueueOutbox(db: Db, row: {
  id: string;
  clientMsgId: string;
  conversationId: string;
  payloadJson: string;
  nextAttemptAt?: string | null;
}): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO outbox (id, client_msg_id, conversation_id, payload_json, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'queued', 0, ?, ?, ?)`,
    [row.id, row.clientMsgId, row.conversationId, row.payloadJson, row.nextAttemptAt ?? null, now(), now()],
  );
}

export interface OutboxRow {
  id: string;
  clientMsgId: string;
  conversationId: string;
  payloadJson: string;
  attempts: number;
  status: string;
  nextAttemptAt: string | null;
}

export async function outboxList(db: Db, status?: string): Promise<OutboxRow[]> {
  const sql =
    'SELECT id, client_msg_id AS clientMsgId, conversation_id AS conversationId, payload_json AS payloadJson, attempts, status, next_attempt_at AS nextAttemptAt FROM outbox';
  if (status) return db.all(`${sql} WHERE status = ? ORDER BY created_at`, [status]);
  return db.all(`${sql} ORDER BY created_at`);
}

export async function updateOutbox(db: Db, id: string, patch: { status?: string; attempts?: number; nextAttemptAt?: string | null; lastError?: string | null }): Promise<void> {
  const sets: string[] = [];
  const params: (string | number)[] = [];
  const map: Record<string, string> = { status: 'status', attempts: 'attempts', nextAttemptAt: 'next_attempt_at', lastError: 'last_error' };
  for (const key of Object.keys(map)) {
    if (key in patch) {
      sets.push(`${map[key]} = ?`);
      params.push((patch as Record<string, unknown>)[key] as string | number);
    }
  }
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  params.push(now(), id);
  await db.run(`UPDATE outbox SET ${sets.join(', ')} WHERE id = ?`, params);
}

/** 用量记账（P1-2）：每次模型调用落库，成功失败中断都记 */
export async function recordUsage(db: Db, row: {
  id: string;
  at?: string;
  provider: string;
  model: string;
  promptTokens?: number | null;
  completionTokens?: number | null;
  hasImage?: boolean;
  turnId?: string | null;
  clientMsgId?: string | null;
  status: 'ok' | 'failed' | 'interrupted';
  estimated?: boolean;
}): Promise<void> {
  await db.run(
    `INSERT INTO model_usage (id, at, provider, model, prompt_tokens, completion_tokens, has_image, turn_id, client_msg_id, status, estimated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      row.id, row.at ?? now(), row.provider, row.model, row.promptTokens ?? null, row.completionTokens ?? null,
      row.hasImage ? 1 : 0, row.turnId ?? null, row.clientMsgId ?? null, row.status, row.estimated ? 1 : 0,
    ],
  );
}

export interface UsageSummary {
  calls: number;
  promptTokens: number;
  completionTokens: number;
  images: number;
  failed: number;
  byDay: Record<string, { calls: number; promptTokens: number; completionTokens: number }>;
}

export async function usageSummary(db: Db): Promise<UsageSummary> {
  const rows = await db.all<{ at: string; prompt_tokens: number | null; completion_tokens: number | null; has_image: number; status: string }>(
    'SELECT at, prompt_tokens, completion_tokens, has_image, status FROM model_usage ORDER BY at',
  );
  const byDay: UsageSummary['byDay'] = {};
  let promptTokens = 0;
  let completionTokens = 0;
  let images = 0;
  let failed = 0;
  for (const row of rows) {
    const day = row.at.slice(0, 10);
    const bucket = byDay[day] ?? { calls: 0, promptTokens: 0, completionTokens: 0 };
    bucket.calls += 1;
    bucket.promptTokens += row.prompt_tokens ?? 0;
    bucket.completionTokens += row.completion_tokens ?? 0;
    byDay[day] = bucket;
    promptTokens += row.prompt_tokens ?? 0;
    completionTokens += row.completion_tokens ?? 0;
    if (row.has_image) images += 1;
    if (row.status !== 'ok') failed += 1;
  }
  return { calls: rows.length, promptTokens, completionTokens, images, failed, byDay };
}

/**
 * 删除全部（S9）：两重确认缺一不可——
 * 第一重 confirmPhrase 必须逐字等于 DELETE_ALL，第二重 credentialsConfirmed 决定是否连带凭据。
 */
export async function deleteAllData(
  db: Db,
  options: { confirmPhrase: string; credentialsConfirmed: boolean },
): Promise<{ records: number; items: number; attachments: number; plans: number; memory: number; usage: number; outbox: number; settingsCleared: number }> {
  if (options.confirmPhrase !== 'DELETE_ALL') {
    throw new Error('第一重确认未通过：需要逐字输入 DELETE_ALL');
  }
  const count = async (table: string): Promise<number> => {
    const rows = await db.all<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
    return rows[0]?.n ?? 0;
  };
  const before = {
    records: await count('meal_records'),
    items: await count('meal_items'),
    attachments: await count('attachments'),
    plans: await count('meal_plans'),
    memory: await count('memory_facts'),
    usage: await count('model_usage'),
    outbox: await count('outbox'),
    settingsCleared: await count('settings'),
  };
  // 原话随消息走修订链，不物理删；这里只清记录与分析产物
  await db.run('DELETE FROM meal_items');
  await db.run('DELETE FROM meal_records');
  await db.run('DELETE FROM meal_plans');
  await db.run('DELETE FROM memory_facts');
  await db.run('DELETE FROM model_usage');
  await db.run('DELETE FROM outbox');
  if (options.credentialsConfirmed) {
    await db.run("DELETE FROM settings WHERE key LIKE 'ai.%'");
  }
  return before;
}

export interface LibraryRow {
  id: string;
  name: string;
  date: string;
  mealType: string;
  grams: number;
  kcal: number | null;
  origin: string;
  confidence: string;
  /** 来源：你说的 / 拍照识别 / 语音 */
  source: string;
}

/** 存储库账本（帧6）：记录行 + 来源留痕，前端只渲染不算 */
export async function libraryRows(db: Db, limit = 100): Promise<LibraryRow[]> {
  return db.all<LibraryRow>(
    `SELECT mi.id AS id, mi.name_snapshot AS name, mr.local_date AS date, mr.meal_type AS mealType,
            mi.grams AS grams,
            CASE WHEN mi.kcal_100 IS NULL THEN NULL ELSE ROUND(mi.kcal_100 * mi.grams / 100) END AS kcal,
            mi.origin AS origin, mi.confidence AS confidence,
            CASE m.kind WHEN 'voice' THEN '语音' WHEN 'photo' THEN '拍照识别' ELSE '你说的' END AS source
       FROM meal_items mi
       JOIN meal_records mr ON mr.id = mi.record_id
       LEFT JOIN messages m ON m.id = mr.source_message_id
      WHERE mr.deleted_at IS NULL
      ORDER BY mr.created_at DESC, mi.created_at DESC LIMIT ?`,
    [limit],
  );
}

export function sourceLabel(row: { date: string; mealType: string; source?: string }): string {
  const meal = row.mealType === 'breakfast' ? '早餐' : row.mealType === 'lunch' ? '午餐' : row.mealType === 'dinner' ? '晚餐' : '加餐';
  return `${row.date.slice(5).replace('-', '月')}日${meal} · ${row.source ?? '你说的'}`;
}

export async function insertAttachment(db: Db, row: {
  id: string;
  messageId: string;
  kind: 'photo' | 'audio';
  path: string;
  bytes: number;
  mime: string;
  exifStripped?: boolean;
}): Promise<void> {
  await db.run(
    `INSERT INTO attachments (id, message_id, kind, path, bytes, mime, exif_stripped, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [row.id, row.messageId, row.kind, row.path, row.bytes, row.mime, row.exifStripped === false ? 0 : 1, now()],
  );
}

/** S5 撤销：本轮工具调用与记录走修订链作废，原话保留（只读约束） */
export async function revokeVoiceTurn(db: Db, turnId: string, recordIds: readonly string[]): Promise<void> {
  await db.run('DELETE FROM tool_calls WHERE turn_id = ?', [turnId]);
  for (const recordId of recordIds) {
    const rows = await db.all<{ id: string }>('SELECT id FROM meal_records WHERE id = ? AND deleted_at IS NULL', [recordId]);
    if (!rows[0]) continue;
    await audit(db, {
      id: crypto.randomUUID(), actor: 'user', action: 'revoke', targetTable: 'meal_records',
      targetId: recordId, beforeJson: JSON.stringify({ revokedBy: 'undo_window' }), idempotencyKey: `${turnId}:revoke`,
    });
    await db.run('UPDATE meal_records SET deleted_at = ? WHERE id = ?', [now(), recordId]);
  }
}

/** 语音同意（版本化，文案变更需重新征得） */
export async function getVoiceConsent(db: Db): Promise<{ consentedAt: string; version: string } | null> {
  const rows = await db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'voice.consent'");
  if (!rows[0]) return null;
  try {
    return JSON.parse(rows[0].value) as { consentedAt: string; version: string };
  } catch {
    return null;
  }
}

export async function setVoiceConsent(db: Db, consent: { consentedAt: string; version: string } | null): Promise<void> {
  if (consent === null) {
    await db.run("DELETE FROM settings WHERE key = 'voice.consent'");
    return;
  }
  await db.run(
    "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('voice.consent', ?, ?)",
    [JSON.stringify(consent), now()],
  );
}
