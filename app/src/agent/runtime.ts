import type { Db } from '../db/port';
import { ensureConversation, insertMessage, itemsOnDate, enqueueOutbox } from './store';
import { coverageOfItems, type Category } from './categories';

export interface IngestInput {
  conversationId: string;
  clientMsgId: string;
  role: 'user' | 'assistant' | 'system';
  kind: 'text' | 'voice' | 'photo' | 'card';
  text: string;
  /** 断网时先落 outbox，按原始时间补解析 */
  online?: boolean;
}

export interface IngestResult {
  messageId: string;
  queued: boolean;
  outboxId?: string;
}

/** 先落原文，再谈解析：断网也只丢解析，不丢原文 */
export async function ingest(db: Db, input: IngestInput): Promise<IngestResult> {
  const online = input.online ?? true;
  await ensureConversation(db, input.conversationId);
  const messageId = crypto.randomUUID();
  await insertMessage(db, {
    id: messageId,
    conversationId: input.conversationId,
    role: input.role,
    kind: input.kind,
    rawText: input.text,
    clientMsgId: input.clientMsgId,
  });

  if (!online) {
    const outboxId = crypto.randomUUID();
    await enqueueOutbox(db, {
      id: outboxId,
      clientMsgId: input.clientMsgId,
      conversationId: input.conversationId,
      payloadJson: JSON.stringify({ messageId, kind: input.kind, text: input.text, at: new Date().toISOString() }),
    });
    return { messageId, queued: true, outboxId };
  }
  return { messageId, queued: false };
}

export type Route = 'model' | 'queued' | 'local_only';

/** PreRouter：决定这一步要不要过模型 */
export function preRoute(input: { online: boolean; hasPhoto: boolean; text: string }): Route {
  if (!input.online) return 'queued';
  if (!input.text.trim() && !input.hasPhoto) return 'local_only';
  return 'model';
}

export interface Context {
  messages: { role: 'user' | 'assistant' | 'system'; text: string }[];
  facts: { kind: string; subject: string; predicate: string; value: string }[];
  coverage: { date: string; covered: number; total: number; missing: Category[] };
}

/** 最小上下文：最近 8 条 + 有效记忆 + 今日品类覆盖 */
export async function buildContext(db: Db, conversationId: string, today: string): Promise<Context> {
  const rows = await db.all<{ role: string; raw_text: string }>(
    'SELECT role, raw_text FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 8',
    [conversationId],
  );
  const facts = await db.all<{ kind: string; subject: string; predicate: string; value: string }>(
    'SELECT kind, subject, predicate, value FROM memory_facts WHERE revoked_at IS NULL ORDER BY created_at DESC LIMIT 12',
  );
  const items = await itemsOnDate(db, today);
  return {
    messages: rows.reverse().map((r) => ({ role: r.role as Context['messages'][number]['role'], text: r.raw_text })),
    facts,
    coverage: coverageOfItems(today, items),
  };
}

export type TurnState = 'idle' | 'awaiting_model' | 'tool_pending' | 'needs_confirm' | 'done' | 'error';

export interface Turn {
  id: string;
  conversationId: string;
  messageId: string;
  state: TurnState;
}

export function startTurn(conversationId: string, messageId: string): Turn {
  return { id: crypto.randomUUID(), conversationId, messageId, state: 'awaiting_model' };
}

export function transition(turn: Turn, next: TurnState): Turn {
  const allowed: Record<TurnState, TurnState[]> = {
    idle: ['awaiting_model'],
    awaiting_model: ['tool_pending', 'done', 'error'],
    tool_pending: ['needs_confirm', 'done', 'error'],
    needs_confirm: ['tool_pending', 'done', 'error'],
    done: [],
    error: ['awaiting_model'],
  };
  if (!allowed[turn.state].includes(next)) {
    throw new Error(`状态机不允许 ${turn.state} → ${next}`);
  }
  return { ...turn, state: next };
}

export interface CardPayload {
  kind: 'coverage' | 'log_receipt' | 'plan' | 'text';
  title: string;
  body: string;
  /** 品类 chips：今日卡主显 */
  chips?: { label: string; covered: boolean }[];
}

/** 回复卡片 payload：品类卡为主，数字只来自执行器回执 */
export function coverageCard(coverage: { covered: number; total: number; coveredList: Category[]; missing: Category[] }, labels: Record<Category, string>): CardPayload {
  const chips = [...coverage.coveredList, ...coverage.missing].map((c) => ({ label: labels[c], covered: coverage.coveredList.includes(c) }));
  return {
    kind: 'coverage',
    title: `今日品类 ${coverage.covered}/${coverage.total}`,
    body: coverage.missing.length > 0 ? `还缺：${coverage.missing.map((c) => labels[c]).join('、')}` : '十类都齐了',
    chips,
  };
}
