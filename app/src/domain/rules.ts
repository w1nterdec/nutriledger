import type { Coverage, Totals } from './nutrition';
import { coveragePct } from './nutrition';
import type { MealType } from '../db/schema';

/** 分析规则（第 4 步瘦身版）：只做 3 条 + 每日 1 正向 + 1 建议，措辞不评判、不含医疗建议 */

export interface DayStats {
  date: string;
  totals: Totals;
  coverage: Coverage;
  meals: readonly MealType[];
}

export interface GoalsView {
  kcal: number;
  kcalLow: number;
  kcalHigh: number;
  protein_g: number;
  fat_g: number;
  carb_g: number;
  sodium_mg: number;
  fiber_g?: number | null;
  calcium_mg?: number | null;
  iron_mg?: number | null;
}

export interface Finding {
  code: 'sodium' | 'protein' | 'breakfast' | 'coverage' | 'record';
  kind: 'warn' | 'info';
  text: string;
}

/** 有效日：至少 2 顿正餐，且热量超过目标区间下限的 60% */
export function isValidDay(day: DayStats, goals: GoalsView): boolean {
  const mains = day.meals.filter((m) => m === 'breakfast' || m === 'lunch' || m === 'dinner').length;
  if (mains < 2) return false;
  if (day.totals.kcal === null) return false;
  return day.totals.kcal > goals.kcalLow * 0.6;
}

export interface Analysis {
  days: number;
  validDays: number;
  dataInsufficient: boolean;
  findings: Finding[];
  positive: Finding | null;
  suggestion: Finding | null;
  estimatedShare: number | null;
  /** 热量已知覆盖率（0–100），页头三数之一 */
  coveragePct: number;
}

const MIN_DAYS_FOR_RULES = 3;
const COVERAGE_GATE = 0.7;

export function analyze(
  stats: readonly DayStats[],
  goals: GoalsView,
  estimatedCount: number,
  totalEntries: number,
): Analysis {
  const days = stats.length;
  const kcalCoverage = stats.map((d) => coveragePct(d.coverage, 'kcal') ?? 0);
  const avgCoverage =
    kcalCoverage.length === 0 ? 0 : kcalCoverage.reduce((a, b) => a + b, 0) / kcalCoverage.length / 100;

  const estimatedShare =
    totalEntries === 0 ? null : Math.round((estimatedCount / totalEntries) * 100);

  const effective = stats.filter((d) => isValidDay(d, goals));
  const validDays = effective.length;

  const insufficient = validDays < MIN_DAYS_FOR_RULES || avgCoverage < COVERAGE_GATE;

  if (insufficient) {
    return {
      days,
      validDays,
      dataInsufficient: true,
      findings: [
        {
          code: 'coverage',
          kind: 'info',
          text:
            validDays < MIN_DAYS_FOR_RULES
              ? `有效记录 ${validDays} 天（需至少两顿正餐），样本太少，先不下结论。`
              : `已知营养覆盖约 ${Math.round(avgCoverage * 100)}%，低于 70%，只能说明数据不足。`,
        },
      ],
      positive: null,
      suggestion: null,
      estimatedShare,
      coveragePct: Math.round(avgCoverage * 100),
    };
  }

  const findings: Finding[] = [];

  const sodiumDays = effective.filter((d) => d.totals.sodium !== null && d.totals.sodium > goals.sodium_mg).length;
  if (sodiumDays >= 3 && validDays >= 3) {
    findings.push({
      code: 'sodium',
      kind: 'warn',
      text: `有效记录 ${validDays} 天里有 ${sodiumDays} 天钠偏多（超过 ${goals.sodium_mg} mg），主要来自外卖与腌制品。`,
    });
  }

  const proteinLowDays = effective.filter(
    (d) => d.totals.protein !== null && d.totals.protein < goals.protein_g * 0.8,
  ).length;
  if (proteinLowDays >= Math.ceil(validDays / 2)) {
    findings.push({
      code: 'protein',
      kind: 'warn',
      text: `有效记录 ${validDays} 天里有 ${proteinLowDays} 天蛋白不到目标的 80%，早餐和午餐可以各加一个蛋或一份豆制品。`,
    });
  }

  const noBreakfast = effective.filter((d) => !d.meals.includes('breakfast')).length;
  if (noBreakfast >= 3 && validDays >= 3) {
    findings.push({
      code: 'breakfast',
      kind: 'warn',
      text: `有效记录里有 ${noBreakfast} 天没记早餐，早饭缺席往往会让午晚餐更容易超量。`,
    });
  }

  const recordedDays = stats.filter((d) => d.coverage.entries > 0).length;
  const positive: Finding = {
    code: 'record',
    kind: 'info',
    text:
      recordedDays === days
        ? `这 ${days} 天都记上了，趋势才有意义。`
        : `记了 ${recordedDays} 天，能记下来就已经比大多数时候强。`,
  };

  const suggestion: Finding =
    findings[0] ?? {
      code: 'record',
      kind: 'info',
      text: '这几天没发现明显偏项，继续保持，重点补一补蔬菜和奶类。',
    };

  return {
    days,
    validDays,
    dataInsufficient: false,
    findings,
    positive,
    suggestion,
    estimatedShare,
    coveragePct: Math.round(avgCoverage * 100),
  };
}
