import { Ring } from '../ui/Ring';
import { DEFAULT_TARGETS, UNKNOWN } from '../domain/targets';

function MacroBar(props: { label: string; value: number | null; goal: number; color: string }) {
  const { label, value, goal, color } = props;
  const pct = value === null ? 0 : Math.min(value / goal, 1);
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
        <div
          class="macro__fill"
          style={{ width: `${pct * 100}%`, background: color }}
        />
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

      <section class="card stack" style="display:grid;place-items:center;gap:var(--sp-4)">
        <Ring value={0} goal={t.kcal} />
        <div class="cap">目标区间 {t.kcalLow}–{t.kcalHigh} kcal</div>
      </section>

      <section class="card stack" style="--sp-5: var(--sp-4)">
        <MacroBar label="蛋白" value={null} goal={t.protein_g} color="var(--green)" />
        <MacroBar label="碳水" value={null} goal={t.carb_g} color="var(--carb)" />
        <MacroBar label="脂肪" value={null} goal={t.fat_g} color="var(--fat)" />
        <div class="cap">钠 {UNKNOWN} / {t.sodium_mg} mg</div>
      </section>

      <section>
        {['早餐', '午餐', '晚餐'].map((meal) => (
          <div class="meal card" key={meal}>
            <span class="sec">{meal}</span>
            <span class="cap">未记录</span>
          </div>
        ))}
        <p class="empty">还没有记录 · 点中间的 ＋ 记第一餐</p>
      </section>
    </div>
  );
}
