import { BASES, CATEGORIES, SOURCES, STATES, type Category } from '../../src/db/schema';
import type { QaIssue, SeedFood } from './types';

const inList = (list: readonly string[], value: string): boolean => list.includes(value);

/**
 * 校验与打标：宁可少一条，也不编一个数字。
 * 未知营养一律 null；只有「有出处且非负」的数值才算已知。
 */
export function validate(food: SeedFood, seenIds: Set<string>): QaIssue[] {
  const issues: QaIssue[] = [];
  const ref = food.source_ref;

  if (!food.name.trim()) issues.push({ level: 'error', source_ref: ref, message: '缺少名称' });
  if (!inList(CATEGORIES, food.category))
    issues.push({ level: 'error', source_ref: ref, message: `类目不在 12 枚举内: ${food.category}` });
  if (!inList(SOURCES, food.source))
    issues.push({ level: 'error', source_ref: ref, message: `来源不在枚举内: ${food.source}` });
  if (!inList(STATES, food.state))
    issues.push({ level: 'error', source_ref: ref, message: `生熟状态非法: ${food.state}` });
  if (!inList(BASES, food.basis))
    issues.push({ level: 'error', source_ref: ref, message: `营养基准非法: ${food.basis}` });

  if (seenIds.has(food.id)) {
    issues.push({ level: 'error', source_ref: ref, message: `id 重复: ${food.id}` });
  }

  const kcal = food.kcal_100;
  if (kcal === null) {
    issues.push({ level: 'warning', source_ref: ref, message: '热量未知，条目仍可入库但不可入规则判定' });
  } else if (kcal < 0) {
    issues.push({ level: 'error', source_ref: ref, message: `热量为负: ${kcal}` });
  }

  if (food.edible_pct !== null && (food.edible_pct <= 0 || food.edible_pct > 100)) {
    issues.push({ level: 'error', source_ref: ref, message: `可食部比例越界: ${food.edible_pct}` });
  }

  // 类目与生熟必须人工定性；缺一个就进打标队列
  if (food.category === 'other' && food.tier === 1) {
    issues.push({ level: 'warning', source_ref: ref, message: '精选条目落在「其他」类目，需人工复核' });
  }

  return issues;
}

/** 类目覆盖配额（v2 §四）：精选 150 条的口径，逐类目标的下限 */
export const TIER1_QUOTA: Partial<Record<Category, number>> = {
  grain_potato: 20,
  vegetable: 25,
  fruit: 15,
  meat_poultry: 20,
  aquatic: 10,
  egg: 6,
  dairy: 8,
  soy_nut: 8,
  fat_oil: 5,
  drink_dessert: 8,
  composite_dish: 15,
  other: 10,
};

export function quotaReport(foods: readonly SeedFood[]): Record<string, { have: number; need: number }> {
  const tier1 = foods.filter((f) => f.tier === 1);
  const out: Record<string, { have: number; need: number }> = {};
  for (const [category, need] of Object.entries(TIER1_QUOTA)) {
    const have = tier1.filter((f) => f.category === category).length;
    out[category] = { have, need: need ?? 0 };
  }
  return out;
}
