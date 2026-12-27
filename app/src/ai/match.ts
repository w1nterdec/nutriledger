import type { Db } from '../db/port';
import { searchFoods, type FoodRow } from '../db/repo';
import type { AiItem } from './contract';

export interface MatchedItem {
  item: AiItem;
  food: FoodRow | null;

  score: number;
}

const norm = (s: string): string => s.replace(/\s/g, '').toLowerCase();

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

export function confidenceOf(matched: MatchedItem): 'high' | 'medium' | 'low' {
  const width = matched.item.gramsHigh - matched.item.gramsLow;
  const ratio = matched.item.grams > 0 ? width / matched.item.grams : 1;
  if (matched.item.confidence === 'low' || !matched.food) return 'low';
  if (matched.score >= 0.9 && ratio <= 0.6) return 'high';
  return 'medium';
}
