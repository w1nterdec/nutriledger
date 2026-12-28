import type { Db } from '../db/port';
import { outboxList, updateOutbox } from './store';

export interface OutboxItem {
  id: string;
  clientMsgId: string;
  conversationId: string;
  payloadJson: string;
  attempts: number;
  status: string;
  nextAttemptAt: string | null;
}

const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 30_000;

function backoff(attempts: number): string {
  const ms = BASE_BACKOFF_MS * 2 ** Math.min(attempts, 5);
  return new Date(Date.now() + ms).toISOString();
}

/**
 * 离线队列：到点的条目交给注入的解析器补跑；
 * 失败按指数退避，超过上限进 dead，等人工重试（不静默丢弃）。
 */
export async function processOutbox(
  db: Db,
  parse: (item: OutboxItem) => Promise<void>,
  at: Date = new Date(),
): Promise<{ processed: number; dead: number }> {
  const items = await outboxList(db, 'queued');
  let processed = 0;
  let dead = 0;
  for (const item of items) {
    if (item.nextAttemptAt && new Date(item.nextAttemptAt).getTime() > at.getTime()) continue;
    try {
      await parse(item);
      await updateOutbox(db, item.id, { status: 'done', attempts: item.attempts + 1, nextAttemptAt: null, lastError: null });
      processed += 1;
    } catch (error) {
      const attempts = item.attempts + 1;
      const isDead = attempts >= MAX_ATTEMPTS;
      await updateOutbox(db, item.id, {
        status: isDead ? 'dead' : 'queued',
        attempts,
        nextAttemptAt: isDead ? null : backoff(attempts),
        lastError: (error as Error).message,
      });
      if (isDead) dead += 1;
    }
  }
  return { processed, dead };
}

/** 人工重试：dead 回到 queued，退避清零 */
export async function retryOutbox(db: Db, id: string): Promise<boolean> {
  const rows = await outboxList(db, 'dead');
  const item = rows.find((row) => row.id === id);
  if (!item) return false;
  await updateOutbox(db, id, { status: 'queued', nextAttemptAt: null, lastError: null });
  return true;
}
