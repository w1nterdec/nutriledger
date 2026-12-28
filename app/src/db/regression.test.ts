import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { migrate } from './migrate';
import { addEntries, createCustomFood, getFood, installSeed, searchFoods, type SeedRow } from './repo';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

describe('迁移可重跑', () => {
  it('v2/v3 脚本重复执行不报错（含 user_version 回退后的重跑）', async () => {
    const db = await fresh();
    await db.exec('PRAGMA user_version = 1');
    await expect(migrate(db)).resolves.toBe(3);
    await expect(migrate(db)).resolves.toBe(3);
    await db.exec('PRAGMA user_version = 2');
    await expect(migrate(db)).resolves.toBe(3);
    await db.close();
  });
});

describe('搜索去重', () => {
  it('一条食物命中多条别名只返回一行', async () => {
    const db = await fresh();
    const id = await createCustomFood(db, {
      name: '米饭',
      category: 'grain_potato',
      kcal_100: 130,
      protein_100: 2.7,
      fat_100: 0.3,
      carb_100: 28,
      fiber_100: null,
      sodium_100: null,
    });
    for (const alias of ['白饭', '蒸米饭', 'rice']) {
      await db.run(
        'INSERT OR IGNORE INTO food_aliases (id, food_id, alias, alias_norm, kind, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [`alias:${alias}`, id, alias, alias, 'synonym', new Date().toISOString()],
      );
    }
    expect(await searchFoods(db, '米饭', 20)).toHaveLength(1);
    expect(await searchFoods(db, 'rice', 20)).toHaveLength(1);
    expect(await searchFoods(db, '不存在的东西', 20)).toHaveLength(0);
    await db.close();
  });
});

describe('批次入账', () => {
  it('一批入账写 batch_id 与 batches 行，重试不重复', async () => {
    const db = await fresh();
    const id = await createCustomFood(db, {
      name: '鸡蛋',
      category: 'egg',
      kcal_100: 143,
      protein_100: 13,
      fat_100: 9,
      carb_100: 1,
      fiber_100: null,
      sodium_100: null,
    });
    const food = await getFood(db, id);
    if (!food) throw new Error('没建出来');
    await addEntries(db, [{ food, grams: 50, key: 'k1' }], '2026-12-27', 'breakfast');
    await addEntries(db, [{ food, grams: 50, key: 'k1' }], '2026-12-27', 'breakfast');
    expect(await db.all('SELECT * FROM meal_entries')).toHaveLength(1);
    const batches = await db.all('SELECT * FROM batches');
    expect(batches).toHaveLength(1);
    expect(batches[0]?.item_count).toBe(1);
    const entry = (await db.all('SELECT batch_id FROM meal_entries'))[0];
    expect(entry?.batch_id).toBe(batches[0]?.batch_id);
    await db.close();
  });
});

describe('种子更新', () => {
  it('新版本覆盖未改过的条目并写入 batch 无关字段', async () => {
    const db = await fresh();
    const row: SeedRow = {
      id: 'usda:1', name: '大米（生）', name_norm: '大米(生)', category: 'grain_potato', source: 'usda',
      source_ref: 'usda:fdc_id:1', state: 'raw', basis: 'per100g_as_sold', edible_pct: null,
      kcal_100: 365, protein_100: 7, fat_100: 1, carb_100: 80, fiber_100: 1, sodium_100: 5,
      calcium_100: 28, iron_100: 1, added_sugar_100: null, quality_flags: [], license_note: null,
      fetched_at: '2018-04', aliases: [], portions: [{ label: '一碗', grams: 180 }],
    };
    await installSeed(db, [row], 'v1');
    await installSeed(db, [{ ...row, kcal_100: 360 }], 'v2');
    const row2 = (await db.all<{ kcal_100: number }>('SELECT kcal_100 FROM foods'))[0];
    expect(row2?.kcal_100).toBe(360);
    await db.close();
  });
});
