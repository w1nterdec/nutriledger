import { NUTRIENTS, type Category, type Confidence, type MealType, type Origin, type Source } from './schema';
import type { Snapshot } from '../domain/nutrition';
import type { GoalsView } from '../domain/rules';
import { DEFAULT_TARGETS } from '../domain/targets';
import { withTransaction, type Db } from './port';
import { pinyinAliases } from './pinyin';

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
  const tsAlias = now();
  for (const alias of pinyinAliases(input.name)) {
    await db.run(
      `INSERT OR IGNORE INTO food_aliases (id, food_id, alias, alias_norm, kind, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), id, alias.alias, alias.norm, alias.kind, tsAlias],
    );
  }
  return id;
}

export async function getFood(db: Db, id: string): Promise<FoodRow | null> {
  const rows = await db.all<FoodRow>('SELECT * FROM foods WHERE id = ?', [id]);
  return rows[0] ?? null;
}

/** 搜索：名称/别名都走 norm（汉字、拼音、首字母都在 name_norm / alias_norm 里）；常吃置顶 */
/** 种子灌库：按 source_ref 幂等，同一条重复导入不覆盖用户改动 */
export interface SeedRow {
  id: string;
  name: string;
  name_norm: string;
  category: string;
  source: string;
  source_ref: string | null;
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
  quality_flags: string[];
  license_note: string | null;
  fetched_at: string | null;
  aliases: { alias: string; kind: string }[];
  portions?: { label: string; grams: number }[];
}

export interface SeedInstallResult {
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
}

const SEED_COLUMNS = [
  'name','name_norm','category','source','source_ref','state','basis','edible_pct',
  'kcal_100','protein_100','fat_100','carb_100','fiber_100','sodium_100','calcium_100','iron_100',
  'added_sugar_100','quality_flags','license_note','fetched_at',
] as const;

function seedValues(row: SeedRow): (string | number | null)[] {
  return SEED_COLUMNS.map((col) => {
    if (col === 'quality_flags') return JSON.stringify(row.quality_flags ?? []);
    return (row as unknown as Record<string, string | number | null>)[col] ?? null;
  });
}

async function writeSeedExtras(db: Db, row: SeedRow): Promise<void> {
  const ts = now();
  for (const alias of row.aliases ?? []) {
    await db.run(
      `INSERT OR IGNORE INTO food_aliases (id, food_id, alias, alias_norm, kind, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [`alias:${row.id}:${alias.alias}`, row.id, alias.alias, normName(alias.alias), alias.kind, ts],
    );
  }
  for (const portion of row.portions ?? []) {
    if (!Number.isFinite(portion.grams) || portion.grams <= 0) continue;
    await db.run(
      `INSERT OR REPLACE INTO food_portions (id, food_id, label, grams, is_default, source, created_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`,
      [`portion:${row.id}:${portion.label}`, row.id, portion.label, portion.grams, row.source, ts],
    );
  }
}

export async function installSeed(
  db: Db,
  rows: readonly SeedRow[],
  version: string,
): Promise<SeedInstallResult> {
  const installed = await db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'seed.version'");
  if (installed[0]?.value === version) {
    return { inserted: 0, updated: 0, skipped: rows.length, errors: [] };
  }

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const row of rows) {
    // 逐行独立事务：一条坏数据只丢这一条，不能让整库灌不进
    try {
      await withTransaction(db, async () => {
        const existing = await db.all<{ id: string; user_modified: number }>(
          'SELECT id, user_modified FROM foods WHERE source_ref = ? OR id = ?',
          [row.source_ref, row.id],
        );
        if (existing[0]) {
          if (existing[0].user_modified === 1) {
            skipped += 1;
            return;
          }
          const assignments = SEED_COLUMNS.map((c) => `${c} = ?`).join(', ');
          await db.run(
            `UPDATE foods SET ${assignments}, updated_at = ? WHERE id = ?`,
            [...seedValues(row), now(), existing[0].id],
          );
          await writeSeedExtras(db, row);
          updated += 1;
          return;
        }
        await db.run(
          `INSERT INTO foods (id, ${SEED_COLUMNS.join(', ')}, pinned, archived, created_at, updated_at)
           VALUES (?, ${SEED_COLUMNS.map(() => '?').join(', ')}, 0, 0, ?, ?)`,
          [row.id, ...seedValues(row), now(), now()],
        );
        await writeSeedExtras(db, row);
        inserted += 1;
      });
    } catch (error) {
      errors.push(`${row.name}: ${(error as Error).message}`);
    }
  }

  // 有失败就不记版本号：下次启动会重试，而不是把残库当成灌好了
  if (errors.length === 0) {
    await db.run(
      "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('seed.version', ?, ?)",
      [version, now()],
    );
  }
  return { inserted, updated, skipped, errors };
}

