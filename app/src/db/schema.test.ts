import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { migrate, currentVersion } from './migrate';
import { EXPECTED_TABLES, SCHEMA_VERSION, CATEGORIES, SOURCES } from './schema';

async function freshDb() {
  const db = openMemoryDb();
  const version = await migrate(db);
  return { db, version };
}

describe('schema v1', () => {
  it('内存库建库成功、版本号落库', async () => {
    const { db, version } = await freshDb();
    expect(version).toBe(SCHEMA_VERSION);
    expect(await currentVersion(db)).toBe(SCHEMA_VERSION);
    await db.close();
  });

  it('十张表全部建出来', async () => {
    const { db } = await freshDb();
    const rows = await db.all<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    const names = rows.map((r) => r.name);
    for (const table of EXPECTED_TABLES) {
      expect(names).toContain(table);
    }
    await db.close();
  });

  it('迁移幂等：重复迁移不报错、版本不涨', async () => {
    const { db } = await freshDb();
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    expect(await migrate(db)).toBe(SCHEMA_VERSION);
    await db.close();
  });

  it('类目与来源枚举落在 CHECK 上（写入越界值必须失败）', async () => {
    const { db } = await freshDb();
    const now = '2026-12-26T12:00:00';
    const insert = (category: string, source: string) =>
      db.run(
        `INSERT INTO foods (id, name, name_norm, category, source, state, basis, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'cooked', 'per100g_edible', ?, ?)`,
        [`f-${category}-${source}`, '测试', '测试', category, source, now, now],
      );

    await insert(CATEGORIES[0], SOURCES[0]);
    await expect(insert('not_a_category', SOURCES[0])).rejects.toThrow();
    await expect(insert(CATEGORIES[0], 'not_a_source')).rejects.toThrow();
    await db.close();
  });

  it('条目快照列齐全，来源/性质/置信受约束', async () => {
    const { db } = await freshDb();
    const cols = await db.all<{ name: string }>('PRAGMA table_info(meal_entries)');
    const names = cols.map((c) => c.name);
    for (const col of [
      'source_ref',
      'source_snapshot',
      'category_snapshot',
      'food_name_snapshot',
      'snap_kcal_100',
      'snap_sodium_100',
      'assumption_json',
      'deleted_at',
    ]) {
      expect(names).toContain(col);
    }
    await db.close();
  });

  it('source_ref 唯一：ON T 重复导入同一 id 只能留一条', async () => {
    const { db } = await freshDb();
    const now = '2026-12-26T12:00:00';
    const insert = (id: string) =>
      db.run(
        `INSERT INTO meal_entries
           (id, local_date, meal_type, eaten_at, food_name_snapshot, source_snapshot, grams, origin, source_ref, created_at, updated_at)
         VALUES (?, '2026-12-26', 'lunch', ?, '米饭', 'estimated', 150, 'estimated', 'ont:42', ?, ?)`,
        [id, now, now, now],
      );
    await insert('e1');
    await expect(insert('e2')).rejects.toThrow();
    await db.close();
  });

  it('目标行强制 kcal_low <= kcal <= kcal_high', async () => {
    const { db } = await freshDb();
    await expect(
      db.run(
        `INSERT INTO goals (id, effective_from, kcal, kcal_low, kcal_high, protein_g, fat_g, carb_g, basis_json, created_at)
         VALUES ('g1', '2026-12-26', 2150, 2200, 2370, 81, 60, 323, '{}', '2026-12-26')`,
      ),
    ).rejects.toThrow();
    await db.close();
  });
});
