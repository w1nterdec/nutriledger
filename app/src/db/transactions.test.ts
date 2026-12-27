import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { migrate } from './migrate';
import { addEntries, copyDay, entriesOfDate, createCustomFood, getFood, type FoodRow } from './repo';
import { withTransaction, type Db } from './port';

async function fresh(): Promise<Db> {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

async function food(db: Db, name: string, kcal = 100): Promise<FoodRow> {
  const id = await createCustomFood(db, {
    name,
    category: 'other',
    kcal_100: kcal,
    protein_100: null,
    fat_100: null,
    carb_100: null,
    fiber_100: null,
    sodium_100: null,
  });
  const row = await getFood(db, id);
  if (!row) throw new Error('建食物失败');
  return row;
}

describe('多步写库的事务与幂等（P0-1）', () => {
  it('批入账中途失败整体回滚，不留半批', async () => {
    const db = await fresh();
    const a = await food(db, 'A');
    const b = await food(db, 'B');

    await expect(
      addEntries(
        db,
        [
          { food: a, grams: 100, key: 'k1' },
          { food: b, grams: 0, key: 'k2' }, // 非法克数：must rollback
        ],
        '2026-12-26',
        'lunch',
      ),
    ).rejects.toThrow();

    const rows = await entriesOfDate(db, '2026-12-26');
    expect(rows).toHaveLength(0);
  });

  it('同一批重试不重复入账（幂等 id）', async () => {
    const db = await fresh();
    const a = await food(db, 'A');
    const items = [{ food: a, grams: 100, key: 'k1' }];

    await addEntries(db, items, '2026-12-26', 'lunch');
    await addEntries(db, items, '2026-12-26', 'lunch');

    const rows = await entriesOfDate(db, '2026-12-26');
    expect(rows).toHaveLength(1);
  });

  it('复制昨天重复点两次也不重复', async () => {
    const db = await fresh();
    const a = await food(db, 'A');
    await addEntries(db, [{ food: a, grams: 100, key: 'x' }], '2026-12-25', 'dinner');

    await copyDay(db, '2026-12-25', '2026-12-26');
    await copyDay(db, '2026-12-25', '2026-12-26');

    const rows = await entriesOfDate(db, '2026-12-26');
    expect(rows).toHaveLength(1);
  });

  it('withTransaction 抛错后回滚，已提交的不受影响', async () => {
    const db = await fresh();
    await withTransaction(db, async () => {
      await db.run("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', 'now')");
    });
    await expect(
      withTransaction(db, async () => {
        await db.run("INSERT INTO settings (key, value, updated_at) VALUES ('k2', 'v', 'now')");
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const rows = await db.all<{ key: string }>('SELECT key FROM settings ORDER BY key');
    expect(rows.map((r) => r.key)).toEqual(['k']);
  });
});
