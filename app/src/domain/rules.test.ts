import { describe, expect, it } from 'vitest';
import { analyze, type DayStats } from './rules';
import type { Totals } from './nutrition';

const GOALS = { kcal: 2150, kcalLow: 1940, kcalHigh: 2370, protein_g: 81, fat_g: 60, carb_g: 323, sodium_mg: 2000 };

function totals(partial: Partial<Totals>): Totals {
  return {
    kcal: 2000,
    protein: 70,
    fat: 60,
    carb: 280,
    fiber: 20,
    sodium: 1800,
    calcium: 600,
    iron: 10,
    added_sugar: null,
    ...partial,
  };
}

function day(date: string, t: Partial<Totals>, meals: DayStats['meals'], known: boolean): DayStats {
  return {
    date,
    totals: totals(t),
    coverage: {
      entries: 3,
      known: {
        kcal: known ? 3 : 2,
        protein: 3,
        fat: 3,
        carb: 3,
        fiber: 2,
        sodium: 3,
        calcium: 1,
        iron: 1,
        added_sugar: 0,
      },
    },
    meals,
  };
}

describe('分析规则（3 条 + 正向 + 建议）', () => {
  it('天太少只说数据不足，不给结论', () => {
    const result = analyze([day('2026-12-26', {}, ['breakfast'], true)], GOALS, 0, 3);
    expect(result.dataInsufficient).toBe(true);
    expect(result.findings[0]?.code).toBe('coverage');
    expect(result.positive).toBeNull();
  });

  it('覆盖率低于 70% 只说数据不足', () => {
    const days = [
      day('2026-12-24', {}, ['breakfast'], false),
      day('2026-12-25', {}, ['breakfast'], false),
      day('2026-12-26', {}, ['breakfast'], false),
    ];
    const result = analyze(days, GOALS, 0, 9);
    expect(result.dataInsufficient).toBe(true);
  });

  it('钠超上限 ≥3 天、蛋白不足过半、早餐缺席 ≥3 天分别出提醒', () => {
    const days = [
      day('2026-12-24', { sodium: 2600, protein: 40 }, ['lunch', 'dinner'], true),
      day('2026-12-25', { sodium: 2700, protein: 45 }, ['lunch', 'dinner'], true),
      day('2026-12-26', { sodium: 2500, protein: 50 }, ['lunch', 'dinner'], true),
    ];
    const result = analyze(days, GOALS, 1, 9);
    expect(result.dataInsufficient).toBe(false);
    const codes = result.findings.map((f) => f.code);
    expect(codes).toContain('sodium');
    expect(codes).toContain('protein');
    expect(codes).toContain('breakfast');
    expect(result.validDays).toBe(3);
    expect(result.positive?.text).toContain('3 天');
    expect(result.estimatedShare).toBe(11);
  });

  it('数据正常时没有 warn，建议给正向动作', () => {
    const days = [
      day('2026-12-24', { sodium: 1500, protein: 90 }, ['breakfast', 'lunch'], true),
      day('2026-12-25', { sodium: 1600, protein: 85 }, ['breakfast', 'lunch'], true),
      day('2026-12-26', { sodium: 1700, protein: 88 }, ['breakfast', 'lunch'], true),
    ];
    const result = analyze(days, GOALS, 0, 9);
    expect(result.findings).toHaveLength(0);
    expect(result.suggestion?.text).toContain('没发现明显偏项');
  });
});
