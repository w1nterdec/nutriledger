import { NUTRIENTS, type Category, type MealType, type Origin, type Source } from './schema';
import type { Snapshot } from '../domain/nutrition';
import type { GoalsView } from '../domain/rules';
import { DEFAULT_TARGETS } from '../domain/targets';
import { withTransaction, type Db } from './port';

/** 仓储层：唯一碰 SQL 的地方；页面只调这些函数（换插件不动页面） */

export interface FoodRow {
  id: string;
  name: string;
  name_norm: string;
  category: Category;
  source: Source;
  state: string;
  basis: string;
  edible_pct: number | null;
  kcal_100: number | null;
  protein_100: number | null;
  fat_100: number | null;
  carb_100: number | null;
  fiber_100: number | null;
  sodium_100: number | null;
  calcium_100: number | null;
  iron_100: number | null;
  added_sugar_100: number | null;
  pinned: number;
}

export interface EntryRow {
  id: string;
  local_date: string;
  meal_type: MealType;
  eaten_at: string;
  food_id: string | null;
  food_name_snapshot: string;
  category_snapshot: Category | null;
  source_snapshot: Source;
  grams: number;
  snap_kcal_100: number | null;
  snap_protein_100: number | null;
  snap_fat_100: number | null;
  snap_carb_100: number | null;
  snap_fiber_100: number | null;
  snap_sodium_100: number | null;
  snap_calcium_100: number | null;
  snap_iron_100: number | null;
  snap_added_sugar_100: number | null;
  origin: Origin;
  confidence: string | null;
  deleted_at: string | null;
}

export interface NewFood {
  name: string;
  category: Category;
  kcal_100: number | null;
  protein_100: number | null;
  fat_100: number | null;
  carb_100: number | null;
  fiber_100: number | null;
  sodium_100: number | null;
}

const now = (): string => new Date().toISOString().replace(/\.\d{3}Z$/, '');