export async function searchFoods(db: Db, query: string, limit = 20): Promise<FoodRow[]> {
  const q = normName(query);
  if (!q) {
    return db.all<FoodRow>(
      'SELECT * FROM foods WHERE archived = 0 ORDER BY pinned DESC, updated_at DESC LIMIT ?',
      [limit],
    );
  }
  // LIKE 转义：用户输入里的 % _ 不能当通配符
  const escaped = q.replace(/[\\%_]/g, (ch) => '\\' + ch);
  const like = `%${escaped}%`;
  const prefix = `${escaped}%`;
  return db.all<FoodRow>(
    `SELECT f.*, MAX(COALESCE(u.uses, 0)) AS uses
       FROM foods f
       LEFT JOIN food_aliases a ON a.food_id = f.id
       LEFT JOIN (
         SELECT food_id, COUNT(*) AS uses FROM meal_entries
          WHERE deleted_at IS NULL GROUP BY food_id
       ) u ON u.food_id = f.id
      WHERE f.archived = 0
        AND (f.name_norm LIKE ? ESCAPE '\\' OR a.alias_norm LIKE ? ESCAPE '\\')
      GROUP BY f.id
      HAVING f.id IS NOT NULL
      ORDER BY f.pinned DESC,
               CASE WHEN f.name_norm LIKE ? ESCAPE '\\' THEN 0 WHEN a.alias_norm IS NOT NULL THEN 1 ELSE 2 END,
               MAX(COALESCE(u.uses, 0)) DESC,
               f.updated_at DESC
      LIMIT ?`,
    [like, like, prefix, limit],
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
    /** 置信档（拍照识别写入；手动入账留空） */
    confidence?: Confidence | null;
    /** 幂等键：重试同一批不会重复入账 */
    id?: string;
    /** 批次键：一次「确认入账」= 一个批次，重试不重复 */
    batchId?: string;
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
        origin, confidence, batch_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      input.confidence ?? null,
      input.batchId ?? null,
      ts,
      ts,
    ],
  );
  // 同 key 重试：内容与身份都以最后一次为准（不新增行）
  await db.run(
    `UPDATE meal_entries
        SET local_date = ?, meal_type = ?, food_id = ?, food_name_snapshot = ?, category_snapshot = ?,
            source_snapshot = ?, grams = ?, snap_kcal_100 = ?, snap_protein_100 = ?, snap_fat_100 = ?,
            snap_carb_100 = ?, snap_fiber_100 = ?, snap_sodium_100 = ?, snap_calcium_100 = ?,
            snap_iron_100 = ?, snap_added_sugar_100 = ?, origin = ?, confidence = ?, batch_id = ?,
            updated_at = ?
      WHERE id = ?`,
    [
      input.localDate,
      input.mealType,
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
      input.confidence ?? null,
      input.batchId ?? null,
      ts,
      id,
    ],
  );
  return id;
}

export interface BatchEntry {
  food: FoodRow;
  grams: number;
  key: string;
  origin?: Origin;
  confidence?: Confidence | null;
}

