/**
 * 热量环几何口径（纯函数，便于单测；UI 只负责画）：
 * - 满环 = 区间上限 high（2370），不是单点目标 2150
 * - 只有 > high 才算偏多；环弧永不变色
 * - 未记录（null）不画弧、不显示 0
 */
export interface RingGeometry {
  /** 弧长比例 0–1 */
  ratio: number;
  /** 是否超过区间上限 */
  over: boolean;
  /** 超出上限的 kcal（未超出为 0） */
  overflow: number;
}

export function ringGeometry(value: number | null, high: number): RingGeometry {
  if (value === null || !Number.isFinite(value)) {
    return { ratio: 0, over: false, overflow: 0 };
  }
  const safeHigh = Number.isFinite(high) && high > 0 ? high : 1;
  const ratio = Math.min(Math.max(value / safeHigh, 0), 1);
  const over = value > safeHigh && high > 0;
  return { ratio, over, overflow: over ? value - safeHigh : 0 };
}
