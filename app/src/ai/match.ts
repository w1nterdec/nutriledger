import type { Db } from '../db/port';
import { searchFoods, type FoodRow } from '../db/repo';
import type { AiItem } from './contract';

export interface MatchedItem {
  item: AiItem;
  food: FoodRow | null;
  /** 匹配分 0–1，只用于排序与置信合成，不进验收口径 */
  score: number;
}

const norm = (s: string): string => s.replace(/\s/g, '').toLowerCase();

/** 匹配顺序：个人库（常吃/自建/别名精确）→ 标准库，未命中交回手动搜索 */
export async function matchItems(db: Db, items: readonly AiItem[]): Promise<MatchedItem[]> {
  const out: MatchedItem[] = [];
  for (const item of items) {
    const candidates = await searchFoods(db, item.name, 5);
    const exact = candidates.find((c) => norm(c.name) === norm(item.name));
    const aliasHit = candidates[0];
    const food = exact ?? aliasHit ?? null;
    const score = exact ? 1 : aliasHit ? 0.6 : 0;
    out.push({ item, food, score });
  }
  return out;
}

/** 系统信号合成置信：匹配分 + 区间宽度，只出高/中/低 */
export function confidenceOf(matched: MatchedItem): 'high' | 'medium' | 'low' {
  const width = matched.item.gramsHigh - matched.item.gramsLow;
  const ratio = matched.item.grams > 0 ? width / matched.item.grams : 1;
  if (matched.item.confidence === 'low' || !matched.food) return 'low';
  if (matched.score >= 0.9 && ratio <= 0.6) return 'high';
  return 'medium';
}
