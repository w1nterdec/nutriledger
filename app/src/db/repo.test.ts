import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { migrate } from './migrate';
import {
  addEntry,
  addTemplateEntries,
  copyDay,
  createCustomFood,
  entriesOfDate,
  goalsForDate,
  getFood,
  listTemplates,
  restoreEntry,
  searchFoods,
  sinkTemplates,
  softDeleteEntry,
  updateEntryGrams,
} from './repo';
import { aggregate } from '../domain/nutrition';
import { snapshotOfEntry } from './repo';

async function fresh() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

const DAY = '2026-12-26';

describe('记餐闭环（M1 仓储层）', () => {
  it('自建食物可搜到，入账后带着快照', async () => {
    const db = await fresh();
    const id = await createCustomFood(db, {
      name: '食堂番茄炒蛋',
      category: 'composite_dish',
      kcal_100: 120,
      protein_100: 7,
      fat_100: 8,
      carb_100: 4,
      fiber_100: 1,
      sodium_100: 400,
    });

    const hits = await searchFoods(db, '番茄');
    expect(hits.map((h) => h.id)).toContain(id);

    const food = await getFood(db, id);
    expect(food).not.toBeNull();
    if (!food) return;
    const entryId = await addEntry(db, { food, grams: 200, localDate: DAY, mealType: 'lunch' });

    const entries = await entriesOfDate(db, DAY);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.id).toBe(entryId);
    expect(entries[0]?.snap_kcal_100).toBe(120);
    expect(entries[0]?.food_name_snapshot).toBe('食堂番茄炒蛋');

    const agg = aggregate(entries.map((e) => ({ snapshot: snapshotOfEntry(e), grams: e.grams })));
    expect(agg.totals.kcal).toBeCloseTo(240, 6);
    expect(agg.totals.sodium).toBeCloseTo(800, 6);
    await db.close();
  });

  it('未知营养不被补 0：汇总给 null，覆盖率下降', async () => {
    const db = await fresh();
    const id = await createCustomFood(db, {
      name: '未知菜',
      category: 'other',
      kcal_100: 80,
      protein_100: null,
      fat_100: null,
      carb_100: null,
      fiber_100: null,
      sodium_100: null,
    });
    const food = await getFood(db, id);
    if (!food) throw new Error('没建出来');
    await addEntry(db, { food, grams: 100, localDate: DAY, mealType: 'dinner' });
    const entries = await entriesOfDate(db, DAY);
    const agg = aggregate(entries.map((e) => ({ snapshot: snapshotOfEntry(e), grams: e.grams })));
    expect(agg.totals.kcal).toBeCloseTo(80, 6);
    expect(agg.totals.protein).toBeNull();
    expect(agg.coverage.known.protein).toBe(0);
    await db.close();
  });

  it('改克数不改快照；删除可撤销', async () => {
    const db = await fresh();
    const id = await createCustomFood(db, {
      name: '米饭',
      category: 'grain_potato',
      kcal_100: 116,
      protein_100: 2.6,
      fat_100: 0.3,
      carb_100: 25.9,
      fiber_100: 0.3,
      sodium_100: 2,
    });
    const food = await getFood(db, id);
    if (!food) throw new Error('没建出来');
    const entryId = await addEntry(db, { food, grams: 150, localDate: DAY, mealType: 'lunch' });

    await updateEntryGrams(db, entryId, 300);
    const after = await entriesOfDate(db, DAY);
    expect(after[0]?.grams).toBe(300);
    expect(after[0]?.snap_kcal_100).toBe(116);

    await softDeleteEntry(db, entryId);
    expect(await entriesOfDate(db, DAY)).toHaveLength(0);
    await restoreEntry(db, entryId);
    expect(await entriesOfDate(db, DAY)).toHaveLength(1);
    await db.close();
  });

  it('复制昨天沿用快照，且标估算', async () => {
    const db = await fresh();
    const id = await createCustomFood(db, {
      name: '凉拌黄瓜',
      category: 'vegetable',
      kcal_100: 30,
      protein_100: 1,
      fat_100: 2,
      carb_100: 3,
      fiber_100: 1,
      sodium_100: 300,
    });
    const food = await getFood(db, id);
    if (!food) throw new Error('没建出来');
    await addEntry(db, { food, grams: 120, localDate: '2026-12-25', mealType: 'dinner' });

    const n = await copyDay(db, '2026-12-25', DAY);
    expect(n).toBe(1);
    const copied = await entriesOfDate(db, DAY);
    expect(copied[0]?.origin).toBe('estimated');
    expect(copied[0]?.snap_kcal_100).toBe(30);
    expect(copied[0]?.grams).toBe(120);
    await db.close();
  });

  it('常吃：同组合（同日同餐次多个食物）7 天内出现 2 次即沉淀成组合卡', async () => {
    const db = await fresh();
    const mk = async (name: string, kcal: number) => {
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
      if (!row) throw new Error('没建出来');
      return row;
    };
    const egg = await mk('鸡蛋', 144);
    const milk = await mk('牛奶', 54);

    for (const date of ['2026-12-24', '2026-12-25']) {
      await addEntry(db, { food: egg, grams: 50, localDate: date, mealType: 'breakfast' });
      await addEntry(db, { food: milk, grams: 200, localDate: date, mealType: 'breakfast' });
    }

    await sinkTemplates(db, DAY);
    const templates = await listTemplates(db);
    expect(templates).toHaveLength(1);
    expect(['鸡蛋 + 牛奶', '牛奶 + 鸡蛋']).toContain(templates[0]?.name ?? '');
    expect(templates[0]?.items).toHaveLength(2);

    const added = await addTemplateEntries(db, templates[0]?.id ?? '', '2026-12-27');
    expect(added).toBe(2);
    const entries = await entriesOfDate(db, '2026-12-27');
    expect(entries.every((e) => e.meal_type === 'breakfast')).toBe(true);
    expect(entries.every((e) => e.origin === 'estimated')).toBe(true);
    await db.close();
  });

  it('目标：没有自定义时落一行默认，取到 2150 / 1940–2370', async () => {
    const db = await fresh();
    const goals = await goalsForDate(db, DAY);
    expect(goals.kcal).toBe(2150);
    expect(goals.kcalLow).toBe(1940);
    expect(goals.kcalHigh).toBe(2370);
    const again = await goalsForDate(db, DAY);
    expect(again.kcal).toBe(2150);
    const rows = await db.all('SELECT * FROM goals');
    expect(rows).toHaveLength(1);
    await db.close();
  });
});

