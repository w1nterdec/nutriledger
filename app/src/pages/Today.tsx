import { Ring } from '../ui/Ring';
import { DEFAULT_TARGETS, UNKNOWN } from '../domain/targets';

function MacroBar(props: { label: string; value: number | null; goal: number; color: string }) {
  const { label, value, goal, color } = props;
  const safeGoal = goal > 0 ? goal : 1;
  const pct = value === null ? 0 : Math.min(Math.max(value / safeGoal, 0), 1);
  return (
    <div class="macro">
      <div class="macro__head">
        <span class="meta">{label}</span>
        <span class="kcal">
          {value === null ? UNKNOWN : value}
          <span class="cap"> / {goal} g</span>
        </span>
      </div>
      <div class="macro__track">
        <div class="macro__fill" style={{ width: `${pct * 100}%`, background: color }} />
      </div>
    </div>
  );
}

export function Today() {
  const t = DEFAULT_TARGETS;
  const today = new Date();
  const dateLabel = `${today.getMonth() + 1} 月 ${today.getDate()} 日`;

  return (
    <div class="page stack">
      <header class="page-head">
        <div>
          <div class="eyebrow">{dateLabel}</div>
          <h1 class="title">今日</h1>
        </div>
      </header>

      <section class="stack" style="display:grid;place-items:center;gap:var(--sp-3)">
        <Ring value={null} low={t.kcalLow} high={t.kcalHigh} />
        <div class="cap">可接受区间 {t.kcalLow}–{t.kcalHigh} kcal · 满环按上限</div>
      </section>

      <section class="macros">
        <MacroBar label="蛋白质" value={null} goal={t.protein_g} color="var(--green)" />
        <MacroBar label="碳水" value={null} goal={t.carb_g} color="var(--carb)" />
        <MacroBar label="脂肪" value={null} goal={t.fat_g} color="var(--fat)" />
      </section>

      <section>
        {['早餐', '午餐', '晚餐', '加餐'].map((meal) => (
          <div class="meal" key={meal}>
            <span class="sec">{meal}</span>
            <span class="cap">未记录</span>
          </div>
        ))}
        <p class="empty">还没有记录 · 点中间的 ＋ 记第一餐</p>
      </section>
    </div>
  );
}
