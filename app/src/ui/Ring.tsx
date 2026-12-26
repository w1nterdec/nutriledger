import { ringGeometry } from './ring-geometry';

/**
 * 热量环 —— 区间口径（方案-v2 §六 / 设计稿 F1）：
 * - 满环 = 区间上限 high（2370），不是单点目标 2150
 * - low–high 为可接受区间，环上打两条 hairline 刻度
 * - 只有 > high 才标「偏多」，且弧不变色
 * - 无记录时显示「—」，不显示 0（不做热量审判）
 * 环弧与数字都不用过冲缓动。
 */
interface Props {
  /** 已摄入 kcal；null = 尚未记录 */
  value: number | null;
  /** 区间下限 */
  low: number;
  /** 区间上限 = 满环 */
  high: number;
  /** 环直径（px） */
  size?: number;
}

const STROKE = 10;

export function Ring({ value, low, high, size = 176 }: Props) {
  const r = (size - STROKE) / 2;
  const c = 2 * Math.PI * r;
  const center = size / 2;

  const safeHigh = high > 0 ? high : 1;
  const { ratio, over, overflow } = ringGeometry(value, high);

  const tickAt = (kcal: number): number => {
    const at = Math.min(Math.max(kcal / safeHigh, 0), 1);
    // 0° = 顶部，顺时针
    return at * 360;
  };

  return (
    <div class="ring" style={{ width: `${size}px`, height: `${size}px` }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={
          value === null
            ? '今天还没有记录'
            : `已摄入 ${value} 千卡，可接受区间 ${low}–${high} 千卡`
        }
      >
        <circle
          cx={center}
          cy={center}
          r={r}
          fill="none"
          stroke="var(--track)"
          stroke-width={STROKE}
        />
        {ratio > 0 ? (
          <circle
            cx={center}
            cy={center}
            r={r}
            fill="none"
            stroke="var(--green)"
            stroke-width={STROKE}
            stroke-linecap="round"
            stroke-dasharray={`${c * ratio} ${c}`}
            transform={`rotate(-90 ${center} ${center})`}
          />
        ) : null}
        {[low, high].map((kcal) => (
          <line
            key={kcal}
            x1={center}
            y1={STROKE / 2 - 3}
            x2={center}
            y2={STROKE / 2 + 5}
            stroke="var(--ink)"
            stroke-width="1"
            opacity="0.35"
            transform={`rotate(${tickAt(kcal)} ${center} ${center})`}
          />
        ))}
      </svg>
      <div class="ring__label">
        {value === null ? (
          <>
            <span class="ring__empty">今天还没记</span>
            <span class="cap">上限 {high} kcal</span>
          </>
        ) : (
          <>
            <span class="hero">{value}</span>
            <span class="cap">/ {high} kcal</span>
          </>
        )}
      </div>
      {over ? (
        <span class="ring__flag cap">偏多 · 超出上限 {overflow} kcal</span>
      ) : null}
    </div>
  );
}
