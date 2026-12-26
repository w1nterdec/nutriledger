import type { Basis, Category, FoodState, Source } from '../../src/db/schema';

/** 种子条目（与 foods 表列一一对应；产物 seed.json 在仓外生成，不入库） */
export interface SeedFood {
  id: string;
  name: string;
  name_norm: string;
  category: Category;
  source: Source;
  source_ref: string | null;
  state: FoodState;
  basis: Basis;
  edible_pct: number | null;
  kcal_100: number | null;
  protein_100: number | null;
  fat_100: number | null;
  carb_100: number | null;
  fiber_100: number | null;
  sodium_100: number | null;
  calcium_100: number | null;
  iron_100: number | null;
  added_sugar_100: number | null;
  quality_flags: string[];
  license_note: string | null;
  fetched_at: string | null;
  aliases: { alias: string; kind: 'synonym' | 'pinyin' | 'initials' }[];
  portions: { label: string; grams: number }[];
  tier: 1 | 2;
}

/** 人工定性 overlay：生熟 / 食部 / 类目 / 别名 / 份量（照复核 P0-2，一处定义） */
export interface CurateRecord {
  source: Source;
  source_ref: string;
  state: FoodState;
  category: Category;
  edible_pct?: number | null;
  tier?: 1 | 2;
  aliases?: string[];
  portions?: { label: string; grams: number }[];
  license_note?: string;
  note?: string;
}

export interface Manifest {
  schema_version: number;
  generated_at: string;
  sources: string[];
  counts: {
    total: number;
    tier1: number;
    dishes: number;
    by_category: Record<string, number>;
    by_source: Record<string, number>;
    by_state: Record<string, number>;
  };
  null_rate: Record<string, number>;
  qa: { errors: number; warnings: number };
}

export interface QaIssue {
  level: 'error' | 'warning';
  source_ref: string | null;
  message: string;
}
