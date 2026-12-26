import { ringGeometry } from './ring-geometry';

/**
 * 热量环（设计稿 F1）：满环 = 区间上限 high（2370），1940–2370 用一条细弧标出可接受带，
 * 已摄入用粗弧；弧永不变色，「偏多」靠文字标记。未记录不画弧、不显示 0。
 * 弧与数字都不用过冲缓动。
 */
interface Props {
  /** 已摄入 kcal；null = 尚未记录 */
  value: number | null;
  /** 区间下限 */
  low: number;
  /** 区间上限 = 满环 */
  high: number;
  /** 是否含估算（估算时数字前加「约」） */
  estimated?: boolean;
  /** 环尺寸（px），设计稿为 112 */
  size?: number;
}

const VIEW = 128;
const R = 52;
const C = 2 * Math.PI * R;

export function Ring({ value, low, high, estimated = false, size = 112 }: Props) {
  const safeHigh = high > 0 ? high : 1;
  const { ratio } = ringGeometry(value, high);

  const lowRatio = Math.min(Math.max(low / safeHigh, 0), 1);
  const bandLen = Math.max(C * (1 - lowRatio), 0);

  const shown = value === null ? null : Math.round(value).toLocaleString('en-US');

  return (
    <div class="ringbox" style={{ width: `${size}px`, height: `${size}px` }}>
      <svg
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        role="img"
        aria-label={
          value === null
            ? '今天还没有记录'
            : `已摄入${estimated ? '约' : ''} ${Math.round(value)} 千卡，可接受区间 ${low} 到 ${high} 千卡`
        }
      >
        <circle cx="64" cy="64" r={R} fill="none" stroke="var(--track)" stroke-width="9" />
        {/* 可接受区间带：从 low 到上限 */}
        <circle
          cx="64"
          cy="64"
          r={R}
          fill="none"
          stroke="var(--carb)"
          stroke-width="3"
          stroke-dasharray={`${bandLen} ${C}`}
          stroke-dashoffset={`${-lowRatio * C}`}
          transform="rotate(-90 64 64)"
        />
        {ratio > 0 ? (
          <circle
            cx="64"
            cy="64"
            r={R}
            fill="none"
            stroke="var(--green)"
            stroke-width="9"
            stroke-linecap="round"
            stroke-dasharray={`${C * ratio} ${C}`}
            transform="rotate(-90 64 64)"
          />
        ) : null}
      </svg>
      <div class="ring-c">
        <b>
          {estimated && shown !== null ? <span class="yue">约</span> : null}
          {shown === null ? '—' : shown}
        </b>
        <span>已摄入 KCAL</span>
      </div>
    </div>
  );
}
