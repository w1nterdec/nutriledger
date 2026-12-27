import { useObservable } from '../state/observable';
import {
  state,
  removeEntry,
  undoDelete,
  recordTemplate,
  copySameMealAction,
  changeGrams,
} from '../state/app';
import { Ring } from '../ui/Ring';
import { UNKNOWN } from '../domain/targets';
import { parseRoute } from '../router';
import { useState } from 'preact/hooks';
import type { EntryRow } from '../db/repo';
import type { MealType } from '../db/schema';
import { roundKcal } from '../domain/round';

const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const MEAL_LABEL: Record<string, string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };
function mealLabelNow(): string {
  const hour = new Date().getHours();
  if (hour >= 4 && hour < 10) return MEAL_LABEL.breakfast ?? '早餐';
  if (hour >= 10 && hour < 15) return MEAL_LABEL.lunch ?? '午餐';
  if (hour >= 15 && hour < 21) return MEAL_LABEL.dinner ?? '晚餐';
  return MEAL_LABEL.snack ?? '加餐';
}
const MEALS: { key: MealType; label: string }[] = [
  { key: 'breakfast', label: '早餐' },
  { key: 'lunch', label: '午餐' },
  { key: 'dinner', label: '晚餐' },
  { key: 'snack', label: '加餐' },
];

