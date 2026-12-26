import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { migrate } from './migrate';
import { entryTotals, type Snapshot } from '../domain/nutrition';

async function db() {
  const conn = openMemoryDb();
  await migrate(conn);
  return conn;
}

const now = '2026-12-26T12:00:00';

describe('快照不变性（不砍项）', () => {
  it('改库中食物的营养值，历史条目仍按入账时的快照算', async () => {
    const conn = await db();

    await conn.run(
      `INSERT INTO foods (id, name, name_norm, category, source, state, basis, kcal_100, protein_100, created_at, updated_at)
       VALUES ('cfct:TEST', '测试米饭', '测试米饭', 'grain_potato', 'cfct', 'cooked', 'per100g_edible', 116, 2.6, ?, ?)`,
      [now, now],
    );

    await conn.run(
      `INSERT INTO meal_entries
         (id, local_date, meal_type, eaten_at, food_id, food_name_snapshot, category_snapshot, source_snapshot,
          grams, snap_kcal_100, snap_protein_100, origin, created_at, updated_at)
       VALUES ('e1', '2026-12-26', 'lunch', ?, 'cfct:TEST', '测试米饭', 'grain_potato', 'cfct', 150, 116, 2.6, 'exact', ?, ?)`,
      [now, now, now],
    );

    // 库里的食物被改（用户改营养值 / 种子重导入覆盖）
    await conn.run("UPDATE foods SET kcal_100 = 200, protein_100 = 9, user_modified = 1 WHERE id = 'cfct:TEST'");

    const row = await conn.all<{ snap_kcal_100: number; snap_protein_100: number; food_name_snapshot: string; source_snapshot: string }>(
      "SELECT snap_kcal_100, snap_protein_100, food_name_snapshot, source_snapshot FROM meal_entries WHERE id = 'e1'",
    );
    const entry = row[0];
    expect(entry?.snap_kcal_100).toBe(116);
    expect(entry?.snap_protein_100).toBe(2.6);

    // 汇总也走快照，不是 JOIN 现查
    const snapshot: Snapshot = {
      kcal_100: entry?.snap_kcal_100 ?? null,
      protein_100: entry?.snap_protein_100 ?? null,
      fat_100: null,
      carb_100: null,
      fiber_100: null,
      sodium_100: null,
      calcium_100: null,
      iron_100: null,
      added_sugar_100: null,
    };
    expect(entryTotals(snapshot, 150).kcal).toBeCloseTo(174, 6);

    await conn.close();
  });

  it('删掉食物行后条目不消失（food_id 置空，快照留住）', async () => {
    const conn = await db();
    await conn.run(
      `INSERT INTO foods (id, name, name_norm, category, source, state, basis, kcal_100, created_at, updated_at)
       VALUES ('custom:X', '临时', '临时', 'other', 'custom', 'as_eaten', 'per100g_as_sold', 50, ?, ?)`,
      [now, now],
    );
    await conn.run(
      `INSERT INTO meal_entries
         (id, local_date, meal_type, eaten_at, food_id, food_name_snapshot, source_snapshot, grams, snap_kcal_100, origin, created_at, updated_at)
       VALUES ('e2', '2026-12-26', 'snack', ?, 'custom:X', '临时', 'custom', 100, 50, 'exact', ?, ?)`,
      [now, now, now],
    );
    await conn.run("DELETE FROM foods WHERE id = 'custom:X'");
    const rows = await conn.all<{ food_id: string | null; food_name_snapshot: string }>(
      "SELECT food_id, food_name_snapshot FROM meal_entries WHERE id = 'e2'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.food_id).toBeNull();
    expect(rows[0]?.food_name_snapshot).toBe('临时');
    await conn.close();
  });
});
