import { NUTRIENTS, type Nutrient } from '../db/schema';

/** 每 100 g 营养快照；未知一律 null，绝不当 0 */
export type Snapshot = { readonly [K in Nutrient as `${K}_100`]: number | null };

export type Totals = { readonly [K in Nutrient]: number | null };

export const EMPTY_SNAPSHOT: Snapshot = {
  kcal_100: null,
  protein_100: null,
  fat_100: null,
  carb_100: null,
  fiber_100: null,
  sodium_100: null,
  calcium_100: null,
  iron_100: null,
  added_sugar_100: null,
};

const snapKey = (nutrient: Nutrient): keyof Snapshot => `${nutrient}_100` as keyof Snapshot;

/** 单条：快照 × 克数 / 100；快照缺值则该营养素为 null（不是 0） */
export function entryTotals(snapshot: Snapshot, grams: number): Totals {
  if (!Number.isFinite(grams) || grams <= 0) {
    throw new Error(`克数必须为正: ${grams}`);
  }
  const out = {} as Record<Nutrient, number | null>;
  for (const nutrient of NUTRIENTS) {
    const per100 = snapshot[snapKey(nutrient)];
    out[nutrient] = per100 === null || !Number.isFinite(per100) ? null : (per100 * grams) / 100;
  }
  return out as Totals;
}

/** 覆盖率：分子是已知值的条目数，分母是计入的条目数 */
export interface Coverage {
  readonly entries: number;
  readonly known: { readonly [K in Nutrient]: number };
}

export interface Aggregate {
  readonly totals: Totals;
  readonly coverage: Coverage;
}

/** 汇总：逐营养素只在「全部条目都已知」时才给数，否则 null —— 不拿部分当整体 */
export function aggregate(list: readonly { snapshot: Snapshot; grams: number }[]): Aggregate {
  const sums = {} as Record<Nutrient, number | null>;
  const known = {} as Record<Nutrient, number>;

  for (const nutrient of NUTRIENTS) {
    sums[nutrient] = 0;
    known[nutrient] = 0;
  }

  for (const item of list) {
    const totals = entryTotals(item.snapshot, item.grams);
    for (const nutrient of NUTRIENTS) {
      const value = totals[nutrient];
      if (value === null) {
        sums[nutrient] = null;
      } else {
        known[nutrient] += 1;
        if (sums[nutrient] !== null) sums[nutrient] = (sums[nutrient] as number) + value;
      }
    }
  }

  return {
    totals: sums as Totals,
    coverage: { entries: list.length, known: known as Record<Nutrient, number> },
  };
}

/** 覆盖率百分比（0–100，四舍五入到整数）；无条目返回 null */
export function coveragePct(coverage: Coverage, nutrient: Nutrient): number | null {
  if (coverage.entries === 0) return null;
  return Math.round((coverage.known[nutrient] / coverage.entries) * 100);
}