/** 一批入账：单事务 + 幂等 id，失败整体回滚、重试不重复 */
export async function addEntries(
  db: Db,
  items: readonly BatchEntry[],
  localDate: string,
  mealType: MealType,
): Promise<number> {
  let n = 0;
  // 批次键由内容决定：同一批重试还是同一个 batch_id，不会越积越多
  const batchId = `batch:${localDate}:${mealType}:${items.map((i) => i.key).sort().join('+')}`;
  await withTransaction(db, async () => {
    await db.run('INSERT OR IGNORE INTO batches (batch_id, item_count, created_at) VALUES (?, ?, ?)', [
      batchId,
      items.length,
      now(),
    ]);
    for (const item of items) {
      await addEntry(db, {
        food: item.food,
        grams: item.grams,
        localDate,
        mealType,
        ...(item.origin ? { origin: item.origin } : {}),
        confidence: item.confidence ?? null,
        batchId,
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
            origin, confidence, batch_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          e.confidence ?? 'low',
          null,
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

/** 常吃组合：按「同日同餐次的食物集合」沉淀，同组合 7 天内出现 ≥2 次即出组合卡 */
export async function sinkTemplates(db: Db, today: string): Promise<void> {
  const since = new Date(new Date(`${today}T00:00:00`).getTime() - 6 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const rows = await db.all<{ local_date: string; meal_type: MealType; food_id: string | null; name: string; grams: number }>(
    `SELECT local_date, meal_type, food_id, food_name_snapshot AS name, grams
       FROM meal_entries
      WHERE local_date BETWEEN ? AND ? AND deleted_at IS NULL
      ORDER BY local_date, meal_type, created_at`,
    [since, today],
  );

  const groups = new Map<string, { date: string; meal: MealType; items: Map<string, { name: string; grams: number; foodId: string | null }> }>();
  for (const row of rows) {
    const key = `${row.local_date}|${row.meal_type}`;
    const group = groups.get(key) ?? { date: row.local_date, meal: row.meal_type, items: new Map() };
    const itemKey = row.food_id ?? row.name;
    const prev = group.items.get(itemKey);
    group.items.set(itemKey, {
      name: row.name,
      grams: (prev?.grams ?? 0) + row.grams,
      foodId: row.food_id,
    });
    groups.set(key, group);
  }

  const combos = new Map<string, { names: string[]; meal: MealType; count: number; items: { name: string; foodId: string | null; grams: number }[] }>();
  for (const group of groups.values()) {
    const names = [...group.items.values()].map((i) => i.name).sort();
    if (names.length < 2) continue;
    const key = `${group.meal}|${names.join('+')}`;
    const prev = combos.get(key);
    combos.set(key, {
      names,
      meal: group.meal,
      count: (prev?.count ?? 0) + 1,
      items: [...group.items.values()].map((i) => ({ name: i.name, foodId: i.foodId, grams: i.grams })),
    });
  }

  await withTransaction(db, async () => {
    for (const combo of combos.values()) {
      if (combo.count < 2) continue;
      const name = combo.names.join(' + ');
      const existing = await db.all<{ id: string }>('SELECT id FROM meal_templates WHERE name = ? AND kind = ?', [name, 'combo']);
      if (existing[0]) continue;
      const id = crypto.randomUUID();
      const ts = now();
      await db.run(
        `INSERT INTO meal_templates (id, name, kind, default_meal, use_count, created_at, updated_at)
         VALUES (?, ?, 'combo', ?, ?, ?, ?)`,
        [id, name, combo.meal, combo.count, ts, ts],
      );
      let position = 0;
      for (const item of combo.items) {
        position += 1;
        await db.run(
          `INSERT INTO template_items (id, template_id, food_id, name, grams, position)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            id,
            item.foodId,
            item.name,
            item.grams > 0 ? Math.round(item.grams) : item.foodId ? await medianGrams(db, item.foodId, item.name, combo.meal) : 100,
            position,
          ],
        );
      }
    }
  });
}

async function medianGrams(db: Db, foodId: string | null, name: string, mealType: MealType): Promise<number> {
  const rows = await db.all<{ g: number }>(
    `SELECT grams AS g FROM meal_entries
      WHERE deleted_at IS NULL AND meal_type = ? AND (food_id IS ? OR food_name_snapshot = ?)`,
    [mealType, foodId, name],
  );
  if (rows.length === 0) return 100;
  const sorted = rows.map((r) => r.g).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  // 偶数个取两个中位的均值，结果取整
  const median = sorted.length % 2 === 0 ? ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2 : (sorted[mid] ?? 100);
  return Math.round(median);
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
      const id = `tpl:${localDate}:${templateId}:${index}`;
      const existed = await db.all<{ id: string }>('SELECT id FROM meal_entries WHERE id = ?', [id]);
      await addEntry(db, {
        food,
        grams: item.grams,
        localDate,
        mealType,
        origin: 'estimated',
        id,
      });
      if (existed.length === 0) n += 1;
    }
    if (n > 0) {
      await db.run('UPDATE meal_templates SET use_count = use_count + 1, last_used_at = ? WHERE id = ?', [now(), templateId]);
    }
  });
  return n;
}

/** 每日目标快照：公式版本与输入一并留痕，改目标不影响历史日 */
export async function isOnboarded(db: Db): Promise<boolean> {
  const rows = await db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'onboarding.done'");
  return rows[0]?.value === '1';
}

export async function markOnboarded(db: Db): Promise<void> {
  await db.run(
    "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('onboarding.done', '1', ?)",
    [now()],
  );
}

export const FORMULA_VER = 'dris2023-macros-15-25-rest';

export async function snapshotDailyGoal(
  db: Db,
  localDate: string,
  goal: GoalsView,
  basisJson: string,
  formulaVer: string = FORMULA_VER,
  goalId: string = 'default',
): Promise<void> {
  await db.run(
    `INSERT OR REPLACE INTO daily_goal
       (local_date, goal_id, kcal, kcal_low, kcal_high, protein_g, fat_g, carb_g, fiber_g, sodium_mg, calcium_mg, iron_mg, formula_ver, basis_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      localDate,
      goalId,
      goal.kcal,
      goal.kcalLow,
      goal.kcalHigh,
      goal.protein_g,
      goal.fat_g,
      goal.carb_g,
      goal.fiber_g ?? 25,
      goal.sodium_mg,
      goal.calcium_mg ?? 800,
      goal.iron_mg ?? 12,
      formulaVer,
      basisJson,
      now(),
    ],
  );
}

/** 冷启动三问 → computeGoals → goals 历史行 + 当日快照 */
export async function saveGoalsFromProfile(
  db: Db,
  profile: { sex: 'male' | 'female'; ageBand: '18-29' | '30-49'; activity: 'sedentary' | 'normal' | 'active'; direction: 'maintain' | 'lose' | 'gain'; weightKg?: number },
  effectiveFrom: string,
): Promise<GoalsView> {
  const { computeGoals } = await import('../domain/goals');
  const result = computeGoals(profile);
  if (!result.ok) throw new Error(result.reason);
  const g = result.goals;
  await withTransaction(db, async () => {
    await db.run(
      `INSERT OR REPLACE INTO goals
         (id, effective_from, kcal, kcal_low, kcal_high, protein_g, fat_g, carb_g, fiber_g, sodium_mg, calcium_mg, iron_mg, basis_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        `goal:${effectiveFrom}`,
        effectiveFrom,
        g.kcal,
        g.kcalLow,
        g.kcalHigh,
        g.protein_g,
        g.fat_g,
        g.carb_g,
        g.fiber_g,
        g.sodium_mg,
        g.calcium_mg,
        g.iron_mg,
        JSON.stringify({ ...g.basis, inputs: profile }),
        now(),
      ],
    );
  });
  const view: GoalsView = {
    kcal: g.kcal,
    kcalLow: g.kcalLow,
    kcalHigh: g.kcalHigh,
    protein_g: g.protein_g,
    fat_g: g.fat_g,
    carb_g: g.carb_g,
    sodium_mg: g.sodium_mg,
    fiber_g: g.fiber_g,
    calcium_mg: g.calcium_mg,
    iron_mg: g.iron_mg,
  };
  await snapshotDailyGoal(db, effectiveFrom, view, JSON.stringify({ inputs: profile }), FORMULA_VER, `goal:${effectiveFrom}`);
  await markOnboarded(db);
  return view;
}

/**
 * 复制「同餐次」而不是整天：来源日期取昨天，找不到同日该餐次时降级最近一餐并注明日期。
 */
export async function copySameMeal(
  db: Db,
  toDate: string,
  mealType: MealType,
): Promise<{ count: number; fromDate: string | null; fallback: boolean }> {
  const candidates = await db.all<{ local_date: string }>(
    `SELECT DISTINCT local_date FROM meal_entries
      WHERE local_date < ? AND deleted_at IS NULL AND meal_type = ?
      ORDER BY local_date DESC LIMIT 1`,
    [toDate, mealType],
  );
  let fromDate = candidates[0]?.local_date ?? null;
  let fallback = false;
  let effectiveMeal: MealType = mealType;
  if (!fromDate) {
    const anyMeal = await db.all<{ local_date: string; meal_type: MealType }>(
      `SELECT local_date, meal_type FROM meal_entries
        WHERE local_date < ? AND deleted_at IS NULL
        ORDER BY local_date DESC, created_at DESC LIMIT 1`,
      [toDate],
    );
    if (!anyMeal[0]) return { count: 0, fromDate: null, fallback: false };
    fromDate = anyMeal[0].local_date;
    effectiveMeal = anyMeal[0].meal_type;
    fallback = true;
  }
  const list = await entriesOfDate(db, fromDate).then((rows) => rows.filter((r) => r.meal_type === effectiveMeal));
  let count = 0;
  await withTransaction(db, async () => {
    for (const e of list) {
      await addEntry(db, {
        food: {
          id: e.food_id ?? `snapshot:${e.id}`,
          name: e.food_name_snapshot,
          name_norm: e.food_name_snapshot,
          category: (e.category_snapshot ?? 'other') as FoodRow['category'],
          source: e.source_snapshot,
          state: 'cooked',
          basis: 'per100g_as_sold',
          edible_pct: null,
          kcal_100: e.snap_kcal_100,
          protein_100: e.snap_protein_100,
          fat_100: e.snap_fat_100,
          carb_100: e.snap_carb_100,
          fiber_100: e.snap_fiber_100,
          sodium_100: e.snap_sodium_100,
          calcium_100: e.snap_calcium_100,
          iron_100: e.snap_iron_100,
          added_sugar_100: e.snap_added_sugar_100,
          pinned: 0,
        },
        grams: e.grams,
        localDate: toDate,
        mealType,
        origin: 'estimated',
        id: `copymeal:${toDate}:${mealType}:${e.id}`,
      });
      count += 1;
    }
  });
  return { count, fromDate, fallback };
}

/** 餐次时间窗：4–10 早餐、10–15 午餐、15–21 晚餐、其余加餐 */
export function mealTypeForHour(hour: number): MealType {
  if (hour >= 4 && hour < 10) return 'breakfast';
  if (hour >= 10 && hour < 15) return 'lunch';
  if (hour >= 15 && hour < 21) return 'dinner';
  return 'snack';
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
    calcium_mg: number | null;
    iron_mg: number | null;
    basis_json: string | null;
    id: string;
  }>('SELECT * FROM goals WHERE effective_from <= ? ORDER BY effective_from DESC, created_at DESC LIMIT 1', [localDate]);
  const snapshot = await db.all<{
    kcal: number; kcal_low: number; kcal_high: number; protein_g: number; fat_g: number; carb_g: number; sodium_mg: number | null;
    fiber_g: number | null; calcium_mg: number | null; iron_mg: number | null;
  }>('SELECT * FROM daily_goal WHERE local_date = ?', [localDate]);
  if (snapshot[0]) {
    const snap = snapshot[0];
    return {
      kcal: snap.kcal,
      kcalLow: snap.kcal_low,
      kcalHigh: snap.kcal_high,
      protein_g: snap.protein_g,
      fat_g: snap.fat_g,
      carb_g: snap.carb_g,
      sodium_mg: snap.sodium_mg ?? 2000,
      fiber_g: snap.fiber_g ?? null,
      calcium_mg: snap.calcium_mg ?? null,
      iron_mg: snap.iron_mg ?? null,
    };
  }
  const row = rows[0];
  if (row) {
    const view: GoalsView = {
      kcal: row.kcal,
      kcalLow: row.kcal_low,
      kcalHigh: row.kcal_high,
      protein_g: row.protein_g,
      fat_g: row.fat_g,
      carb_g: row.carb_g,
      sodium_mg: row.sodium_mg ?? 2000,
      fiber_g: row.fiber_g ?? null,
      calcium_mg: row.calcium_mg ?? null,
      iron_mg: row.iron_mg ?? null,
    };
    await snapshotDailyGoal(db, localDate, view, row.basis_json ?? '{}', FORMULA_VER, row.id ?? 'default');
    return view;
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
  // 默认分支也要补当日快照，口径与「查到 goals 行」分支一致
  const fallback: GoalsView = {
    kcal: DEFAULT_TARGETS.kcal,
    kcalLow: DEFAULT_TARGETS.kcalLow,
    kcalHigh: DEFAULT_TARGETS.kcalHigh,
    protein_g: DEFAULT_TARGETS.protein_g,
    fat_g: DEFAULT_TARGETS.fat_g,
    carb_g: DEFAULT_TARGETS.carb_g,
    sodium_mg: DEFAULT_TARGETS.sodium_mg,
    fiber_g: 25,
    calcium_mg: 800,
    iron_mg: 12,
  };
  await snapshotDailyGoal(db, localDate, fallback, '{"source":"default"}', FORMULA_VER, 'default');
  return fallback;
}

export const NUTRIENT_KEYS = NUTRIENTS;
