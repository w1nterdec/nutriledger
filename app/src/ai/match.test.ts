import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood, getFood } from '../db/repo';
import { matchItems, confidenceOf } from './match';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

describe('AI 结果匹配本地库', () => {
  it('精确命中给高分，别名/模糊给中分，未命中给低分且不入账', async () => {
    const db = await fresh();
    const id = await createCustomFood(db, {
      name: '番茄炒蛋',
      category: 'composite_dish',
      kcal_100: 84,
      protein_100: 6,
      fat_100: 6,
      carb_100: 3,
      fiber_100: null,
      sodium_100: null,
    });
    expect(await getFood(db, id)).not.toBeNull();

    const matched = await matchItems(db, [
      { name: '番茄炒蛋', gramsLow: 150, gramsHigh: 200, grams: 175, confidence: 'high' },
      { name: '番茄', gramsLow: 100, gramsHigh: 130, grams: 115, confidence: 'high' },
      { name: '红烧狮子头', gramsLow: 100, gramsHigh: 150, grams: 125, confidence: 'high' },
    ]);

    expect(matched[0]?.score).toBe(1);
    expect(confidenceOf(matched[0]!)).toBe('high');

    // 「番茄」与「番茄炒蛋」相似度 0.5，低于阈值 → 不自动认
    expect(matched[1]?.food).toBeNull();

    expect(matched[2]?.food).toBeNull();
    expect(confidenceOf(matched[2]!)).toBe('low');
    await db.close();
  });

  it('模型给低置信或区间过宽时不升到高', async () => {
    const db = await fresh();
    await createCustomFood(db, {
      name: '米饭',
      category: 'grain_potato',
      kcal_100: 130,
      protein_100: 2.7,
      fat_100: 0.3,
      carb_100: 28,
      fiber_100: null,
      sodium_100: null,
    });
    const matched = await matchItems(db, [
      { name: '米饭', gramsLow: 50, gramsHigh: 400, grams: 200, confidence: 'high' },
      { name: '米饭', gramsLow: 150, gramsHigh: 180, grams: 165, confidence: 'low' },
    ]);
    expect(confidenceOf(matched[0]!)).not.toBe('high');
    expect(confidenceOf(matched[1]!)).toBe('low');
    await db.close();
  });
});

describe('匹配相似度阈值', () => {
  it('低于阈值不认，避免默认匹配到错的食物', async () => {
    const db = await fresh();
    await createCustomFood(db, {
      name: '清蒸鲈鱼',
      category: 'aquatic',
      kcal_100: 105,
      protein_100: 18,
      fat_100: 3,
      carb_100: 1,
      fiber_100: null,
      sodium_100: null,
    });
    const matched = await matchItems(db, [
      { name: '红烧鲈鱼', gramsLow: 100, gramsHigh: 150, grams: 125, confidence: 'high' },
    ]);
    expect(matched[0]?.food).toBeNull();
    await db.close();
  });
});
