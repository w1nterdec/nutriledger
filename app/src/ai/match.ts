import type { Db } from '../db/port';
import { searchFoods, type FoodRow } from '../db/repo';
import type { AiItem } from './contract';

export interface MatchedItem {
  item: AiItem;
  food: FoodRow | null;

  score: number;
}

const norm = (s: string): string => s.replace(/\s/g, '').toLowerCase();

/** 名称相似度 0–1：包含关系与最长公共子串两者取高 */
export function similarity(a: string, b: string): number {
  const left = norm(a);
  const right = norm(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const shorter = left.length <= right.length ? left : right;
  const longer = left.length <= right.length ? right : left;
  if (longer.includes(shorter)) return shorter.length / longer.length;
  for (let len = shorter.length - 1; len >= 2; len -= 1) {
    for (let i = 0; i + len <= shorter.length; i += 1) {
      if (longer.includes(shorter.slice(i, i + len))) return len / longer.length;
    }
  }
  return 0;
}

export async function matchItems(db: Db, items: readonly AiItem[]): Promise<MatchedItem[]> {
  const out: MatchedItem[] = [];
  for (const item of items) {
    const candidates = await searchFoods(db, item.name, 5);
    const exact = candidates.find((c) => norm(c.name) === norm(item.name));
    const best = candidates
      .map((food) => ({ food, similarity: similarity(item.name, food.name) }))
      .sort((a, b) => b.similarity - a.similarity)[0];
    // 低于阈值不认：宁可让用户改选，也不默认匹配到错的食物
    const aliasHit = !exact && best && best.similarity >= 0.6 ? best.food : null;
    const food = exact ?? aliasHit ?? null;
    const score = exact ? 1 : aliasHit ? (best?.similarity ?? 0) : 0;
    out.push({ item, food, score });
  }
  return out;
}

export function confidenceOf(matched: MatchedItem): 'high' | 'medium' | 'low' {
  const width = matched.item.gramsHigh - matched.item.gramsLow;
  const ratio = matched.item.grams > 0 ? width / matched.item.grams : 1;
  if (matched.item.confidence === 'low' || !matched.food) return 'low';
  if (matched.score >= 0.9 && ratio <= 0.6) return 'high';
  return 'medium';
}
