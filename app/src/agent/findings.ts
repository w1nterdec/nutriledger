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

/** 有效日：≥2 顿正餐且热量 > 目标下限 60%（与 v0.x 分析口径一致） */
export function isValidDay(items: { grams: number; kcal_100: number | null }[], records: { meal_type: string }[], kcalLow = 1940): boolean {
  const mains = records.filter((r) => r.meal_type === 'breakfast' || r.meal_type === 'lunch' || r.meal_type === 'dinner').length;
  if (mains < 2) return false;
  const kcal = items.reduce((sum, i) => sum + (i.kcal_100 === null ? 0 : (i.kcal_100 * i.grams) / 100), 0);
  return kcal > kcalLow * 0.6;
}

/** 先说种类缺口与重复，再说蛋白/主食轮换；热量只粗校验 */
export async function analyzeDay(db: Db, date: string, kcalLow = 1940): Promise<{ valid: boolean; coverage: ReturnType<typeof coverageOfItems>; findings: Finding[] }> {
  const items = await itemsOnDate(db, date);
  const records = await recordsOnDate(db, date);
  const coverage = coverageOfItems(date, items);
  const findings: Finding[] = [];

  if (!isValidDay(items, records, kcalLow)) {
    findings.push({
      code: 'low_coverage',
      severity: 'info',
      title: '今天记的还不够判断',
      detail: '至少两顿正餐且热量过线才谈得上规律，先记。',
    });
    return { valid: false, coverage, findings };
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

  return { valid: true, coverage, findings };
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
