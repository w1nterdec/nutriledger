import type { Db } from '../db/port';

export async function recordCount(db: Db): Promise<number> {
  const rows = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM meal_records WHERE deleted_at IS NULL');
  return rows[0]?.n ?? 0;
}

export async function itemCount(db: Db): Promise<number> {
  const rows = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM meal_items');
  return rows[0]?.n ?? 0;
}

export async function messageCount(db: Db): Promise<number> {
  const rows = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM messages');
  return rows[0]?.n ?? 0;
}

/** 核心表内容签名：判断只读类用例是否产生了变更 */
export async function entriesSignature(db: Db): Promise<Record<string, unknown>[]> {
  const records = await db.all('SELECT id, local_date, meal_type, note, deleted_at FROM meal_records ORDER BY id');
  const items = await db.all('SELECT id, record_id, name_snapshot, grams, categories FROM meal_items ORDER BY id');
  return [...(records as unknown as Record<string, unknown>[]), ...(items as unknown as Record<string, unknown>[])];
}
