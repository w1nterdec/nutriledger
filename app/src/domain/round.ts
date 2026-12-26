/** 呈现层舍入口径（方案-v2 §六）：热量 10 kcal 步进、宏量 1 g、钠 10 mg。
 *  唯一豁免：每 100 g 明细保留一位小数（不是向用户呈现的日汇总）。 */

export const STEPS = { kcal: 10, macro: 1, sodium: 10 } as const;

export function roundTo(value: number, step: number): number {
  if (!Number.isFinite(value)) throw new Error(`roundTo 收到非有限值: ${value}`);
  if (step <= 0) throw new Error(`roundTo 步进必须为正: ${step}`);
  return Math.round(value / step) * step;
}

export const roundKcal = (value: number): number => roundTo(value, STEPS.kcal);
export const roundMacro = (value: number): number => roundTo(value, STEPS.macro);
export const roundSodium = (value: number): number => roundTo(value, STEPS.sodium);

/** 每 100 g 明细：一位小数，不参与 10 kcal 步进 */
export const roundPer100 = (value: number): number => {
  if (!Number.isFinite(value)) throw new Error(`roundPer100 收到非有限值: ${value}`);
  return Math.round(value * 10) / 10;
};
