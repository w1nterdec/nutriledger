import { useEffect, useState } from 'preact/hooks';
import { getDb, setDate, state } from '../state/app';
import { entriesBetween, type EntryRow } from '../db/repo';
import { aggregate } from '../domain/nutrition';
import { snapshotOfEntry } from '../db/repo';
import { addDays, localDate } from '../domain/dates';
import { roundKcal } from '../domain/round';
import { navigate } from '../router';

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'] as const;

interface DayRow {
  date: string;
  kcal: number | null;
  count: number;
}

function sumKcal(entries: readonly EntryRow[]): number | null {
  if (entries.length === 0) return null;
  const agg = aggregate(entries.map((e) => ({ snapshot: snapshotOfEntry(e), grams: e.grams })));
  return agg.totals.kcal === null ? null : roundKcal(agg.totals.kcal);
}

export function Diary() {
  const [rows, setRows] = useState<DayRow[]>([]);
  const [offset, setOffset] = useState(0);
  const today = localDate(new Date());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = getDb();
        const end = addDays(today, -offset * 7);
        const start = addDays(end, -6);
        const entries = await entriesBetween(db, start, end);
        const list: DayRow[] = [];
        for (let i = 0; i < 7; i += 1) {
          const date = addDays(start, i);
          const dayEntries = entries.filter((e) => e.local_date === date);
          list.push({ date, kcal: sumKcal(dayEntries), count: dayEntries.length });
        }
        if (!cancelled) setRows(list.reverse());
      } catch {
        if (!cancelled) setRows([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [offset, today, state.get().message]);

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">回看与补记</div>
          <h1 class="title">日记</h1>
        </div>
        <button class="cap" type="button" onClick={() => setOffset((v) => v + 1)}>
          上一周 ›
        </button>
      </div>
      <div class="rule" />

      <div class="sec">
        <h2>这一周</h2>
        <span>点一天回看并补记</span>
      </div>

      {rows.every((r) => r.count === 0) ? <p class="empty">这周还没有记录。</p> : null}

      <div>
        {rows.map((row) => {
          const d = new Date(`${row.date}T12:00:00`);
          const isToday = row.date === today;
          return (
            <button
              class="meal"
              type="button"
              key={row.date}
              onClick={async () => {
                await setDate(row.date);
                navigate('today');
              }}
            >
              <time>{`${d.getMonth() + 1}/${d.getDate()}`}</time>
              <div class="body">
                <div class="n">
                  周{WEEKDAY[d.getDay()] ?? ''}
                  {isToday ? <span class="tag">今天</span> : null}
                </div>
                <div class="d">{row.count === 0 ? '未记' : `${row.count} 项`}</div>
              </div>
              <span class="k">{row.kcal === null ? '—' : row.kcal}</span>
            </button>
          );
        })}
      </div>

      <p class="note">补记昨天或前几天的餐：点日期回到那天，用记一餐页记进去，汇总按那天算。</p>
    </div>
  );
}
