import { observable } from './observable';
import type { Db } from '../db/port';
import { migrate } from '../db/migrate';
import {
  addEntries,
  addTemplateEntries,
  copyDay,
  copySameMeal,
  mealTypeForHour,
  installSeed,
  type SeedRow,
  createCustomFood as createFood,
  entriesOfDate,
  goalsForDate,
  listTemplates,
  normName,
  recentFoods,
  searchFoods,
  sinkTemplates,
  softDeleteEntry,
  restoreEntry,
  updateEntryGrams,
  type EntryRow,
  type FoodRow,
  type NewFood,
  type TemplateWithTotals,
} from '../db/repo';
import { aggregate, coveragePct, entryTotals, EMPTY_SNAPSHOT, type Coverage, type Totals } from '../domain/nutrition';
import { snapshotOfEntry } from '../db/repo';
import { localDate } from '../domain/dates';
import type { Category, MealType } from '../db/schema';
import type { GoalsView } from '../domain/rules';

export interface BasketItem {
  key: string;
  food: FoodRow;
  grams: number;
}

export interface AppState {
  status: 'boot' | 'ready' | 'unsupported' | 'error';
  error: string | null;
  today: string;
  query: string;
  results: FoodRow[];
  recent: FoodRow[];
  templates: TemplateWithTotals[];
  entries: EntryRow[];
  totals: Totals;
  coverage: Coverage;
  goals: GoalsView;
  basket: BasketItem[];
  lastDeleted: { id: string; name: string } | null;
  message: string | null;
}

const EMPTY_TOTALS: Totals = {
  kcal: 0,
  protein: 0,
  fat: 0,
  carb: 0,
  fiber: 0,
  sodium: 0,
  calcium: 0,
  iron: 0,
  added_sugar: 0,
};

export const state = observable<AppState>({
  status: 'boot',
  error: null,
  today: localDate(new Date()),
  query: '',
  results: [],
  recent: [],
  templates: [],
  entries: [],
  totals: EMPTY_TOTALS,
  coverage: { entries: 0, known: { kcal: 0, protein: 0, fat: 0, carb: 0, fiber: 0, sodium: 0, calcium: 0, iron: 0, added_sugar: 0 } },
  goals: { kcal: 2150, kcalLow: 1940, kcalHigh: 2370, protein_g: 81, fat_g: 60, carb_g: 323, sodium_mg: 2000 },
  basket: [],
  lastDeleted: null,
  message: null,
});

let db: Db | null = null;

export const getDb = (): Db => {
  if (!db) throw new Error('数据库未就绪');
  return db;
};

const BASKET_KEY = 'nutriledger:basket';

/** 输入校验（P0）：克数与名称上下限，防手滑与超长文本 */
export const LIMITS = {
  gramsMin: 1,
  gramsMax: 5000,
  nameMax: 40,
} as const;

export function validateGrams(value: unknown): number {
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(n)) throw new Error('克数要填数字');
  if (n < LIMITS.gramsMin || n > LIMITS.gramsMax) {
    throw new Error(`克数要在 ${LIMITS.gramsMin}–${LIMITS.gramsMax} g 之间`);
  }
  return n;
}

export function validateName(value: string): string {
  const name = value.trim();
  if (name.length === 0) throw new Error('名称不能为空');
  if (name.length > LIMITS.nameMax) throw new Error(`名称最多 ${LIMITS.nameMax} 个字`);
  return name;
}

export function validateNutrient(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) throw new Error('营养值要填数字或留空');
  if (n < 0) throw new Error('营养值不能为负');
  return n;
}

