import type { Db } from '../db/port';
import { listFoodCandidates } from './store';
import { decideMeal } from './mealTime';

/**
 * 无模型时的本地直记：只做确定性切词与本地库匹配，不产营养数字。
 * 有模型时这条路径不启用——AI 识别经工具调用走同一条执行器。
 */
export interface LocalItem {
  name: string;
  grams_low: number;
  grams_high: number;
  categories: string[];
  matched: boolean;
}

const UNIT_GRAMS: Record<string, [number, number]> = {
  碗: [180, 260],
  杯: [200, 300],
  个: [50, 70],
  片: [20, 40],
  块: [40, 60],
  勺: [10, 15],
};

const VERBS = /^(吃了|喝了|来份|来个|加了|配了|再加|还吃|还喝)/;

const CN_NUM: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 半: 0.5 };
const TIME_WORDS = /^(中午|晚上|早上|早晨|刚才|刚|刚刚|凌晨|下午|昨天|今晚|今早)/;

function gramsFromText(segment: string): { low: number; high: number } | null {
  const num = segment.match(/(\d+(?:\.\d+)?)\s*(g|克|ml|毫升)/i);
  if (num) {
    const value = Number(num[1]);
    return { low: Math.round(value * 0.9), high: Math.round(value * 1.1) };
  }
  for (const [unit, [low, high]] of Object.entries(UNIT_GRAMS)) {
    if (segment.includes(unit)) return { low, high };
  }
  const cn = segment.match(new RegExp(`([${Object.keys(CN_NUM).join('')}])(两|碗|杯|个)`));
  if (cn) {
    const value = (CN_NUM[cn[1] ?? ''] ?? 0) * (cn[2] === '两' ? 50 : UNIT_GRAMS[cn[2] as '碗']?.[1] ?? 100);
    return { low: Math.round(value * 0.9), high: Math.round(value * 1.1) };
  }
  const liang = segment.match(/(\d+)\s*两/);
  if (liang) {
    const value = Number(liang[1]) * 50;
    return { low: Math.round(value * 0.9), high: Math.round(value * 1.1) };
  }
  return null;
}

export async function localParse(
  db: Db,
  text: string,
  at: Date = new Date(),
): Promise<{ items: LocalItem[]; mealType: ReturnType<typeof decideMeal>['mealType'] }> {
  const decision = decideMeal(text, null, at);
  const segments = text
    .replace(/[。！？!?；;]/g, ',')
    .split(/[,，、]+|\s+(?:和|跟|还有)\s+/u)
    .map((s) => s.trim().replace(VERBS, '').trim())
    .filter((s) => s.length > 0 && s.length <= 20);

  const candidates = await listFoodCandidates(db);
  const items: LocalItem[] = [];
  for (const rawSegment of segments.slice(0, 6)) {
    const grams = gramsFromText(rawSegment) ?? { low: 80, high: 120 };
    const segment = rawSegment.replace(TIME_WORDS, '').replace(/[，。！？,.!?]/g, '');
    // 最长命中优先：本地库里的名字出现在原话里就算命中，品类取自库
    const hit = [...candidates]
      .filter((c) => c.name.length >= 2 && segment.includes(c.name))
      .sort((a, b) => b.name.length - a.name.length)[0];
    items.push({
      name: hit?.name ?? (segment.replace(/\d+.*$/, '').slice(0, 8) || '未识别'),
      grams_low: grams.low,
      grams_high: grams.high,
      categories: [hit?.category ?? 'other'],
      matched: Boolean(hit),
    });
  }
  return { items, mealType: decision.mealType };
}
