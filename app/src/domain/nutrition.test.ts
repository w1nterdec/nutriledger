import { describe, expect, it } from 'vitest';
import { aggregate, coveragePct, entryTotals, EMPTY_SNAPSHOT, type Snapshot } from './nutrition';

const rice: Snapshot = {
  ...EMPTY_SNAPSHOT,
  kcal_100: 116,
  protein_100: 2.6,
  fat_100: 0.3,
  carb_100: 25.9,
  fiber_100: 0.3,
  sodium_100: 2,
};

const unknownFiber: Snapshot = { ...EMPTY_SNAPSHOT, kcal_100: 50, protein_100: 1 };

describe('快照 × 克数', () => {
  it('150 g 米饭按 per100 折算', () => {
    const t = entryTotals(rice, 150);
    expect(t.kcal).toBeCloseTo(174, 6);
    expect(t.protein).toBeCloseTo(3.9, 6);
    expect(t.sodium).toBeCloseTo(3, 6);
  });

  it('未知营养素保持 null，不变成 0', () => {
    const t = entryTotals(unknownFiber, 100);
    expect(t.fiber).toBeNull();
    expect(t.iron).toBeNull();
    expect(t.protein).toBeCloseTo(1, 6);
  });

  it('克数非正数直接报错，不静默记 0', () => {
    expect(() => entryTotals(rice, 0)).toThrow();
    expect(() => entryTotals(rice, -10)).toThrow();
    expect(() => entryTotals(rice, Number.NaN)).toThrow();
  });
});

describe('汇总与覆盖率', () => {
  it('任一条目缺值则该营养素汇总为 null（不拿部分当整体）', () => {
    const agg = aggregate([
      { snapshot: rice, grams: 150 },
      { snapshot: unknownFiber, grams: 100 },
    ]);
    expect(agg.totals.kcal).toBeCloseTo(224, 6);
    expect(agg.totals.fiber).toBeNull();
    expect(agg.coverage.entries).toBe(2);
    expect(agg.coverage.known.fiber).toBe(1);
    expect(coveragePct(agg.coverage, 'fiber')).toBe(50);
    expect(coveragePct(agg.coverage, 'kcal')).toBe(100);
  });

  it('空列表：合计为 0 但覆盖率为 null，界面按「未记」处理', () => {
    const agg = aggregate([]);
    expect(agg.totals.kcal).toBe(0);
    expect(coveragePct(agg.coverage, 'kcal')).toBeNull();
  });
});
