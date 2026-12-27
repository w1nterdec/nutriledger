/**
 * 菜品层：配方推导（来源标记 recipe，逐条带配方与推导说明）
 * 口径：每 100 g = 配料营养按克数加权求和 ÷ 成品克数；任一配料某营养未知 → 该营养留 null，不猜 0。
 */
export interface RecipeItem {
  /** 必须能在种子库里按中文名找到 */
  name: string;
  grams: number;
}

export interface Recipe {
  name: string;
  items: RecipeItem[];
  note: string;
  /** 成品克数（加水/蒸发的按成品算；不填=配料克数之和） */
  productGrams?: number;
}

export const RECIPES: Recipe[] = [
  { name: '白粥', items: [{ name: '大米（生）', grams: 50 }], note: '米 50 g，加水熬至约 500 g', productGrams: 500 },
  { name: '小米粥', items: [{ name: '小米（生）', grams: 50 }], note: '小米 50 g，成品约 500 g', productGrams: 500 },
  { name: '番茄炒蛋', items: [{ name: '番茄', grams: 150 }, { name: '鸡蛋', grams: 100 }, { name: '大豆油', grams: 5 }], note: '家常两枚蛋配一个番茄' },
  { name: '青椒炒肉', items: [{ name: '青椒', grams: 150 }, { name: '猪瘦肉', grams: 100 }, { name: '大豆油', grams: 8 }], note: '瘦肉 100 g、青椒 150 g' },
  { name: '白菜炖豆腐', items: [{ name: '大白菜', grams: 200 }, { name: '豆腐', grams: 150 }, { name: '大豆油', grams: 5 }], note: '北豆腐 150 g' },
  { name: '清炒菠菜', items: [{ name: '菠菜', grams: 200 }, { name: '大豆油', grams: 8 }], note: '一把菠菜，油 8 g' },
  { name: '蒜蓉西兰花', items: [{ name: '西兰花', grams: 200 }, { name: '大蒜', grams: 5 }, { name: '大豆油', grams: 8 }], note: '蒜 5 g' },
  { name: '土豆炖牛肉', items: [{ name: '马铃薯', grams: 200 }, { name: '牛腩', grams: 100 }, { name: '大豆油', grams: 5 }], note: '牛腩 100 g' },
  { name: '鸡蛋羹', items: [{ name: '鸡蛋', grams: 100 }], note: '两枚蛋加水蒸，水不计营养', productGrams: 200 },
  { name: '西红柿鸡蛋面', items: [{ name: '面条（生）', grams: 80 }, { name: '番茄', grams: 100 }, { name: '鸡蛋', grams: 50 }, { name: '大豆油', grams: 5 }], note: '干面 80 g' },
  { name: '凉拌黄瓜', items: [{ name: '黄瓜', grams: 200 }, { name: '大蒜', grams: 5 }, { name: '芝麻', grams: 3 }, { name: '大豆油', grams: 2 }], note: '少油凉拌' },
  { name: '红烧鸡腿', items: [{ name: '鸡腿', grams: 150 }, { name: '白砂糖', grams: 5 }, { name: '大豆油', grams: 10 }], note: '带骨称重按可食部 100% 简化' },
  { name: '蒸红薯', items: [{ name: '红薯', grams: 200 }], note: '整只蒸' },
  { name: '燕麦牛奶', items: [{ name: '燕麦片（生）', grams: 40 }, { name: '牛奶', grams: 200 }], note: '早餐碗' },
  { name: '鸡胸沙拉', items: [{ name: '鸡胸肉', grams: 100 }, { name: '生菜', grams: 100 }, { name: '番茄', grams: 80 }], note: '无酱' },
];