import { isOnboarded, saveGoalsFromProfile } from './repo';

describe('目标接线', () => {
  it('三问写入目标历史与当日快照，改目标不影响历史日', async () => {
    const db = await fresh();
    expect(await isOnboarded(db)).toBe(false);
    await saveGoalsFromProfile(db, { sex: 'female', ageBand: '18-29', activity: 'normal', direction: 'maintain' }, '2026-12-27');
    expect(await isOnboarded(db)).toBe(true);
    const today = await goalsForDate(db, '2026-12-27');
    expect(today.kcal).not.toBe(2150);

    // 改目标后，历史日仍是旧快照
    await saveGoalsFromProfile(db, { sex: 'male', ageBand: '30-49', activity: 'sedentary', direction: 'lose' }, '2026-12-28');
    const history = await goalsForDate(db, '2026-12-27');
    expect(history.kcal).toBe(today.kcal);
    const tomorrow = await goalsForDate(db, '2026-12-28');
    expect(tomorrow.kcal).not.toBe(today.kcal);
    await db.close();
  });
});

describe('目标与幂等细节', () => {
  it('命中快照分支也带回 fiber/calcium/iron', async () => {
    const db = await fresh();
    await saveGoalsFromProfile(db, { sex: 'female', ageBand: '18-29', activity: 'normal', direction: 'maintain' }, '2026-12-27');
    const first = await goalsForDate(db, '2026-12-27');
    const second = await goalsForDate(db, '2026-12-27');
    expect(second.fiber_g).toBe(first.fiber_g);
    expect(second.calcium_mg).toBe(first.calcium_mg);
    expect(second.iron_mg).toBe(first.iron_mg);
    expect(second.fiber_g).not.toBeNull();
    await db.close();
  });

  it('同 key 换食物/换日期时身份与快照一起更新', async () => {
    const db = await fresh();
    const rice = await createCustomFood(db, {
      name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 3, fat_100: 0.3,
      carb_100: 28, fiber_100: null, sodium_100: null,
    });
    const noodle = await createCustomFood(db, {
      name: '面条', category: 'grain_potato', kcal_100: 130, protein_100: 4, fat_100: 0.5,
      carb_100: 25, fiber_100: null, sodium_100: null,
    });
    const a = await getFood(db, rice);
    const b = await getFood(db, noodle);
    if (!a || !b) throw new Error('没建出来');
    await addEntry(db, { food: a, grams: 100, localDate: '2026-12-27', mealType: 'lunch', id: 'same-key' });
    await addEntry(db, { food: b, grams: 200, localDate: '2026-12-28', mealType: 'dinner', id: 'same-key' });
    const rows = await db.all('SELECT * FROM meal_entries');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.food_name_snapshot).toBe('面条');
    expect(rows[0]?.local_date).toBe('2026-12-28');
    expect(rows[0]?.grams).toBe(200);
    await db.close();
  });
});
