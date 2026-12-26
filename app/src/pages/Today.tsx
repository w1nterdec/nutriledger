import { Ring } from '../ui/Ring';
import { DEFAULT_TARGETS, UNKNOWN } from '../domain/targets';

const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const MEALS = ['早餐', '午餐', '晚餐', '加餐'] as const;

function dateLabel(d: Date): string {
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${WEEKDAY[d.getDay()] ?? ''}`;
}

function Macro(props: { label: string; value: number | null; goal: number; color: string }) {
  const { label, value, goal, color } = props;
  const safeGoal = goal > 0 ? goal : 1;
  const pct = value === null ? 0 : Math.min(Math.max(value / safeGoal, 0), 1);
  return (
    <div>
      <div class="lab">{label}</div>
      <div class="val">
        {value === null ? UNKNOWN : Math.round(value)}
        <span class="unit"> g</span>
        <span class="goal"> / 约 {goal}</span>
      </div>
      <div class="bar">
        <i style={{ width: `${pct * 100}%`, background: color }} />
      </div>
    </div>
  );
}

export function Today() {
  const t = DEFAULT_TARGETS;
  const today = new Date();

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">{dateLabel(today)}</div>
          <h1 class="title">今日</h1>
        </div>
        <div class="title-note">
          记多少
          <br />
          算多少
        </div>
      </div>
      <div class="rule" />

      <div class="ringwrap">
        <Ring value={null} low={t.kcalLow} high={t.kcalHigh} />
        <div class="kv">
          <div>
            <span>目标区间</span>
            <b>
              {t.kcalLow.toLocaleString('en-US')}–{t.kcalHigh.toLocaleString('en-US')}{' '}
              <span class="unit">kcal</span>
            </b>
          </div>
          <div>
            <span>已记</span>
            <b>还没记</b>
          </div>
          <div>
            <span>估算占比</span>
            <b>{UNKNOWN}</b>
          </div>
        </div>
      </div>

      <div class="macros3">
        <Macro label="蛋白质" value={null} goal={t.protein_g} color="var(--green)" />
        <Macro label="碳水" value={null} goal={t.carb_g} color="var(--carb)" />
        <Macro label="脂肪" value={null} goal={t.fat_g} color="var(--fat)" />
      </div>

      <p class="note">
        <b>还没有记录</b> · 从常吃一键记入，或搜索食物按克数记，两条路都不用联网。
      </p>

      <div class="sec">
        <h2>常吃</h2>
        <span>记满 7 天自动沉淀</span>
      </div>
      <p class="empty">还没有常吃 — 记满几天后这里会出现一键记入的组合。</p>

      <div class="sec">
        <h2>三餐</h2>
        <span>点餐次可编辑</span>
      </div>
      <div>
        {MEALS.map((meal) => (
          <div class="meal empty" key={meal}>
            <time>{UNKNOWN}</time>
            <div class="body">
              <div class="n">{meal}</div>
              <div class="d">未记</div>
            </div>
            <button class="add-meal" type="button" aria-label={`记${meal}`}>
              ＋ 记这一餐
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
