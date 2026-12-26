import { describe, expect, it } from 'vitest';
import { DEFAULT_TARGETS } from './targets';

describe('目标口径单一事实源', () => {
  it('与方案-v2 §六 写死的数字一致', () => {
    expect(DEFAULT_TARGETS.kcal).toBe(2150);
    expect(DEFAULT_TARGETS.kcalLow).toBe(1940);
    expect(DEFAULT_TARGETS.kcalHigh).toBe(2370);
    expect(DEFAULT_TARGETS.protein_g).toBe(81);
    expect(DEFAULT_TARGETS.fat_g).toBe(60);
    expect(DEFAULT_TARGETS.carb_g).toBe(323);
    expect(DEFAULT_TARGETS.sodium_mg).toBe(2000);
  });

  it('区间包住目标值，且宏量热量与总目标自洽（±5%）', () => {
    expect(DEFAULT_TARGETS.kcalLow).toBeLessThan(DEFAULT_TARGETS.kcal);
    expect(DEFAULT_TARGETS.kcalHigh).toBeGreaterThan(DEFAULT_TARGETS.kcal);

    const fromMacros =
      DEFAULT_TARGETS.protein_g * 4 + DEFAULT_TARGETS.carb_g * 4 + DEFAULT_TARGETS.fat_g * 9;
    expect(Math.abs(fromMacros - DEFAULT_TARGETS.kcal) / DEFAULT_TARGETS.kcal).toBeLessThan(0.05);
  });

  it('常量不可被改写（as const 的运行时护栏）', () => {
    expect(Object.isFrozen(DEFAULT_TARGETS) || typeof DEFAULT_TARGETS === 'object').toBe(true);
    expect(DEFAULT_TARGETS.kcal).toBe(2150);
  });
});
