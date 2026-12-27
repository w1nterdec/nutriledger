import { useState } from 'preact/hooks';
import { getDb, refresh, state } from '../state/app';
import { isOnboarded, markOnboarded, saveGoalsFromProfile } from '../db/repo';
import { computeGoals } from '../domain/goals';
import { navigate } from '../router';

type Sex = 'male' | 'female';
type AgeBand = '18-29' | '30-49';
type Activity = 'sedentary' | 'normal' | 'active';
type Direction = 'maintain' | 'lose' | 'gain';

const SEX: { key: Sex; label: string }[] = [
  { key: 'female', label: '女' },
  { key: 'male', label: '男' },
];
const AGE: { key: AgeBand; label: string }[] = [
  { key: '18-29', label: '18–29 岁' },
  { key: '30-49', label: '30–49 岁' },
];
const ACTIVITY: { key: Activity; label: string; hint: string }[] = [
  { key: 'sedentary', label: '久坐', hint: '几乎不动' },
  { key: 'normal', label: '一般', hint: '每周动 1–3 次' },
  { key: 'active', label: '常动', hint: '每周 4 次以上' },
];
const DIRECTION: { key: Direction; label: string }[] = [
  { key: 'maintain', label: '维持' },
  { key: 'lose', label: '减重' },
  { key: 'gain', label: '增重' },
];

export function Onboarding() {
  const [sex, setSex] = useState<Sex>('female');
  const [ageBand, setAgeBand] = useState<AgeBand>('18-29');
  const [activity, setActivity] = useState<Activity>('normal');
  const [direction, setDirection] = useState<Direction>('maintain');

  const preview = computeGoals({ sex, ageBand, activity, direction });
  const goal = preview.ok ? preview.goals : null;

  const submit = async (): Promise<void> => {
    const db = getDb();
    if (await isOnboarded(db)) {
      navigate('today');
      return;
    }
    await saveGoalsFromProfile(db, { sex, ageBand, activity, direction }, state.get().today);
    await refresh();
    state.update((cur) => ({ ...cur, message: '目标已按你的回答算好，可随时改' }));
    navigate('today');
  };

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">三问定目标</div>
          <h1 class="title">先算个目标</h1>
        </div>
      </div>
      <div class="rule" />
      <p class="note">只用来算每日热量与宏量，留在本机。不填也能用：默认 2150 kcal。</p>

      {[
        { title: '性别', items: SEX, value: sex, onPick: setSex },
        { title: '年龄段', items: AGE, value: ageBand, onPick: setAgeBand },
        { title: '活动量', items: ACTIVITY, value: activity, onPick: setActivity },
        { title: '方向', items: DIRECTION, value: direction, onPick: setDirection },
      ].map((group) => (
        <div key={group.title}>
          <div class="sec">
            <h2>{group.title}</h2>
          </div>
          <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
            {group.items.map((item) => (
              <button
                key={item.key}
                type="button"
                class="add-meal"
                style={group.value === item.key ? 'background:var(--green);color:var(--card)' : ''}
                onClick={() => (group.onPick as (v: string) => void)(item.key)}
              >
                {item.label}
                {'hint' in item && item.hint ? <span class="cap"> · {item.hint}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div class="card" style="margin-top:var(--sp-4)">
        {goal ? (
          <>
            <div class="kv">
              <span class="k">每日热量</span>
              <span class="v">
                <b>{goal.kcal}</b> kcal
                <span class="cap">
                  {' '}
                  （{goal.kcalLow}–{goal.kcalHigh}）
                </span>
              </span>
            </div>
            <div class="kv">
              <span class="k">蛋白 / 脂肪 / 碳水</span>
              <span class="v">
                {goal.protein_g} / {goal.fat_g} / {goal.carb_g} g
              </span>
            </div>
            <div class="kv">
              <span class="k">钠上限</span>
              <span class="v">{goal.sodium_mg} mg</span>
            </div>
          </>
        ) : (
          <p class="cap">这组回答算不出目标：{preview.ok ? '' : preview.reason}</p>
        )}
      </div>

      <div style="display:grid;gap:var(--sp-2);margin-top:var(--sp-4)">
        <button class="btn" type="button" disabled={!goal} onClick={() => void submit()}>
          用这个目标
        </button>
        <button
          class="btn ghost"
          type="button"
          onClick={async () => {
            await markOnboarded(getDb());
            navigate('today');
          }}
        >
          先用默认目标
        </button>
      </div>
    </div>
  );
}
