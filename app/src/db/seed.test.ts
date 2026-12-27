import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { migrate } from './migrate';
import { installSeed, searchFoods, type SeedRow } from './repo';

const ROW: SeedRow = {
  id: 'usda:1',
  name: '大米（生）',
  name_norm: '大米(生)',
  category: 'grain_potato',
  source: 'usda',
  source_ref: 'usda:fdc_id:1',
  state: 'raw',
  basis: 'per100g_as_sold',
  edible_pct: null,
  kcal_100: 365,
  protein_100: 7.1,
  fat_100: 0.7,
  carb_100: 80,
  fiber_100: 1.3,
  sodium_100: 5,
  calcium_100: 28,
  iron_100: 0.8,
  added_sugar_100: null,
  quality_flags: [],
  license_note: 'USDA',
  fetched_at: '2018-04',
  aliases: [{ alias: 'Rice, white, long-grain, raw', kind: 'synonym' }],
};

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

describe('种子灌库', () => {
  it('同版本重复导入不重复插入', async () => {
    const db = await fresh();
    const first = await installSeed(db, [ROW], 'v1');
    expect(first.inserted).toBe(1);

    const second = await installSeed(db, [ROW], 'v1');
    expect(second.inserted).toBe(0);

    const third = await installSeed(db, [ROW], 'v1');
    expect(third.inserted).toBe(0);
    const rows = await db.all('SELECT id FROM foods');
    expect(rows).toHaveLength(1);
    await db.close();
  });

  it('种子可被搜索到，别名也命中', async () => {
    const db = await fresh();
    await installSeed(db, [ROW], 'v1');
    expect((await searchFoods(db, '大米')).length).toBe(1);
    expect((await searchFoods(db, 'long-grain')).length).toBe(1);
    await db.close();
  });

  it('版本变了才重灌（新增条目）', async () => {
    const db = await fresh();
    await installSeed(db, [ROW], 'v1');
    const extra: SeedRow = { ...ROW, id: 'usda:2', name: '小米（生）', name_norm: '小米(生)', source_ref: 'usda:fdc_id:2' };
    const result = await installSeed(db, [ROW, extra], 'v2');
    expect(result.inserted).toBe(1);
    const rows = await db.all('SELECT id FROM foods');
    expect(rows).toHaveLength(2);
    await db.close();
  });
});
