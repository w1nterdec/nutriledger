import { describe, expect, it } from 'vitest';
import { computeGoals } from './goals';
import { DEFAULT_TARGETS } from './targets';
import { roundKcal, roundMacro, roundPer100, roundSodium, roundTo } from './round';

describe('目标公式', () => {
  it('默认档（男 18–29 · 久坐 · 维持）与 targets.ts 单一事实源完全一致', () => {
    const result = computeGoals({ sex: 'male', ageBand: '18-29', activity: 'sedentary', direction: 'maintain' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.goals.kcal).toBe(DEFAULT_TARGETS.kcal);
    expect(result.goals.kcalLow).toBe(DEFAULT_TARGETS.kcalLow);
    expect(result.goals.kcalHigh).toBe(DEFAULT_TARGETS.kcalHigh);
    expect(result.goals.protein_g).toBe(DEFAULT_TARGETS.protein_g);
    expect(result.goals.fat_g).toBe(DEFAULT_TARGETS.fat_g);
    expect(result.goals.carb_g).toBe(DEFAULT_TARGETS.carb_g);
    expect(result.goals.sodium_mg).toBe(DEFAULT_TARGETS.sodium_mg);
  });

  it('女性 18–49 基准 1700，铁 18 mg', () => {
    const result = computeGoals({ sex: 'female', ageBand: '18-29', activity: 'sedentary', direction: 'maintain' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.goals.kcal).toBe(1700);
    expect(result.goals.iron_mg).toBe(18);
    expect(result.goals.protein_g).toBeGreaterThanOrEqual(55);
  });

  it('女性减重 1700 − 300 = 1400，仍在安全下限 1300 之上（护栏为防御式，当前基准不会触发）', () => {
    const result = computeGoals({ sex: 'female', ageBand: '18-29', activity: 'sedentary', direction: 'lose' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.goals.kcal).toBe(1400);
    expect(result.goals.kcal).toBeGreaterThanOrEqual(1300);
  });

  it('活跃 + 增重：热量上调，蛋白按 1.6 g/kg 上调', () => {
    const result = computeGoals({
      sex: 'male',
      ageBand: '18-29',
      activity: 'active',
      direction: 'gain',
      weightKg: 70,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.goals.kcal).toBe(roundKcal(2150 * 1.3 + 300));
    // 蛋白取「供能比 15%」与「1.6 g/kg」中较大者
    const energy = 2150 * 1.3 + 300;
    expect(result.goals.protein_g).toBe(roundMacro(Math.max((energy * 0.15) / 4, 70 * 1.6)));
    expect(result.goals.kcalLow).toBeLessThan(result.goals.kcal);
    expect(result.goals.kcalHigh).toBeGreaterThan(result.goals.kcal);
  });
});

describe('舍入口径', () => {
  it('热量 10 kcal、宏量 1 g、钠 10 mg、明细一位小数', () => {
    expect(roundKcal(1048)).toBe(1050);
    expect(roundKcal(586)).toBe(590);
    expect(roundMacro(80.625)).toBe(81);
    expect(roundSodium(1994)).toBe(1990);
    expect(roundPer100(116.44)).toBe(116.4);
    expect(roundPer100(0.05)).toBe(0.1);
  });

  it('非有限值与非正步进必须报错', () => {
    expect(() => roundKcal(Number.NaN)).toThrow();
    expect(() => roundPer100(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => roundTo(10, 0)).toThrow();
    expect(() => roundTo(10, -5)).toThrow();
  });
});
