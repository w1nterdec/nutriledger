import { roundKcal, roundMacro, roundTo } from './round';

/** 目标公式（产品定义 §六，DRIs 2023 基准）：
 *  人群基准 × 活动系数，方向护栏 ±300，宏量按供能比 15/25/60。
 *  体重极端偏离时只提示不自动缩放（由 UI 处理），这里不做体重放大。 */

export type Sex = 'male' | 'female';
export type AgeBand = '18-29' | '30-49';
export type Activity = 'sedentary' | 'normal' | 'active';
export type Direction = 'maintain' | 'lose' | 'gain';

export interface Profile {
  sex: Sex;
  ageBand: AgeBand;
  activity: Activity;
  direction: Direction;
  /** 增重档可按 1.6 g/kg 上调蛋白，需要体重；缺省则用供能比下限 */
  weightKg?: number;
}

export interface Goals {
  kcal: number;
  kcalLow: number;
  kcalHigh: number;
  protein_g: number;
  fat_g: number;
  carb_g: number;
  fiber_g: number;
  sodium_mg: number;
  calcium_mg: number;
  iron_mg: number;
  /** 可追溯的输入与中间量，落 goals.basis_json */
  basis: Record<string, string | number>;
}

export type GoalsResult = { ok: true; goals: Goals } | { ok: false; reason: string };

const BASE_KCAL: Record<Sex, Record<AgeBand, number>> = {
  male: { '18-29': 2150, '30-49': 2050 },
  female: { '18-29': 1700, '30-49': 1700 },
};

const ACTIVITY_FACTOR: Record<Activity, number> = {
  sedentary: 1.0,
  normal: 1.15,
  active: 1.3,
};

/** 减重下限：低于此值拒绝，不自动兜底成「刚好下限」 */
const LOSE_FLOOR: Record<Sex, number> = { male: 1600, female: 1300 };

const PROTEIN_MIN_G: Record<Sex, number> = { male: 65, female: 55 };
const IRON_MG: Record<Sex, number> = { male: 12, female: 18 };

export function computeGoals(profile: Profile): GoalsResult {
  const base = BASE_KCAL[profile.sex][profile.ageBand];
  const adjusted = base * ACTIVITY_FACTOR[profile.activity];

  let kcal = adjusted;
  if (profile.direction === 'lose') kcal = adjusted - 300;
  if (profile.direction === 'gain') kcal = adjusted + 300;

  if (profile.direction === 'lose' && kcal < LOSE_FLOOR[profile.sex]) {
    return {
      ok: false,
      reason: `减重目标低于安全下限（${LOSE_FLOOR[profile.sex]} kcal），请选维持或手动改目标`,
    };
  }

  const energy = Math.round(kcal);

  const proteinFromRatio = (energy * 0.15) / 4;
  const proteinGain = profile.direction === 'gain' && profile.weightKg ? profile.weightKg * 1.6 : 0;
  const protein = Math.max(proteinFromRatio, PROTEIN_MIN_G[profile.sex], proteinGain);

  const fat = (energy * 0.25) / 9;
  const carb = (energy * 0.6) / 4;

  return {
    ok: true,
    goals: {
      kcal: roundKcal(energy),
      // 区间 = 目标 ±10%，10 kcal 步进（2150 → 1940 / 2370）
      kcalLow: roundTo(energy * 0.9, 10),
      kcalHigh: roundTo(energy * 1.1, 10),
      protein_g: roundMacro(protein),
      fat_g: roundMacro(fat),
      carb_g: roundMacro(carb),
      fiber_g: 25,
      sodium_mg: 2000,
      calcium_mg: 800,
      iron_mg: IRON_MG[profile.sex],
      basis: {
        source: 'DRIs 2023 + 膳食指南 2022',
        baseKcal: base,
        activityFactor: ACTIVITY_FACTOR[profile.activity],
        directionDelta: profile.direction === 'maintain' ? 0 : profile.direction === 'lose' ? -300 : 300,
        proteinRatio: 0.15,
        fatRatio: 0.25,
        carbRatio: 0.6,
      },
    },
  };
}