function loadBasket(): BasketItem[] {
  try {
    const raw = localStorage.getItem(BASKET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as BasketItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveBasket(items: BasketItem[]): void {
  try {
    localStorage.setItem(BASKET_KEY, JSON.stringify(items));
  } catch {
    // 存不了就当没草稿，不影响主流程
  }
}

export function basketTotals(items: readonly BasketItem[]): { kcal: number; hasUnknown: boolean } {
  let kcal = 0;
  let hasUnknown = false;
  for (const item of items) {
    const t = entryTotals(snapshotOfFood(item.food), item.grams);
    if (t.kcal === null) hasUnknown = true;
    else kcal += t.kcal;
  }
  return { kcal: Math.round(kcal), hasUnknown };
}

function snapshotOfFood(food: FoodRow) {
  return {
    kcal_100: food.kcal_100,
    protein_100: food.protein_100,
    fat_100: food.fat_100,
    carb_100: food.carb_100,
    fiber_100: food.fiber_100,
    sodium_100: food.sodium_100,
    calcium_100: food.calcium_100,
    iron_100: food.iron_100,
    added_sugar_100: food.added_sugar_100,
  };
}

export async function boot(open: () => Promise<{ db: Db; encryption: string }>): Promise<void> {
  try {
    const opened = await open();
    db = opened.db;
    await migrate(db);
    state.set({ ...state.get(), status: 'ready', basket: loadBasket() });
    await refresh();
  } catch (error) {
    state.set({ ...state.get(), status: 'error', error: String(error) });
  }
}

/** 浏览器没有原生 SQLite：明确置 unsupported，页面给提示，不假装能用 */
export function markUnsupported(reason: string): void {
  state.set({ ...state.get(), status: 'unsupported', error: reason });
}

export async function refresh(): Promise<void> {
  const current = state.get();
  if (!db) return;
  const date = current.today;
  const [entries, goals, templates, recent] = await Promise.all([
    entriesOfDate(db, date),
    goalsForDate(db, date),
    listTemplates(db),
    recentFoods(db),
  ]);
  const agg = aggregate(entries.map((e) => ({ snapshot: snapshotOfEntry(e), grams: e.grams })));
  state.set({
    ...current,
    entries,
    totals: entries.length === 0 ? EMPTY_TOTALS : agg.totals,
    coverage: agg.coverage,
    goals,
    templates,
    recent,
  });
}

export async function setDate(date: string): Promise<void> {
  state.set({ ...state.get(), today: date });
  await refresh();
  await sinkTemplatesToday();
}

export async function search(query: string): Promise<void> {
  state.set({ ...state.get(), query });
  if (!db) return;
  const results = await searchFoods(db, query);
  state.set({ ...state.get(), results });
}

export function addToBasket(food: FoodRow, grams = 100): void {
  const safeGrams = validateGrams(grams);
  const current = state.get();
  const existing = current.basket.find((b) => b.food.id === food.id);
  const basket = existing
    ? current.basket.map((b) =>
        b.food.id === food.id ? { ...b, grams: validateGrams(Math.min(b.grams + safeGrams, LIMITS.gramsMax)) } : b,
      )
    : [...current.basket, { key: crypto.randomUUID(), food, grams: safeGrams }];
  saveBasket(basket);
  state.set({ ...current, basket });
}

export function setBasketGrams(key: string, grams: number): void {
  const current = state.get();
  const safe = validateGrams(grams);
  const basket = current.basket.map((b) => (b.key === key ? { ...b, grams: safe } : b));
  saveBasket(basket);
  state.set({ ...current, basket });
}

export function removeFromBasket(key: string): void {
  const current = state.get();
  const basket = current.basket.filter((b) => b.key !== key);
  saveBasket(basket);
  state.set({ ...current, basket });
}

export function clearBasket(): void {
  saveBasket([]);
  state.set({ ...state.get(), basket: [] });
}

/** 首启灌种子（幂等，版本未变直接跳过）；没有种子文件也能跑 */
export async function installBundledSeed(): Promise<{ inserted: number; skipped: number }> {
  if (!db) return { inserted: 0, skipped: 0 };
  try {
    const res = await fetch('seed.json', { cache: 'no-store' });
    if (!res.ok) return { inserted: 0, skipped: 0 };
    const payload = (await res.json()) as { version: string; rows: SeedRow[] };
    if (!Array.isArray(payload.rows) || payload.rows.length === 0) return { inserted: 0, skipped: 0 };
    const result = await installSeed(db, payload.rows, payload.version);
    if (result.inserted > 0) await refresh();
    return result;
  } catch {
    return { inserted: 0, skipped: 0 };
  }
}

/** 复制「同餐次」：昨天同餐次优先，没有就降级最近一餐并注明 */
export async function copySameMealAction(mealType?: MealType): Promise<string> {
  const current = state.get();
  if (!db) return '数据库未就绪';
  const meal = mealType ?? mealTypeForHour(new Date().getHours());
  const result = await copySameMeal(db, current.today, meal);
  await refresh();
  if (result.count === 0) return '往前没有可复制的记录';
  const label = result.fallback ? `${result.fromDate} 的最近一餐` : `${result.fromDate} 的同一餐次`;
  return `已从${label}复制 ${result.count} 项（标估算）`;
}

/** 删除全部数据（双确认由界面负责）：清库后重建 schema */
export async function deleteAllData(): Promise<void> {
  if (!db) return;
  const { withTransaction } = await import('../db/port');
  const tables = [
    'meal_entries',
    'template_items',
    'meal_templates',
    'food_aliases',
    'food_portions',
    'recipe_ingredients',
    'rule_events',
    'daily_goal',
    'batches',
    'goals',
    'settings',
    'foods',
  ];
  await withTransaction(db, async () => {
    for (const table of tables) await db!.run(`DELETE FROM ${table}`);
  });
  clearBasket();
  await refresh();
  state.set({ ...state.get(), message: '已删除全部数据' });
}

/** 确认入账：单事务批写；id 幂等，重试不重复 */
export async function commitBasket(mealType: MealType): Promise<number> {
  const current = state.get();
  if (!db || current.basket.length === 0) return 0;
  const items = current.basket.map((item) => ({
    food: item.food,
    grams: validateGrams(item.grams),
    key: item.key,
  }));
  const n = await addEntries(db, items, current.today, mealType);
  clearBasket();
  await refresh();
  await sinkTemplatesToday();
  state.set({ ...state.get(), message: `已记入 ${n} 项` });
  return n;
}

export async function removeEntry(id: string): Promise<void> {
  const current = state.get();
  if (!db) return;
  const entry = current.entries.find((e) => e.id === id);
  await softDeleteEntry(db, id);
  await refresh();
  state.set({
    ...state.get(),
    lastDeleted: entry ? { id, name: entry.food_name_snapshot } : null,
  });
}

export async function undoDelete(): Promise<void> {
  const current = state.get();
  if (!db || !current.lastDeleted) return;
  await restoreEntry(db, current.lastDeleted.id);
  state.set({ ...state.get(), lastDeleted: null });
  await refresh();
}

export async function changeGrams(id: string, grams: number): Promise<void> {
  if (!db) return;
  await updateEntryGrams(db, id, grams);
  await refresh();
}

export async function createCustomFood(input: NewFood): Promise<FoodRow | null> {
  if (!db) return null;
  const id = await createFood(db, input);
  const rows = await searchFoods(db, input.name, 5);
  state.set({ ...state.get(), results: rows });
  return rows.find((r) => r.id === id) ?? null;
}

export async function recordTemplate(templateId: string): Promise<number> {
  if (!db) return 0;
  const n = await addTemplateEntries(db, templateId, state.get().today);
  await refresh();
  state.set({ ...state.get(), message: `从常吃记入 ${n} 项` });
  return n;
}

export async function copyFromYesterday(): Promise<number> {
  const current = state.get();
  if (!db) return 0;
  const yesterday = new Date(`${current.today}T00:00:00`);
  yesterday.setDate(yesterday.getDate() - 1);
  const from = localDate(yesterday);
  const n = await copyDay(db, from, current.today);
  await refresh();
  state.set({ ...state.get(), message: n > 0 ? `复制了昨天 ${n} 项（标估算）` : '昨天没有记录可复制' });
  return n;
}

async function sinkTemplatesToday(): Promise<void> {
  if (!db) return;
  await sinkTemplates(db, state.get().today);
}

export function entryCoveragePct(coverage: Coverage, nutrient: keyof Totals): number | null {
  return coveragePct(coverage, nutrient);
}

export type { Category, MealType, EntryRow, FoodRow };
export { EMPTY_SNAPSHOT, normName };