export function snapshotOf(food: FoodRow): Snapshot {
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

export function snapshotOfEntry(entry: EntryRow): Snapshot {
  return {
    kcal_100: entry.snap_kcal_100,
    protein_100: entry.snap_protein_100,
    fat_100: entry.snap_fat_100,
    carb_100: entry.snap_carb_100,
    fiber_100: entry.snap_fiber_100,
    sodium_100: entry.snap_sodium_100,
    calcium_100: entry.snap_calcium_100,
    iron_100: entry.snap_iron_100,
    added_sugar_100: entry.snap_added_sugar_100,
  };
}

/** 名称规范化（与种子流水线同口径） */
export function normName(name: string): string {
  return name
    .normalize('NFKC')
    .replace(/[\s\u3000]/g, '')
    .replace(/[·•\-—_,，。.、()（）[\]【】'"'"]/g, '')
    .toLowerCase();
}

export async function createCustomFood(db: Db, input: NewFood): Promise<string> {
  if (!input.name.trim()) throw new Error('名称不能为空');
  const id = `custom:${crypto.randomUUID()}`;
  const ts = now();
  await db.run(
    `INSERT INTO foods (id, name, name_norm, category, source, state, basis, user_modified,
       kcal_100, protein_100, fat_100, carb_100, fiber_100, sodium_100, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'custom', 'as_eaten', 'per100g_as_sold', 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.name.trim(),
      normName(input.name),
      input.category,
      input.kcal_100,
      input.protein_100,
      input.fat_100,
      input.carb_100,
      input.fiber_100,
      input.sodium_100,
      ts,
      ts,
    ],
  );
  return id;
}

export async function getFood(db: Db, id: string): Promise<FoodRow | null> {
  const rows = await db.all<FoodRow>('SELECT * FROM foods WHERE id = ?', [id]);
  return rows[0] ?? null;
}

/** 搜索：名称/别名都走 norm（汉字、拼音、首字母都在 name_norm / alias_norm 里）；常吃置顶 */
export async function searchFoods(db: Db, query: string, limit = 20): Promise<FoodRow[]> {
  const q = normName(query);
  if (!q) {
    return db.all<FoodRow>(
      'SELECT * FROM foods WHERE archived = 0 ORDER BY pinned DESC, updated_at DESC LIMIT ?',
      [limit],
    );
  }
  const like = `%${q}%`;
  return db.all<FoodRow>(
    `SELECT DISTINCT f.* FROM foods f
       LEFT JOIN food_aliases a ON a.food_id = f.id
      WHERE f.archived = 0 AND (f.name_norm LIKE ? OR a.alias_norm LIKE ?)
      ORDER BY f.pinned DESC,
               CASE WHEN f.name_norm LIKE ? THEN 0 ELSE 1 END,
               f.updated_at DESC
      LIMIT ?`,
    [like, like, `${q}%`, limit],
  );
}

export async function recentFoods(db: Db, days = 14, limit = 20): Promise<FoodRow[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  return db.all<FoodRow>(
    `SELECT f.*, COUNT(e.id) AS uses FROM foods f
       JOIN meal_entries e ON e.food_id = f.id
      WHERE e.local_date >= ? AND e.deleted_at IS NULL AND f.archived = 0
      GROUP BY f.id ORDER BY uses DESC, MAX(e.created_at) DESC LIMIT ?`,
    [since, limit],
  );
}

/** 入账：把食物当前值冻结成快照写进条目 */
export async function addEntry(
  db: Db,
  input: {
    food: FoodRow;
    grams: number;
    localDate: string;
    mealType: MealType;
    eatenAt?: string;
    origin?: Origin;
    /** 幂等键：重试同一批不会重复入账 */
    id?: string;
  },
): Promise<string> {
  if (!Number.isFinite(input.grams) || input.grams <= 0) throw new Error('克数必须为正');
  const id = input.id ?? crypto.randomUUID();
  const ts = now();
  const f = input.food;
  await db.run(
    `INSERT OR IGNORE INTO meal_entries
       (id, local_date, meal_type, eaten_at, food_id, food_name_snapshot, category_snapshot, source_snapshot,
        grams, snap_kcal_100, snap_protein_100, snap_fat_100, snap_carb_100, snap_fiber_100,
        snap_sodium_100, snap_calcium_100, snap_iron_100, snap_added_sugar_100,
        origin, confidence, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.localDate,
      input.mealType,
      input.eatenAt ?? `${input.localDate}T12:00:00`,
      f.id,
      f.name,
      f.category,
      f.source,
      input.grams,
      f.kcal_100,
      f.protein_100,
      f.fat_100,
      f.carb_100,
      f.fiber_100,
      f.sodium_100,
      f.calcium_100,
      f.iron_100,
      f.added_sugar_100,
      input.origin ?? (f.source === 'custom' ? 'exact' : 'estimated'),
      null,
      ts,
      ts,
    ],
  );
  return id;
}

export interface BatchEntry {
  food: FoodRow;
  grams: number;
  key: string;
}

/** 一批入账：单事务 + 幂等 id，失败整体回滚、重试不重复 */
export async function addEntries(
  db: Db,
  items: readonly BatchEntry[],
  localDate: string,
  mealType: MealType,
): Promise<number> {
  let n = 0;
  await withTransaction(db, async () => {
    for (const item of items) {
      await addEntry(db, {
        food: item.food,
        grams: item.grams,
        localDate,
        mealType,
        id: `basket:${item.key}`,
      });
      n += 1;
    }
  });
  return n;
}

export async function entriesOfDate(db: Db, localDate: string): Promise<EntryRow[]> {
  return db.all<EntryRow>(
    'SELECT * FROM meal_entries WHERE local_date = ? AND deleted_at IS NULL ORDER BY eaten_at, created_at',
    [localDate],
  );
}

export async function entriesBetween(db: Db, from: string, to: string): Promise<EntryRow[]> {
  return db.all<EntryRow>(
    'SELECT * FROM meal_entries WHERE local_date BETWEEN ? AND ? AND deleted_at IS NULL ORDER BY local_date, eaten_at',
    [from, to],
  );
}

export async function updateEntryGrams(db: Db, id: string, grams: number): Promise<void> {
  if (!Number.isFinite(grams) || grams <= 0) throw new Error('克数必须为正');
  await db.run('UPDATE meal_entries SET grams = ?, updated_at = ? WHERE id = ?', [grams, now(), id]);
}

export async function softDeleteEntry(db: Db, id: string): Promise<void> {
  await db.run('UPDATE meal_entries SET deleted_at = ?, updated_at = ? WHERE id = ?', [now(), now(), id]);
}

export async function restoreEntry(db: Db, id: string): Promise<void> {
  await db.run('UPDATE meal_entries SET deleted_at = NULL, updated_at = ? WHERE id = ?', [now(), id]);
}

/** 复制一天的全部条目到另一天：沿用原快照（不 JOIN 现查） */
export async function copyDay(db: Db, fromDate: string, toDate: string): Promise<number> {
  const list = await entriesOfDate(db, fromDate);
  const ts = now();
  await withTransaction(db, async () => {
    for (const e of list) {
      await db.run(
        `INSERT OR IGNORE INTO meal_entries
           (id, local_date, meal_type, eaten_at, food_id, food_name_snapshot, category_snapshot, source_snapshot,
            grams, snap_kcal_100, snap_protein_100, snap_fat_100, snap_carb_100, snap_fiber_100,
            snap_sodium_100, snap_calcium_100, snap_iron_100, snap_added_sugar_100,
            origin, confidence, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `copy:${toDate}:${e.id}`,
          toDate,
          e.meal_type,
          `${toDate}T${(e.eaten_at.split('T')[1] ?? '12:00:00')}`,
          e.food_id,
          e.food_name_snapshot,
          e.category_snapshot,
          e.source_snapshot,
          e.grams,
          e.snap_kcal_100,
          e.snap_protein_100,
          e.snap_fat_100,
          e.snap_carb_100,
          e.snap_fiber_100,
          e.snap_sodium_100,
          e.snap_calcium_100,
          e.snap_iron_100,
          e.snap_added_sugar_100,
          'estimated',
          'high',
          ts,
          ts,
        ],
      );
    }
  });
  return list.length;
}

export interface TemplateWithTotals {
  id: string;
  name: string;
  use_count: number;
  items: { name: string; grams: number; food_id: string | null; kcal: number | null }[];
}

/** 常吃组合：从近 7 天出现 ≥2 次的「同名食物+同餐次」沉淀（MVP 简化口径） */
export async function sinkTemplates(db: Db, today: string): Promise<void> {
  const since = new Date(new Date(`${today}T00:00:00`).getTime() - 7 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const rows = await db.all<{ food_id: string | null; name: string; meal_type: MealType; n: number }>(
    `SELECT food_id, food_name_snapshot AS name, meal_type, COUNT(*) AS n
       FROM meal_entries
      WHERE local_date >= ? AND local_date <= ? AND deleted_at IS NULL
      GROUP BY food_id, food_name_snapshot, meal_type HAVING n >= 2`,
    [since, today],
  );
  await withTransaction(db, async () => {
  for (const row of rows) {
    const existing = await db.all<{ id: string }>('SELECT id FROM meal_templates WHERE name = ? AND kind = ?', [
      row.name,
      'single',
    ]);
    if (existing[0]) continue;
    const id = crypto.randomUUID();
    const ts = now();
    await db.run(
      `INSERT INTO meal_templates (id, name, kind, default_meal, use_count, created_at, updated_at)
       VALUES (?, ?, 'single', ?, ?, ?, ?)`,
      [id, row.name, row.meal_type, row.n, ts, ts],
    );
    await db.run(
      `INSERT INTO template_items (id, template_id, food_id, name, grams, position)
       VALUES (?, ?, ?, ?, ?, 0)`,
      [crypto.randomUUID(), id, row.food_id, row.name, await medianGrams(db, row.food_id, row.name, row.meal_type)],
    );
  }
  });
}

async function medianGrams(db: Db, foodId: string | null, name: string, mealType: MealType): Promise<number> {
  const rows = await db.all<{ g: number }>(
    `SELECT grams AS g FROM meal_entries
      WHERE deleted_at IS NULL AND meal_type = ? AND (food_id IS ? OR food_name_snapshot = ?)
      ORDER BY grams LIMIT 20`,
    [mealType, foodId, name],
  );
  if (rows.length === 0) return 100;
  const sorted = rows.map((r) => r.g).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 100;
}

export async function listTemplates(db: Db): Promise<TemplateWithTotals[]> {
  const templates = await db.all<{ id: string; name: string; use_count: number }>(
    'SELECT id, name, use_count FROM meal_templates ORDER BY pinned DESC, use_count DESC, updated_at DESC LIMIT 8',
  );
  const out: TemplateWithTotals[] = [];
  for (const t of templates) {
    const items = await db.all<{ name: string; grams: number; food_id: string | null; kcal: number | null }>(
      `SELECT ti.name, ti.grams, ti.food_id, (f.kcal_100 * ti.grams / 100) AS kcal
         FROM template_items ti LEFT JOIN foods f ON f.id = ti.food_id
        WHERE ti.template_id = ? ORDER BY ti.position`,
      [t.id],
    );
    out.push({ id: t.id, name: t.name, use_count: t.use_count, items });
  }
  return out;
}

export async function addTemplateEntries(db: Db, templateId: string, localDate: string): Promise<number> {
  const tpl = await db.all<{ default_meal: MealType | null; name: string }>(
    'SELECT default_meal, name FROM meal_templates WHERE id = ?',
    [templateId],
  );
  const items = await db.all<{ food_id: string | null; name: string; grams: number }>(
    'SELECT food_id, name, grams FROM template_items WHERE template_id = ? ORDER BY position',
    [templateId],
  );
  const mealType = tpl[0]?.default_meal ?? 'lunch';
  let n = 0;
  await withTransaction(db, async () => {
    let index = 0;
    for (const item of items) {
      const food = item.food_id ? await getFood(db, item.food_id) : null;
      index += 1;
      if (!food) continue;
      await addEntry(db, {
        food,
        grams: item.grams,
        localDate,
        mealType,
        origin: 'estimated',
        id: `tpl:${localDate}:${templateId}:${index}`,
      });
      n += 1;
    }
    await db.run('UPDATE meal_templates SET use_count = use_count + 1, last_used_at = ? WHERE id = ?', [now(), templateId]);
  });
  return n;
}

/** 目标：取当日生效的 goals 行；没有就用默认档案推导并落一行 */
export async function goalsForDate(db: Db, localDate: string): Promise<GoalsView> {
  const rows = await db.all<{
    kcal: number;
    kcal_low: number;
    kcal_high: number;
    protein_g: number;
    fat_g: number;
    carb_g: number;
    sodium_mg: number | null;
    fiber_g: number | null;
  }>('SELECT * FROM goals WHERE effective_from <= ? ORDER BY effective_from DESC LIMIT 1', [localDate]);
  const row = rows[0];
  if (row) {
    return {
      kcal: row.kcal,
      kcalLow: row.kcal_low,
      kcalHigh: row.kcal_high,
      protein_g: row.protein_g,
      fat_g: row.fat_g,
      carb_g: row.carb_g,
      sodium_mg: row.sodium_mg ?? 2000,
    };
  }
  const ts = now();
  await db.run(
    `INSERT OR IGNORE INTO goals
       (id, effective_from, kcal, kcal_low, kcal_high, protein_g, fat_g, carb_g, fiber_g, sodium_mg, calcium_mg, iron_mg, basis_json, created_at)
     VALUES ('default', '1970-01-01', ?, ?, ?, ?, ?, ?, 25, 2000, 800, 12, '{"source":"default"}', ?)`,
    [
      DEFAULT_TARGETS.kcal,
      DEFAULT_TARGETS.kcalLow,
      DEFAULT_TARGETS.kcalHigh,
      DEFAULT_TARGETS.protein_g,
      DEFAULT_TARGETS.fat_g,
      DEFAULT_TARGETS.carb_g,
      ts,
    ],
  );
  return {
    kcal: DEFAULT_TARGETS.kcal,
    kcalLow: DEFAULT_TARGETS.kcalLow,
    kcalHigh: DEFAULT_TARGETS.kcalHigh,
    protein_g: DEFAULT_TARGETS.protein_g,
    fat_g: DEFAULT_TARGETS.fat_g,
    carb_g: DEFAULT_TARGETS.carb_g,
    sodium_mg: DEFAULT_TARGETS.sodium_mg,
  };
}

export const NUTRIENT_KEYS = NUTRIENTS;
