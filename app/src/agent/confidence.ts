/** 置信本地合成：只出高/中/低，不引入数值，不心算。 */
export type Confidence = 'high' | 'medium' | 'low';

export interface ConfidenceInput {
  /** 模型自报（可能没给） */
  declared?: string | null;
  /** 是否命中本地库（精确 > 别名 > 无） */
  match: 'exact' | 'alias' | 'none';
  /** 克数区间宽度与点值的比 */
  ratio?: number;
  /** 品类是否明确 */
  categoryKnown?: boolean;
  /** 有用户校准记录 */
  calibrated?: boolean;
}

export function synthConfidence(input: ConfidenceInput): Confidence {
  if (input.declared === 'low') return 'low';
  if (input.match === 'none') return 'low';
  const ratio = input.ratio ?? 1;
  if (input.declared === 'low') return 'low';
  if (
    (input.match === 'exact' || input.calibrated) &&
    (input.categoryKnown ?? true) &&
    ratio <= 0.6 &&
    input.declared !== 'medium'
  ) {
    return 'high';
  }
  if (input.match === 'alias' && ratio <= 0.8) return 'medium';
  return ratio > 1 ? 'low' : 'medium';
}

/** 区间宽度占点值的比例 */
export function widthRatio(low: number, high: number, point: number): number {
  if (!Number.isFinite(point) || point <= 0) return 1;
  if (!Number.isFinite(low) || !Number.isFinite(high)) return 1;
  return (high - low) / point;
}
