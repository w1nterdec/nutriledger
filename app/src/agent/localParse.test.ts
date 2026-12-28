import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood } from '../db/repo';
import { localParse } from './localParse';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

describe('本地直记（无模型兜底）', () => {
  it('切词 + 本地库匹配出名称与品类，克数只给区间', async () => {
    const db = await fresh();
    await createCustomFood(db, { name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3, carb_100: 28, fiber_100: null, sodium_100: null });
    const parsed = await localParse(db, '中午吃了米饭一碗，加个卤蛋。', new Date('2026-12-28T12:00:00'));
    expect(parsed.mealType).toBe('lunch');
    expect(parsed.items.length).toBe(2);
    const rice = parsed.items[0]!;
    expect(rice.name).toBe('米饭');
    expect(rice.categories).toEqual(['grain_potato']);
    expect(rice.matched).toBe(true);
    expect(rice.grams_low).toBeGreaterThan(0);
    expect(rice.grams_high).toBeGreaterThanOrEqual(rice.grams_low);
  });

  it('未知名不编营养：归「其他」并标记未命中', async () => {
    const db = await fresh();
    const parsed = await localParse(db, '喝了杯奶茶', new Date('2026-12-28T20:00:00'));
    expect(parsed.mealType).toBe('dinner');
    expect(parsed.items[0]?.matched).toBe(false);
    expect(parsed.items[0]?.categories).toEqual(['other']);
  });

  it('数字单位换算：两 / g / 碗', async () => {
    const db = await fresh();
    const a = await localParse(db, '吃了二两面条', new Date('2026-12-28T12:00:00'));
    expect(a.items[0]?.grams_low).toBe(90);
    const b = await localParse(db, '喝了 250ml 牛奶', new Date('2026-12-28T08:00:00'));
    expect(b.items[0]?.grams_low).toBe(225);
  });

  it('04:00 边界归属前一日', async () => {
    const db = await fresh();
    const parsed = await localParse(db, '刚吃了个苹果', new Date('2026-12-28T03:00:00'));
    expect(parsed.mealType).toBe('snack');
  });
});
