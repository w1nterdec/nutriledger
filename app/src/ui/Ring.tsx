/** 热量环：环弧与数字均无过冲缓动 */
interface Props {
  /** 已摄入 kcal */
  value: number;
  /** 目标 kcal */
  goal: number;
  /** 环直径（px） */
  size?: number;
}

const STROKE = 10;

export function Ring({ value, goal, size = 176 }: Props) {
  const clamped = goal > 0 ? Math.min(Math.max(value / goal, 0), 1) : 0;
  const r = (size - STROKE) / 2;
  const c = 2 * Math.PI * r;
  const over = value > goal;

  return (
    <div class="ring" style={{ width: `${size}px`, height: `${size}px` }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img"
        aria-label={`已摄入 ${value} 千卡，目标 ${goal} 千卡`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track)"
          stroke-width={STROKE}
        />
        {clamped > 0 ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={over ? 'var(--clay)' : 'var(--green)'}
            stroke-width={STROKE}
            stroke-linecap="round"
            stroke-dasharray={`${c * clamped} ${c}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </svg>
      <div class="ring__label">
        <span class="hero">{value}</span>
        <span class="cap">/ {goal} kcal</span>
      </div>
      {over ? <span class="ring__flag cap">偏多</span> : null}
    </div>
  );
}
