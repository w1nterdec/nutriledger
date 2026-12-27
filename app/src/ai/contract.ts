/**
 * AI 契约（方案-v2 §五 / 复核 P0-3）：
 * - AI 只出菜名与克数区间，任何营养数字字段一律丢弃（不整单作废）
 * - 置信只出高/中/低三档，模型自报的百分比永不展示
 * - 克数取区间中位偏上，作为默认值
 */
export type Confidence = 'high' | 'medium' | 'low';

export interface AiItem {
  name: string;
  gramsLow: number;
  gramsHigh: number;
  /** 默认克数：区间中位偏上（low + 60% 区间宽） */
  grams: number;
  confidence: Confidence;
}

export interface ParsedAiResult {
  items: AiItem[];
  /** 被丢弃的营养字段名（用于「已忽略模型给的营养值」提示） */
  dropped: string[];
  /** 被跳过的条目原因码（不带原文，避免把模型输出原文带进 UI） */
  skipped: SkipCode[];
}

/** 跳过原因码（稳定可测，不展示模型原文） */
export type SkipCode = 'missing_name' | 'bad_range' | 'unit_unknown' | 'range_out_of_bounds' | 'not_object';

const NUTRITION_FIELD = /(kcal|calorie|energy|protein|fat|carb|sugar|sodium|calcium|iron|fiber|fibre|营养|热量|卡路里|蛋白|脂肪|碳水|钠|钙|铁|纤维|糖)/i;

export function pickGrams(low: number, high: number): number {
  const lo = Number.isFinite(low) ? Math.max(low, 0) : 0;
  const hi = Number.isFinite(high) ? Math.max(high, lo) : lo;
  const grams = lo + (hi - lo) * 0.6;
  return Math.max(1, Math.round(grams));
}

function bucketConfidence(value: unknown): Confidence {
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'high' || v === '中高' || v === '高') return 'high';
    if (v === 'low' || v === '低') return 'low';
    if (v === 'medium' || v === 'mid' || v === '中') return 'medium';
    const pct = Number.parseFloat(v.replace('%', ''));
    if (Number.isFinite(pct)) return pct >= 0.75 || pct >= 75 ? 'high' : pct <= 0.45 || pct <= 45 ? 'low' : 'medium';
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const n = value > 1 ? value / 100 : value;
    return n >= 0.75 ? 'high' : n <= 0.45 ? 'low' : 'medium';
  }
  return 'medium';
}

/** 菜名剥离夹带营养：去掉「(200kcal)」「【蛋白质 12g】」这类尾巴 */
export function stripNutritionFromName(raw: string): string {
  const bracket = /[（(【\[][^）)】\]]*?(kcal|千卡|千焦|kj|热量|卡路里|蛋白质|脂肪|碳水|钠)[^）)】\]]*[）)】\]]/gi;
  const trailing = /\s*\d+(\.\d+)?\s*(kcal|千卡|kj)\b/gi;
  return raw.replace(bracket, '').replace(trailing, '').trim();
}

const MAX_GRAMS = 2000;

function readRange(item: Record<string, unknown>): { low: number; high: number } | null {
  const range = item.grams_range ?? item.gramsRange ?? item.range;
  if (Array.isArray(range) && range.length >= 2) {
    const low = Number(range[0]);
    const high = Number(range[1]);
    if (Number.isFinite(low) && Number.isFinite(high) && high > 0 && high >= low) {
      return { low: Math.max(0, low), high };
    }
  }
  const lowRaw = item.grams_low ?? item.gramsLow ?? item.grams_min;
  const highRaw = item.grams_high ?? item.gramsHigh ?? item.grams_max;
  if (lowRaw !== undefined || highRaw !== undefined) {
    const low = Number(lowRaw);
    const high = Number(highRaw);
    if (Number.isFinite(low) && Number.isFinite(high) && high > 0 && high >= low) {
      return { low: Math.max(0, low), high };
    }
  }
  const single = Number(item.grams ?? item.amount ?? item.weight);
  if (Number.isFinite(single) && single > 0) {
    return { low: single * 0.8, high: single * 1.2 };
  }
  return null;
}

export function parseAiResult(raw: unknown): ParsedAiResult {
  const dropped = new Set<string>();
  const skipped: SkipCode[] = [];
  const items: AiItem[] = [];

  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { items?: unknown })?.items)
      ? ((raw as { items: unknown[] }).items as unknown[])
      : Array.isArray((raw as { dishes?: unknown })?.dishes)
        ? ((raw as { dishes: unknown[] }).dishes as unknown[])
        : [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') {
      skipped.push('not_object');
      continue;
    }
    const item = entry as Record<string, unknown>;
    for (const key of Object.keys(item)) {
      if (NUTRITION_FIELD.test(key)) dropped.add(key);
    }

    // 单位纪律：只接受克（或 kg/ml 明确换算）；其它单位不当克
    const unitRaw = item.unit ?? item.unit_name ?? item.measure;
    if (unitRaw !== undefined && unitRaw !== null) {
      const unit = String(unitRaw).trim().toLowerCase();
      const known = ['', 'g', 'gram', 'grams', '克', 'kg', '千克', 'ml', '毫升'];
      if (!known.includes(unit)) {
        skipped.push('unit_unknown');
        continue;
      }
      if ((unit === 'kg' || unit === '千克') && typeof item.grams === 'number') {
        item.grams = item.grams * 1000;
      }
    }

    const name = stripNutritionFromName(String(item.name ?? item.dish ?? '')).trim();
    const range = readRange(item);
    if (!name) {
      skipped.push('missing_name');
      continue;
    }
    if (!range) {
      skipped.push('bad_range');
      continue;
    }
    if (range.high > MAX_GRAMS || range.low < 0 || range.low > range.high) {
      skipped.push('range_out_of_bounds');
      continue;
    }
    items.push({
      name,
      gramsLow: Math.round(range.low),
      gramsHigh: Math.round(range.high),
      grams: pickGrams(range.low, range.high),
      confidence: bucketConfidence(item.confidence ?? item.conf),
    });
  }

  return { items, dropped: [...dropped], skipped };
}

/** 请求提示词：明确禁止输出营养数值（系统侧仍会丢弃，双保险） */
export const SYSTEM_PROMPT =
  '你是食堂餐盘识别助手。只输出菜品名称与克数区间，绝不输出任何热量或营养素数值。' +
  '输出 JSON：{"items":[{"name":"菜名","grams_low":整数,"grams_high":整数,"confidence":"high|medium|low"}]}。' +
  '无法判断的条目不要编造。';

export type AiFailure = 'no_key' | 'offline' | 'timeout' | 'http' | 'parse';

export interface AiCallResult {
  ok: boolean;
  items: AiItem[];
  dropped: string[];
  failure?: AiFailure;
}
