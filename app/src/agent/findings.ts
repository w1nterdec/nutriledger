import type { Db } from '../db/port';
import { itemsOnDate, recordsOnDate, searchFoodByName } from './store';
import { CATEGORIES, MAIN_CATEGORIES, coverageOfItems, type Category } from './categories';

export type FindingCode = 'missing_category' | 'repeat' | 'protein_rotation' | 'staple_rotation' | 'low_coverage';

export interface Finding {
  code: FindingCode;
  severity: 'warn' | 'info';
  title: string;
  detail: string;
}

/**
 * 有效日门控（品类口径）：不同餐次 ≥ minMeals，且除「其他」外的实际品类 ≥ minCategories。
 * 旧的热量 60% 门槛已废除；热量只作粗校验标注，不判无效。
 */
export const DAY_GATE_DEFAULT = { minMeals: 2, minCategories: 4 } as const;

export interface DayGate {
  minMeals: number;
  minCategories: number;
}

/** 门限上下限：防调 0 或调到不可能 */
export function clampGate(gate: DayGate): DayGate {
  return {
    minMeals: Math.min(Math.max(Math.round(gate.minMeals), 1), 4),
    minCategories: Math.min(Math.max(Math.round(gate.minCategories), 1), 10),
  };
}

export function isValidDay(
  records: { meal_type: string }[],
  coveredList: readonly Category[],
  gate: DayGate = DAY_GATE_DEFAULT,
): boolean {
  const g = clampGate(gate);
  const meals = new Set(records.map((r) => r.meal_type));
  const mains = coveredList.filter((c) => c !== 'other').length;
  return meals.size >= g.minMeals && mains >= g.minCategories;
}

/** 先说种类缺口与重复，再说蛋白/主食轮换；热量只粗校验 */
export async function analyzeDay(
  db: Db,
  date: string,
  gate: DayGate = DAY_GATE_DEFAULT,
): Promise<{ valid: boolean; coverage: ReturnType<typeof coverageOfItems>; findings: Finding[]; kcalNote: string | null }> {
  const items = await itemsOnDate(db, date);
  const records = await recordsOnDate(db, date);
  const coverage = coverageOfItems(date, items);
  const findings: Finding[] = [];
  const kcal = items.reduce((sum, i) => sum + (i.kcal_100 === null ? 0 : (i.kcal_100 * i.grams) / 100), 0);
  const kcalNote = kcal > 0 && kcal < 300 ? '热量偏低，可能漏记' : null;

  if (!isValidDay(records, coverage.coveredList, gate)) {
    findings.push({
      code: 'low_coverage',
      severity: 'info',
      title: '记录还不够完整，先不下缺口结论',
      detail: `目前 ${new Set(records.map((r) => r.meal_type)).size} 个餐次、${coverage.coveredList.filter((c) => c !== 'other').length} 类（不含「其他」）`,
    });
    return { valid: false, coverage, findings, kcalNote };
  }

  const missing = MAIN_CATEGORIES.filter((c) => !coverage.coveredList.includes(c));
  if (missing.length > 0) {
    findings.push({ code: 'missing_category', severity: 'warn', title: `缺 ${missing.length} 类`, detail: missing.join('、') });
  }

  const counts = new Map<string, number>();
  for (const item of items) counts.set(item.name_snapshot, (counts.get(item.name_snapshot) ?? 0) + 1);
  const repeats = [...counts.entries()].filter(([, n]) => n >= 3).map(([name]) => name);
  if (repeats.length > 0) {
    findings.push({ code: 'repeat', severity: 'info', title: '有菜重复出现', detail: repeats.join('、') });
  }

  const proteins = coverage.coveredList.filter((c) => c === 'meat_poultry' || c === 'aquatic' || c === 'egg' || c === 'soy_nut');
  if (proteins.length < 2) {
    findings.push({ code: 'protein_rotation', severity: 'info', title: '蛋白来源偏单一', detail: '肉/鱼/蛋/豆轮换着来' });
  }
  const staples = coverage.coveredList.filter((c) => c === 'grain_potato');
  if (staples.length === 0) {
    findings.push({ code: 'staple_rotation', severity: 'info', title: '没记主食', detail: '谷薯是能量主体，别长期空着' });
  }

  return { valid: true, coverage, findings, kcalNote };
}

export interface PlanSuggestion {
  category: Category;
  dish: string;
  grams: number;
  reason: string;
}

/** 排膳：补缺口品类 + 轮换蛋白与主食；忌口（allergy）硬过滤 */
export async function proposePlan(db: Db, date: string, focus: Category[] = []): Promise<PlanSuggestion[]> {
  const allergies = await db.all<{ subject: string; value: string }>(
    "SELECT subject, value FROM memory_facts WHERE kind = 'allergy' AND revoked_at IS NULL",
  );
  const blocked = new Set(allergies.map((a) => a.subject).concat(allergies.map((a) => a.value)));

  const items = await itemsOnDate(db, date);
  const coverage = coverageOfItems(date, items);
  const targets = focus.length > 0 ? focus : MAIN_CATEGORIES.filter((c) => !coverage.coveredList.includes(c));
  const suggestions: PlanSuggestion[] = [];
  const slots: { category: Category; grams: number }[] = [
    { category: 'grain_potato', grams: 200 },
    { category: 'vegetable', grams: 200 },
    { category: 'meat_poultry', grams: 100 },
    { category: 'aquatic', grams: 100 },
    { category: 'soy_nut', grams: 50 },
    { category: 'egg', grams: 50 },
    { category: 'dairy', grams: 250 },
    { category: 'fruit', grams: 150 },
  ];

  for (const target of targets) {
    const slot = slots.find((s) => s.category === target);
    if (!slot) continue;
    const food = await searchFoodByName(db, slot.category === 'grain_potato' ? '米饭' : slot.category === 'vegetable' ? '菠菜' : '鸡蛋');
    const name = food?.name ?? null;
    if (name && blocked.has(name)) continue;
    suggestions.push({
      category: target,
      dish: name ?? `任选${target}类`,
      grams: slot.grams,
      reason: coverage.coveredList.includes(target) ? '换着吃' : '补上缺口',
    });
  }
  return suggestions.slice(0, 5);
}

export function allCategories(): Category[] {
  return [...CATEGORIES];
}

export interface DayCoveragePoint {
  date: string;
  /** 除「其他」外的实际品类数 */
  covered: number;
  valid: boolean;
}

/** 最近 N 天逐日品类覆盖与有效日判定（帧5 柱图数据源，只算不下结论） */
export async function weekCoverage(db: Db, end: string, days = 7): Promise<DayCoveragePoint[]> {
  const out: DayCoveragePoint[] = [];
  const cursor = new Date(`${end}T00:00:00`);
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(cursor.getTime());
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const items = await itemsOnDate(db, key);
    const records = await recordsOnDate(db, key);
    const coverage = coverageOfItems(key, items);
    out.push({
      date: key,
      covered: coverage.coveredList.filter((c) => c !== 'other').length,
      valid: isValidDay(records, coverage.coveredList),
    });
  }
  return out;
}