function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00`);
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

function EntryLine({ entry }: { entry: EntryRow }) {
  const [editing, setEditing] = useState(false);
  const [grams, setGrams] = useState(String(entry.grams));
  const kcal = entry.snap_kcal_100 === null ? null : roundKcal((entry.snap_kcal_100 * entry.grams) / 100);

  return (
    <div class="entry" style="align-items:flex-start">
      <span class="list" style="flex:1">
        {entry.food_name_snapshot}
        {entry.origin === 'estimated' ? <span class="tag est">估算</span> : null}
        <span class="cap" style="display:block;margin-top:var(--sp-1)">
          {editing ? (
            <>
              <input
                class="search-input"
                style="display:inline-flex;width:96px;min-height:36px;margin:0"
                inputMode="decimal"
                value={grams}
                aria-label="克数"
                onInput={(e) => setGrams((e.currentTarget as HTMLInputElement).value)}
              />
              <button
                class="add-meal"
                type="button"
                style="margin-left:var(--sp-2)"
                onClick={() => {
                  const g = Number.parseFloat(grams);
                  if (Number.isFinite(g) && g > 0) void changeGrams(entry.id, g);
                  setEditing(false);
                }}
              >
                保存
              </button>
            </>
          ) : (
            <>
              {Math.round(entry.grams)} g
              <button type="button" class="cap" style="margin-left:var(--sp-2)" onClick={() => setEditing(true)}>
                改克数
              </button>
              <button
                type="button"
                class="cap"
                style="margin-left:var(--sp-2);color:var(--clay)"
                onClick={() => void removeEntry(entry.id)}
              >
                删除
              </button>
            </>
          )}
        </span>
      </span>
      <span class="k">
        {kcal === null ? UNKNOWN : kcal}
        <span class="unit"> kcal</span>
      </span>
    </div>
  );
}

export function Today() {
  const s = useObservable(state);
  const params = parseRoute(window.location.hash).key === 'diary' ? parseRoute(window.location.hash).params : [];

  if (s.status === 'unsupported' || s.status === 'error') {
    return (
      <div class="page">
        <div class="title-row">
          <div>
            <div class="eyebrow">预览模式</div>
            <h1 class="title">今日</h1>
          </div>
        </div>
        <div class="rule" />
        <p class="note">
          {s.status === 'unsupported'
            ? '浏览器里没有本地数据库，这里只展示版式。记餐要在手机上用——数据只存在手机里。'
            : `数据库打开失败：${s.error ?? ''}`}
        </p>
      </div>
    );
  }

  const hasEntries = s.entries.length > 0;
  const estimated = s.entries.filter((e) => e.origin === 'estimated').length;
  const estShare = s.entries.length === 0 ? null : Math.round((estimated / s.entries.length) * 100);
  const mealCount = new Set(s.entries.map((e) => e.meal_type)).size;
  const kcal = s.totals.kcal;
  const dateParam = params[0];

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">{dayLabel(s.today)}</div>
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
        <Ring value={hasEntries && kcal !== null ? kcal : null} low={s.goals.kcalLow ?? 1940} high={s.goals.kcalHigh ?? 2370} />
        <div class="kv">
          <div>
            <span>目标区间</span>
            <b>
              {(s.goals.kcalLow ?? 1940).toLocaleString('en-US')}–{(s.goals.kcalHigh ?? 2370).toLocaleString('en-US')}{' '}
              <span class="unit">kcal</span>
            </b>
          </div>
          <div>
            <span>已记</span>
            <b>{hasEntries ? `${mealCount} 餐 · ${s.entries.length} 项` : '还没记'}</b>
          </div>
          <div>
            <span>估算占比</span>
            <b>{estShare === null ? UNKNOWN : `${estShare}%`}</b>
          </div>
        </div>
      </div>

      <div class="macros3">
        <Macro label="蛋白质" value={s.totals.protein} goal={s.goals.protein_g} color="var(--green)" />
        <Macro label="碳水" value={s.totals.carb} goal={s.goals.carb_g} color="var(--carb)" />
        <Macro label="脂肪" value={s.totals.fat} goal={s.goals.fat_g} color="var(--fat)" />
      </div>

      <p class="note">
        {hasEntries ? (
          <>
            <b>{kcal !== null && s.goals.kcalHigh && kcal > s.goals.kcalHigh ? '今天超出上限了' : '今天记上了'}</b> ·{' '}
            {s.coverage.known.kcal === s.coverage.entries
              ? '热量都是已知值，趋势可直接用。'
              : '有未知热量的条目按「—」处理，没有当 0 算。'}
          </>
        ) : (
          <>
            <b>还没有记录</b> · 从常吃一键记入，或搜索食物按克数记，两条路都不用联网。
          </>
        )}
      </p>

      <div class="sec">
        <h2>常吃</h2>
        <span>{s.templates.length > 0 ? '一键记入当日' : '记满 7 天自动沉淀'}</span>
      </div>
      {s.templates.length === 0 ? (
        <p class="empty">还没有常吃 — 同一组合记满 7 天里 2 次会自动出现在这里。</p>
      ) : (
        <div>
          {s.templates.map((t) => (
            <div class="combo" key={t.id}>
              <div class="body">
                <div class="n">
                  {t.name}
                  {t.items.some((i) => i.kcal === null) ? <span class="tag est">含估算</span> : null}
                </div>
                <div class="d">
                  {t.items.map((i) => `${i.name} ${Math.round(i.grams)} g`).join(' · ')}
                </div>
              </div>
              <button class="record-btn" type="button" onClick={() => void recordTemplate(t.id)}>
                记入
              </button>
            </div>
          ))}
        </div>
      )}
      <div style="margin-top:var(--sp-3)">
        <button
          class="add-meal"
          type="button"
          onClick={() =>
            void copySameMealAction().then((text) => {
              import('../state/app').then((m) => m.state.update((cur) => ({ ...cur, message: text })));
            })
          }
        >
          复制同餐（{mealLabelNow()}）
        </button>
      </div>

      <div class="sec">
        <h2>三餐</h2>
        <span>点条目可改克数或删除</span>
      </div>
      <div>
        {MEALS.map((meal) => {
          const list = s.entries.filter((e) => e.meal_type === meal.key);
          if (list.length === 0) {
            return (
              <div class="meal empty" key={meal.key}>
                <time>{UNKNOWN}</time>
                <div class="body">
                  <div class="n">{meal.label}</div>
                  <div class="d">未记</div>
                </div>
                <button class="add-meal" type="button" onClick={() => (window.location.hash = '#/log')}>
                  ＋ 记这一餐
                </button>
              </div>
            );
          }
          const sum = list.reduce((acc, e) => acc + (e.snap_kcal_100 === null ? 0 : (e.snap_kcal_100 * e.grams) / 100), 0);
          return (
            <div key={meal.key} style="padding:var(--sp-2) 0">
              <div class="sec" style="margin:0 0 var(--sp-1)">
                <h2>{meal.label}</h2>
                <span>{roundKcal(sum)} kcal</span>
              </div>
              {list.map((entry) => (
                <EntryLine entry={entry} key={entry.id} />
              ))}
            </div>
          );
        })}
      </div>

      {s.lastDeleted ? (
        <div class="card" style="margin-top:var(--sp-4);display:flex;align-items:center;gap:var(--sp-3)">
          <span class="meta" style="flex:1">已删除「{s.lastDeleted.name}」</span>
          <button class="btn" type="button" style="width:auto;padding:0 var(--sp-4)" onClick={() => void undoDelete()}>
            撤销
          </button>
        </div>
      ) : null}

      <p class="cap" aria-live="polite" style="margin-top:var(--sp-3);min-height:1.2em">
        {s.message ?? ''}
      </p>
      {dateParam ? <p class="cap">当前查看 {dateParam}</p> : null}
    </div>
  );
}
