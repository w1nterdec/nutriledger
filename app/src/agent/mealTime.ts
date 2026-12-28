import type { MealType } from '../db/schema';

/**
 * 餐次研判：明说 > 语义 > 时间窗。
 * 营养日 04:00 切分——04:00 前吃的算前一天（夜宵归前日）。
 */
export const MEAL_LABEL: Record<MealType, string> = {
  breakfast: '早餐',
  lunch: '午餐',
  dinner: '晚餐',
  snack: '加餐/夜宵',
};

const SEMANTIC: { keys: readonly string[]; meal: MealType }[] = [
  { keys: ['早餐', '早饭', '早点', '早茶', '过早'], meal: 'breakfast' },
  { keys: ['午餐', '午饭', '中午', '中饭'], meal: 'lunch' },
  { keys: ['晚餐', '晚饭', '晚上', '夜宵', '宵夜', '半夜'], meal: 'dinner' },
  { keys: ['加餐', '零食', '下午茶', '点心'], meal: 'snack' },
];

export function mealTypeForHour(hour: number): MealType {
  if (hour >= 4 && hour < 10) return 'breakfast';
  if (hour >= 10 && hour < 15) return 'lunch';
  if (hour >= 15 && hour < 21) return 'dinner';
  return 'snack';
}

/** 语义命中优先于时间窗 */
export function inferMealType(text: string, at: Date = new Date()): { meal: MealType; by: 'explicit' | 'semantic' | 'window' } {
  const lower = text.toLowerCase();
  for (const rule of SEMANTIC) {
    if (rule.keys.some((key) => lower.includes(key))) return { meal: rule.meal, by: 'semantic' };
  }
  return { meal: mealTypeForHour(at.getHours()), by: 'window' };
}

/** 营养日：04:00 之前算前一天（夜宵归前日） */
export function nutritionDate(at: Date): { date: string; previousDay: boolean } {
  const shifted = new Date(at.getTime());
  if (shifted.getHours() < 4) shifted.setDate(shifted.getDate() - 1);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const d = String(shifted.getDate()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, previousDay: shifted.getDate() !== at.getDate() };
}

export interface MealDecision {
  mealType: MealType;
  localDate: string;
  basis: 'explicit' | 'semantic' | 'window';
  /** 回执里给用户看的一句话 */
  receipt: string;
}

export function decideMeal(text: string, explicitMeal: MealType | null, at: Date = new Date()): MealDecision {
  const { date, previousDay } = nutritionDate(at);
  if (explicitMeal) {
    return {
      mealType: explicitMeal,
      localDate: date,
      basis: 'explicit',
      receipt: `记为${MEAL_LABEL[explicitMeal]} · ${date}${previousDay ? '（04:00 前算前一天）' : ''}`,
    };
  }
  const inferred = inferMealType(text, at);
  return {
    mealType: inferred.meal,
    localDate: date,
    basis: inferred.by,
    receipt: `按${inferred.by === 'semantic' ? '语义' : '时间窗'}记为${MEAL_LABEL[inferred.meal]} · ${date}${previousDay ? '（04:00 前算前一天）' : ''}`,
  };
}
