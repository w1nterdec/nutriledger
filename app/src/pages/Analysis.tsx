import { useEffect, useState } from 'preact/hooks';
import { getDb, state } from '../state/app';
import { entriesBetween, goalsForDate, snapshotOfEntry } from '../db/repo';
import { aggregate } from '../domain/nutrition';
import { analyze, type Analysis as AnalysisResult, type DayStats } from '../domain/rules';
import type { MealType } from '../db/schema';
import { addDays, localDate } from '../domain/dates';
import { UNKNOWN } from '../domain/targets';

export function Analysis() {
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [week, setWeek] = useState<{ date: string; kcal: number | null }[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const today = localDate(new Date());

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = getDb();
        const from = addDays(today, -6);
        const entries = await entriesBetween(db, from, today);
        const goals = await goalsForDate(db, today);

        const stats: DayStats[] = [];
        const bars: { date: string; kcal: number | null }[] = [];
        for (let i = 0; i < 7; i += 1) {
          const date = addDays(from, i);
          const dayEntries = entries.filter((e) => e.local_date === date);
          const agg = aggregate(dayEntries.map((e) => ({ snapshot: snapshotOfEntry(e), grams: e.grams })));
          stats.push({
            date,
            totals: agg.totals,
            coverage: agg.coverage,
            meals: [...new Set(dayEntries.map((e) => e.meal_type))] as MealType[],
          });
          // 没有记录的日子显示「—」，不显示 0（不做热量审判）
          bars.push({ date, kcal: dayEntries.length === 0 ? null : agg.totals.kcal });
        }

        const estimated = entries.filter((e) => e.origin === 'estimated').length;
        const analysis = analyze(stats, goals, estimated, entries.length);
        if (!cancelled) {
          setResult(analysis);
          setWeek(bars);
          setFailed(null);
        }
      } catch (error) {
        if (!cancelled) setFailed(String(error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [today, state.get().message]);

  const max = Math.max(...week.map((w) => w.kcal ?? 0), 1);

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">搭配与达标</div>
          <h1 class="title">分析</h1>
        </div>
        <div class="title-note">
          {result ? `有效 ${result.validDays} 天` : '有效天数'}
          <br />
          {result ? `覆盖 ${result.coveragePct}%` : '覆盖率'}
          <br />
          {result && result.estimatedShare !== null ? `估算 ${result.estimatedShare}%` : '估算占比'}
        </div>
      </div>
      <div class="rule" />

      {failed ? (
        <p class="note">读不到数据：{failed}</p>
      ) : result === null ? (
        <p class="empty">加载中…</p>
      ) : (
        <>
          <div class="sec">
            <h2>热量</h2>
            <span>条形为每天摄入</span>
          </div>
          <div style="display:flex;align-items:flex-end;gap:var(--sp-2);height:120px;margin-top:var(--sp-4)">
            {week.map((d) => {
              const h = d.kcal === null ? 0 : Math.max(4, Math.round((d.kcal / max) * 68));
              return (
                <div key={d.date} style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;gap:4px">
                  <span class="cap" style="text-align:center">
                    {d.kcal === null ? UNKNOWN : Math.round(d.kcal)}
                  </span>
                  <div
                    style={`height:${h}px;border-radius:var(--r-2);background:${d.kcal === null ? 'var(--track)' : 'var(--green)'}`}
                  />
                  <span class="cap" style="text-align:center">{d.date.slice(5).replace('-', '/')}</span>
                </div>
              );
            })}
          </div>

          <div class="sec">
            <h2>结论</h2>
            <span>{result.dataInsufficient ? '数据不足，先不下结论' : `${result.findings.length} 条提醒`}</span>
          </div>

          <div>
            {result.findings.map((f) => (
              <div class="combo" key={f.code}>
                <div class="body">
                  <div class="n">
                    {f.kind === 'warn' ? '需注意' : '说明'}
                    {f.code === 'coverage' ? <span class="tag est">数据不足</span> : null}
                  </div>
                  <div class="d">{f.text}</div>
                </div>
              </div>
            ))}
          </div>

          {result.positive ? (
            <p class="note">
              <b>{result.positive.text}</b>
            </p>
          ) : null}
          {result.suggestion ? <p class="note">建议：{result.suggestion.text}</p> : null}
          {result.estimatedShare !== null ? (
            <p class="cap" style="margin-top:var(--sp-3)">
              估算占比约 {result.estimatedShare}%（含复制/导入的条目）· 未知营养素不按 0 计入达标率
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
