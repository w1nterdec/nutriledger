import { useState } from 'preact/hooks';
import { useObservable } from '../state/observable';
import {
  state,
  addToBasket,
  setBasketGrams,
  removeFromBasket,
  clearBasket,
  commitBasket,
  createCustomFood,
  basketTotals,
  search,
} from '../state/app';
import { CATEGORIES, type Category, type MealType } from '../db/schema';
import { navigate } from '../router';
import { mealTypeForHour } from '../db/repo';

const CATEGORY_LABEL: Record<Category, string> = {
  grain_potato: '谷薯',
  vegetable: '蔬菜',
  fruit: '水果',
  meat_poultry: '畜禽肉',
  aquatic: '水产',
  egg: '蛋',
  dairy: '奶',
  soy_nut: '大豆坚果',
  fat_oil: '油脂',
  drink_dessert: '饮料甜品',
  composite_dish: '复合菜',
  other: '其他',
};

const MEALS: { key: MealType; label: string }[] = [
  { key: 'breakfast', label: '早餐' },
  { key: 'lunch', label: '午餐' },
  { key: 'dinner', label: '晚餐' },
  { key: 'snack', label: '加餐' },
];

function numOrNull(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

function CustomFoodForm() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>('other');
  const [kcal, setKcal] = useState('');
  const [protein, setProtein] = useState('');
  const [fat, setFat] = useState('');
  const [carb, setCarb] = useState('');
  const [fiber, setFiber] = useState('');
  const [sodium, setSodium] = useState('');

  if (!open) {
    return (
      <button class="add-meal" type="button" onClick={() => setOpen(true)}>
        ＋ 自建食物（每 100 g）
      </button>
    );
  }

  return (
    <div class="card" style="margin-top:var(--sp-3)">
      <div class="sec" style="margin-top:0">
        <h2>自建食物</h2>
        <span>每 100 g，未知留空不填 0</span>
      </div>
      <div style="display:grid;gap:var(--sp-2)">
        <input
          class="search-input"
          style="margin:0"
          placeholder="名称（如 食堂番茄炒蛋）"
          value={name}
          onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)}
        />
        <div style="display:flex;flex-wrap:wrap;gap:var(--sp-1)">
          {CATEGORIES.map((c) => (
            <button
              class={`add-meal${c === category ? '' : ' ghost'}`}
              type="button"
              key={c}
              style={c === category ? 'background:var(--green);color:var(--card)' : ''}
              onClick={() => setCategory(c)}
            >
              {CATEGORY_LABEL[c]}
            </button>
          ))}
        </div>
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:var(--sp-2)">
          {(
            [
              ['热量 kcal', kcal, setKcal],
              ['蛋白质 g', protein, setProtein],
              ['脂肪 g', fat, setFat],
              ['碳水 g', carb, setCarb],
              ['膳食纤维 g', fiber, setFiber],
              ['钠 mg', sodium, setSodium],
            ] as const
          ).map(([label, value, setter]) => (
            <label class="cap" key={label}>
              {label}
              <input
                class="search-input"
                style="margin:var(--sp-1) 0 0"
                inputMode="decimal"
                value={value}
                onInput={(e) => setter((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          ))}
        </div>
        <div style="display:flex;gap:var(--sp-2)">
          <button
            class="btn"
            type="button"
            onClick={async () => {
              const food = await createCustomFood({
                name,
                category,
                kcal_100: numOrNull(kcal),
                protein_100: numOrNull(protein),
                fat_100: numOrNull(fat),
                carb_100: numOrNull(carb),
                fiber_100: numOrNull(fiber),
                sodium_100: numOrNull(sodium),
              });
              if (food) addToBasket(food, 100);
              setOpen(false);
              setName('');
            }}
          >
            保存并入篮子
          </button>
          <button class="btn ghost" type="button" onClick={() => setOpen(false)}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

export function LogMeal() {
  const s = useObservable(state);
  const [mealType, setMealType] = useState<MealType>(() => mealTypeForHour(new Date().getHours()));
  const basket = basketTotals(s.basket);

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">三路入口</div>
          <h1 class="title">记一餐</h1>
        </div>
        <div class="title-note">
          记进 {MEALS.find((m) => m.key === mealType)?.label}
          <br />
          确认才算入账
        </div>
      </div>
      <div class="rule" />

      <button class="entry" type="button" onClick={() => navigate('photo')} style="padding-left:0;padding-right:0">
        <span class="list">拍照识别</span>
        <span class="cap">可选 · 结果要确认 →</span>
      </button>

      <div class="search-input">
        <input
          type="search"
          placeholder="搜食物名 / 别名（汉字、拼音都行）"
          aria-label="搜食物"
          value={s.query}
          onInput={(e) => void search((e.currentTarget as HTMLInputElement).value)}
        />
      </div>

      <div class="sec">
        <h2>{s.query ? '搜索结果' : '最近吃过'}</h2>
        <span>{s.query ? `${s.results.length} 条` : '按频次'}</span>
      </div>
      <div>
        {(s.query ? s.results : s.recent).map((food) => (
          <div class="combo" key={food.id}>
            <div class="body">
              <div class="n">
                {food.name}
                <span class="tag">
                  {CATEGORY_LABEL[food.category]}
                </span>
              </div>
              <div class="d">
                {food.kcal_100 === null ? '每 100 g 热量未知' : `每 100 g ${Math.round(food.kcal_100)} kcal`}
                {food.source === 'custom' ? ' · 自建' : ''}
              </div>
            </div>
            <button class="record-btn" type="button" onClick={() => addToBasket(food, 100)}>
              加入
            </button>
          </div>
        ))}
        {s.query && s.results.length === 0 ? (
          <p class="empty">
            没有找到「{s.query}」。下面可以自建这个食物，用成分表或包装上的每 100 g 数值。
          </p>
        ) : null}
        {!s.query && s.recent.length === 0 ? <p class="empty">还没有记过食物，先搜一个或自建。</p> : null}
      </div>

      <div style="margin-top:var(--sp-4)">
        <CustomFoodForm />
      </div>

      <div class="sec">
        <h2>篮子</h2>
        <span>{s.basket.length === 0 ? '空' : `约 ${basket.kcal} kcal${basket.hasUnknown ? '（含未知）' : ''}`}</span>
      </div>
      {s.basket.length === 0 ? (
        <p class="empty">篮子还是空的 — 上面的「加入」把食物放进来，确认后才入账。</p>
      ) : (
        <div>
          {s.basket.map((item) => (
            <div class="combo" key={item.key}>
              <div class="body">
                <div class="n">{item.food.name}</div>
                <div class="d">
                  <input
                    class="search-input"
                    style="display:inline-flex;width:88px;min-height:36px;margin:0"
                    inputMode="decimal"
                    value={String(item.grams)}
                    aria-label={`${item.food.name} 克数`}
                    onInput={(e) => {
                      const g = Number.parseFloat((e.currentTarget as HTMLInputElement).value);
                      if (Number.isFinite(g) && g > 0) setBasketGrams(item.key, g);
                    }}
                  />
                  <span style="margin-left:var(--sp-2)">g</span>
                </div>
              </div>
              <button class="cap" type="button" onClick={() => removeFromBasket(item.key)}>
                移除
              </button>
            </div>
          ))}

          <div class="sec">
            <h2>记进</h2>
            <span>{MEALS.find((m) => m.key === mealType)?.label}</span>
          </div>
          <div style="display:flex;gap:var(--sp-1);flex-wrap:wrap">
            {MEALS.map((m) => (
              <button
                class="add-meal"
                type="button"
                key={m.key}
                style={m.key === mealType ? 'background:var(--green);color:var(--card)' : ''}
                onClick={() => setMealType(m.key)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div style="display:flex;gap:var(--sp-2);margin-top:var(--sp-3)">
            <button
              class="btn"
              type="button"
              onClick={async () => {
                await commitBasket(mealType);
                window.location.hash = '#/today';
              }}
            >
              确认入账 {s.basket.length} 项
            </button>
            <button class="btn ghost" type="button" onClick={() => clearBasket()}>
              清空
            </button>
          </div>
        </div>
      )}

      <p class="note">
        红线：数字只来自你填或种子库的每 100 g 值；未知显示「—」，不当 0。拍照识别可选用，结果要你确认才入账。
      </p>
    </div>
  );
}
