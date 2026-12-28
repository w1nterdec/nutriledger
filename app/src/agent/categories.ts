/** 品类口径：10 类，主指标。AI 只打标签，汇总与缺口全在本地算。 */
export const CATEGORIES = [
  'grain_potato',
  'vegetable',
  'fruit',
  'meat_poultry',
  'aquatic',
  'egg',
  'dairy',
  'soy_nut',
  'fat_oil',
  'other',
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  grain_potato: '谷薯',
  vegetable: '蔬菜',
  fruit: '水果',
  meat_poultry: '畜禽肉',
  aquatic: '水产',
  egg: '蛋',
  dairy: '奶',
  soy_nut: '大豆坚果',
  fat_oil: '油脂',
  other: '其他',
};

export const MAIN_CATEGORIES: readonly Category[] = ['grain_potato', 'vegetable', 'fruit', 'meat_poultry', 'aquatic', 'egg', 'dairy', 'soy_nut'];

export function isCategory(value: unknown): value is Category {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

export interface CategoryCoverage {
  date: string;
  /** 今日品类 n/10（含「其他」占位） */
  covered: number;
  total: number;
  coveredList: Category[];
  missing: Category[];
}

/** 汇总某日的品类覆盖：meal_items.categories 是多标签，去重后计数 */
export function coverageOfItems(
  date: string,
  items: readonly { categories: string }[],
): CategoryCoverage {
  const seen = new Set<Category>();
  for (const item of items) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(item.categories);
    } catch {
      parsed = [];
    }
    if (!Array.isArray(parsed)) continue;
    for (const value of parsed) {
      if (isCategory(value)) seen.add(value);
    }
  }
  const coveredList = CATEGORIES.filter((c) => seen.has(c));
  return {
    date,
    covered: coveredList.length,
    total: CATEGORIES.length,
    coveredList,
    missing: CATEGORIES.filter((c) => !seen.has(c)),
  };
}
