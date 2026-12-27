/**
 * USDA FoodData Central · SR Legacy 解析（长表 → 每 100 g 宽表）
 * 数据本体不进仓：调用方给目录，产物写到仓外。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SeedFood } from './types';

/** SR Legacy nutrient id（USDA 固定编号） */
export const NUTRIENT_ID = {
  kcal: '1008',
  protein: '1003',
  fat: '1004',
  carb: '1005',
  fiber: '1079',
  sodium: '1093',
  calcium: '1087',
  iron: '1089',
} as const;

/** 极简 CSV：处理引号内的逗号与转义引号 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows;
}

export interface FoodDescription {
  fdcId: string;
  description: string;
  category: string;
}

export function loadFoods(dir: string): FoodDescription[] {
  const rows = parseCsv(readFileSync(join(dir, 'food.csv'), 'utf8'));
  const head = rows[0] ?? [];
  const idx = {
    fdc: head.indexOf('fdc_id'),
    desc: head.indexOf('description'),
    cat: head.indexOf('food_category_id'),
  };
  const out: FoodDescription[] = [];
  for (const row of rows.slice(1)) {
    const fdcId = row[idx.fdc];
    const description = row[idx.desc];
    if (!fdcId || !description) continue;
    out.push({ fdcId, description, category: row[idx.cat] ?? '' });
  }
  return out;
}

/** food_nutrient 长表 → fdcId -> nutrientId -> 值每 100 g */
export function loadNutrients(dir: string): Map<string, Record<string, number>> {
  const rows = parseCsv(readFileSync(join(dir, 'food_nutrient.csv'), 'utf8'));
  const head = rows[0] ?? [];
  const idx = {
    fdc: head.indexOf('fdc_id'),
    nutrient: head.indexOf('nutrient_id'),
    amount: head.indexOf('amount'),
  };
  const out = new Map<string, Record<string, number>>();
  for (const row of rows.slice(1)) {
    const fdcId = row[idx.fdc];
    const nutrient = row[idx.nutrient];
    const amount = Number(row[idx.amount]);
    if (!fdcId || !nutrient || !Number.isFinite(amount)) continue;
    const bucket = out.get(fdcId) ?? {};
    bucket[nutrient] = amount;
    out.set(fdcId, bucket);
  }
  return out;
}

/** 把一条 USDA 记录转成种子食物（每 100 g，未记录留 null 绝不补 0） */
export function toSeedFood(
  pick: {
    fdcId: string;
    name: string;
    nameNorm: string;
    category: SeedFood['category'];
    state?: SeedFood['state'];
    note?: string;
  },
  foods: FoodDescription[],
  nutrients: Map<string, Record<string, number>>,
  fetchedAt: string,
): SeedFood | null {
  const desc = foods.find((f) => f.fdcId === pick.fdcId);
  const values = nutrients.get(pick.fdcId);
  if (!desc || !values) return null;
  const num = (id: string): number | null => {
    const v = values[id];
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  return {
    id: `usda:${pick.fdcId}`,
    name: pick.name,
    name_norm: pick.nameNorm,
    category: pick.category,
    source: 'usda',
    source_ref: `usda:fdc_id:${pick.fdcId}`,
    state: pick.state ?? 'raw',
    basis: 'per100g_as_sold',
    edible_pct: null,
    kcal_100: num(NUTRIENT_ID.kcal),
    protein_100: num(NUTRIENT_ID.protein),
    fat_100: num(NUTRIENT_ID.fat),
    carb_100: num(NUTRIENT_ID.carb),
    fiber_100: num(NUTRIENT_ID.fiber),
    sodium_100: num(NUTRIENT_ID.sodium),
    calcium_100: num(NUTRIENT_ID.calcium),
    iron_100: num(NUTRIENT_ID.iron),
    added_sugar_100: null,
    quality_flags: [],
    license_note: 'USDA FoodData Central · SR Legacy (public domain)',
    fetched_at: fetchedAt,
    aliases: desc.description ? [{ alias: desc.description.slice(0, 60), kind: 'synonym' }] : [],
    portions: [],
    tier: 1,
  };
}
