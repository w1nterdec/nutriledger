/**
 * 目标口径（单一事实源）：方案-v2.md §六 / 方案-v3增补.md
 * M1 T1.6 前为固定默认值，届时改为由档案公式推导 + goals 留历史。
 */
export interface Targets {
  kcal: number;
  kcalLow: number;
  kcalHigh: number;
  protein_g: number;
  fat_g: number;
  carb_g: number;
  sodium_mg: number;
}

export const DEFAULT_TARGETS: Targets = {
  kcal: 2150,
  kcalLow: 1940,
  kcalHigh: 2370,
  protein_g: 81,
  fat_g: 60,
  carb_g: 323,
  sodium_mg: 2000,
};

/** 未知值统一显示「—」，不是 0 */
export const UNKNOWN = '—';
