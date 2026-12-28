/**
 * schema v1 —— 唯一 DDL 定义处（AGENTS.md：「schema 以 app/src/db/schema.ts 为准」）。
 * 技术方案 §4.2 已废止，不再引用；本文件与复核 P0-2 的裁决一致。
 */

export const SCHEMA_VERSION = 3;

/** 固定 12 类目（方案-v2 §三 / 功能优化清单-v3 类目 chips），一处定义 */
export const CATEGORIES = [
  'grain_potato', // 谷薯
  'vegetable', // 蔬菜
  'fruit', // 水果
  'meat_poultry', // 畜禽肉
  'aquatic', // 水产
  'egg', // 蛋
  'dairy', // 奶
  'soy_nut', // 大豆坚果
  'fat_oil', // 油脂
  'drink_dessert', // 饮料甜品
  'composite_dish', // 复合菜
  'other', // 其他
] as const;
export type Category = (typeof CATEGORIES)[number];

/** 来源七枚举（curated 拆成 recipe / brand） */
export const SOURCES = [
  'cfct', // 中国食物成分表
  'twfda', // 台湾食药署
  'usda', // USDA FoodData Central
  'recipe', // 菜品层配方推导
  'brand', // 品牌包装食品
  'custom', // 用户自建
  'estimated', // 估算/导入沉淀
] as const;
export type Source = (typeof SOURCES)[number];

/** 生熟状态三值 */
export const STATES = ['raw', 'cooked', 'as_eaten'] as const;
export type FoodState = (typeof STATES)[number];

/** 营养基准口径 */
export const BASES = ['per100g_edible', 'per100g_as_sold'] as const;
export type Basis = (typeof BASES)[number];

export const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/** 条目来源性质：确切 / 估算（AI、导入、复制历史一律 estimated） */
export const ORIGINS = ['exact', 'estimated'] as const;
export type Origin = (typeof ORIGINS)[number];

/** AI 置信只出三档，不展示模型自报百分比 */
export const CONFIDENCES = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** 菜品油量三档 */
export const OIL_LEVELS = ['light', 'medium', 'heavy'] as const;
export type OilLevel = (typeof OIL_LEVELS)[number];

const inList = (values: readonly string[]): string =>
  values.map((v) => `'${v}'`).join(', ');

/** 营养列后缀（顺序固定，供快照列与读写共用） */
export const NUTRIENTS = [
  'kcal',
  'protein',
  'fat',
  'carb',
  'fiber',
  'sodium',
  'calcium',
  'iron',
  'added_sugar',
] as const;
export type Nutrient = (typeof NUTRIENTS)[number];

export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

-- 食物库：种子 / 自建 / 导入沉淀共用
CREATE TABLE IF NOT EXISTS foods (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  name_norm        TEXT NOT NULL,
  category         TEXT NOT NULL CHECK (category IN (${inList(CATEGORIES)})),
  source           TEXT NOT NULL CHECK (source IN (${inList(SOURCES)})),
  source_ref       TEXT,
  state            TEXT NOT NULL CHECK (state IN (${inList(STATES)})),
  basis            TEXT NOT NULL CHECK (basis IN (${inList(BASES)})),
  edible_pct       REAL CHECK (edible_pct IS NULL OR (edible_pct > 0 AND edible_pct <= 100)),
  kcal_100         REAL CHECK (kcal_100 IS NULL OR kcal_100 >= 0),
  protein_100      REAL,
  fat_100          REAL,
  carb_100         REAL,
  fiber_100        REAL,
  sodium_100       REAL,
  calcium_100      REAL,
  iron_100         REAL,
  added_sugar_100  REAL,
  quality_flags    TEXT,
  license_note     TEXT,
  fetched_at       TEXT,
  user_modified    INTEGER NOT NULL DEFAULT 0 CHECK (user_modified IN (0, 1)),
  archived         INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  pinned           INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_foods_name_norm ON foods (name_norm);
CREATE INDEX IF NOT EXISTS idx_foods_category ON foods (category);
CREATE UNIQUE INDEX IF NOT EXISTS idx_foods_source_ref
  ON foods (source, source_ref) WHERE source_ref IS NOT NULL;

-- 份量片
CREATE TABLE IF NOT EXISTS food_portions (
  id         TEXT PRIMARY KEY,
  food_id    TEXT NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  grams      REAL NOT NULL CHECK (grams > 0),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
  source     TEXT NOT NULL DEFAULT 'custom' CHECK (source IN (${inList(SOURCES)})),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_portions_food ON food_portions (food_id);

-- 别名 / 拼音 / 首字母（搜索命中用）
CREATE TABLE IF NOT EXISTS food_aliases (
  id         TEXT PRIMARY KEY,
  food_id    TEXT NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
  alias      TEXT NOT NULL,
  alias_norm TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('synonym', 'pinyin', 'initials')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alias_norm ON food_aliases (alias_norm);

-- 日记条目：入账时把来源与营养冻结成快照，改库不回头改历史
CREATE TABLE IF NOT EXISTS meal_entries (
  id                  TEXT PRIMARY KEY,
  local_date          TEXT NOT NULL,
  meal_type           TEXT NOT NULL CHECK (meal_type IN (${inList(MEAL_TYPES)})),
  eaten_at            TEXT NOT NULL,
  food_id             TEXT REFERENCES foods (id) ON DELETE SET NULL,
  food_name_snapshot  TEXT NOT NULL,
  category_snapshot   TEXT CHECK (category_snapshot IS NULL OR category_snapshot IN (${inList(CATEGORIES)})),
  source_snapshot     TEXT NOT NULL CHECK (source_snapshot IN (${inList(SOURCES)})),
  grams               REAL NOT NULL CHECK (grams > 0),
  snap_kcal_100        REAL,
  snap_protein_100     REAL,
  snap_fat_100         REAL,
  snap_carb_100        REAL,
  snap_fiber_100       REAL,
  snap_sodium_100      REAL,
  snap_calcium_100     REAL,
  snap_iron_100        REAL,
  snap_added_sugar_100 REAL,
  origin              TEXT NOT NULL CHECK (origin IN (${inList(ORIGINS)})),
  confidence          TEXT CHECK (confidence IS NULL OR confidence IN (${inList(CONFIDENCES)})),
  source_ref          TEXT,
  assumption_json     TEXT,
  note                TEXT,
  deleted_at          TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entries_date ON meal_entries (local_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_entries_source_ref
  ON meal_entries (source_ref) WHERE source_ref IS NOT NULL;

-- 常吃：组合（整餐）与单品，两个来源（预置 / 自动沉淀）
CREATE TABLE IF NOT EXISTS meal_templates (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('combo', 'single')),
  default_meal TEXT CHECK (default_meal IS NULL OR default_meal IN (${inList(MEAL_TYPES)})),
  pinned       INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
  use_count    INTEGER NOT NULL DEFAULT 0 CHECK (use_count >= 0),
  last_used_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_templates_rank ON meal_templates (pinned DESC, use_count DESC, last_used_at DESC);

CREATE TABLE IF NOT EXISTS template_items (
  id          TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES meal_templates (id) ON DELETE CASCADE,
  food_id     TEXT REFERENCES foods (id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  grams       REAL NOT NULL CHECK (grams > 0),
  position    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_template_items ON template_items (template_id, position);

-- 菜品层：配方 + 油量三档 + 出品率
CREATE TABLE IF NOT EXISTS recipe_ingredients (
  id            TEXT PRIMARY KEY,
  food_id       TEXT NOT NULL REFERENCES foods (id) ON DELETE CASCADE,
  ingredient_id TEXT REFERENCES foods (id) ON DELETE SET NULL,
  name          TEXT NOT NULL,
  grams         REAL NOT NULL CHECK (grams > 0),
  oil_level     TEXT NOT NULL DEFAULT 'medium' CHECK (oil_level IN (${inList(OIL_LEVELS)})),
  position      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_recipe_food ON recipe_ingredients (food_id, position);

-- 目标：留历史，改目标不影响历史日期按当时目标算
CREATE TABLE IF NOT EXISTS goals (
  id             TEXT PRIMARY KEY,
  effective_from TEXT NOT NULL,
  kcal           INTEGER NOT NULL CHECK (kcal > 0),
  kcal_low       INTEGER NOT NULL CHECK (kcal_low > 0),
  kcal_high      INTEGER NOT NULL CHECK (kcal_high > 0),
  protein_g      INTEGER NOT NULL CHECK (protein_g >= 0),
  fat_g          INTEGER NOT NULL CHECK (fat_g >= 0),
  carb_g         INTEGER NOT NULL CHECK (carb_g >= 0),
  fiber_g        INTEGER,
  sodium_mg      INTEGER,
  calcium_mg     INTEGER,
  iron_mg        INTEGER,
  basis_json     TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  CHECK (kcal_low <= kcal AND kcal <= kcal_high)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_goals_effective ON goals (effective_from);

-- 规则事件：冷却与「已读」状态
CREATE TABLE IF NOT EXISTS rule_events (
  id           TEXT PRIMARY KEY,
  local_date   TEXT NOT NULL,
  rule_code    TEXT NOT NULL,
  severity     TEXT NOT NULL CHECK (severity IN ('info', 'warn')),
  payload_json TEXT,
  dismissed_at TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rule_events ON rule_events (local_date, rule_code);

-- 非敏感小设置（key、口令、加密全不放这里）
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;


/** v2：三层校验触发器 + 入账幂等键 batch_id + 每日目标快照 */
export const SCHEMA_V2_SQL = `
CREATE INDEX IF NOT EXISTS idx_entries_batch ON meal_entries (batch_id);

-- 批次表：一次「确认入账」= 一个 batch_id，重试不重复（唯一约束在这里）
CREATE TABLE IF NOT EXISTS batches (
  batch_id   TEXT PRIMARY KEY,
  item_count INTEGER NOT NULL CHECK (item_count >= 0),
  created_at TEXT NOT NULL
);

-- 每日目标快照：改目标不影响历史日（公式版本与输入一并留痕）
CREATE TABLE IF NOT EXISTS daily_goal (
  local_date   TEXT PRIMARY KEY,
  goal_id      TEXT,
  kcal         INTEGER NOT NULL CHECK (kcal > 0),
  kcal_low     INTEGER NOT NULL CHECK (kcal_low > 0),
  kcal_high    INTEGER NOT NULL CHECK (kcal_high > 0),
  protein_g    INTEGER NOT NULL,
  fat_g        INTEGER NOT NULL,
  carb_g       INTEGER NOT NULL,
  fiber_g      INTEGER,
  sodium_mg    INTEGER,
  calcium_mg   INTEGER,
  iron_mg      INTEGER,
  formula_ver  TEXT NOT NULL,
  basis_json   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  CHECK (kcal_low <= kcal AND kcal <= kcal_high)
);

-- 三层校验：仓储层之外，DB 自己也拒绝越界值
CREATE TRIGGER IF NOT EXISTS trg_foods_check_ins
BEFORE INSERT ON foods
WHEN (NEW.kcal_100 IS NOT NULL AND (NEW.kcal_100 < 0 OR NEW.kcal_100 > 900))
  OR (NEW.protein_100 IS NOT NULL AND (NEW.protein_100 < 0 OR NEW.protein_100 > 100))
  OR (NEW.fat_100 IS NOT NULL AND (NEW.fat_100 < 0 OR NEW.fat_100 > 100))
  OR (NEW.carb_100 IS NOT NULL AND (NEW.carb_100 < 0 OR NEW.carb_100 > 100))
  OR (NEW.sodium_100 IS NOT NULL AND (NEW.sodium_100 < 0 OR NEW.sodium_100 > 40000))
  OR (NEW.fiber_100 IS NOT NULL AND (NEW.fiber_100 < 0 OR NEW.fiber_100 > 100))
  OR (NEW.calcium_100 IS NOT NULL AND (NEW.calcium_100 < 0 OR NEW.calcium_100 > 40000))
  OR (NEW.iron_100 IS NOT NULL AND (NEW.iron_100 < 0 OR NEW.iron_100 > 1000))
  OR (NEW.added_sugar_100 IS NOT NULL AND (NEW.added_sugar_100 < 0 OR NEW.added_sugar_100 > 100))
BEGIN
  SELECT RAISE(ABORT, 'food per100 数值越界');
END;

CREATE TRIGGER IF NOT EXISTS trg_foods_check_upd
BEFORE UPDATE ON foods
WHEN (NEW.kcal_100 IS NOT NULL AND (NEW.kcal_100 < 0 OR NEW.kcal_100 > 900))
  OR (NEW.protein_100 IS NOT NULL AND (NEW.protein_100 < 0 OR NEW.protein_100 > 100))
  OR (NEW.fat_100 IS NOT NULL AND (NEW.fat_100 < 0 OR NEW.fat_100 > 100))
  OR (NEW.carb_100 IS NOT NULL AND (NEW.carb_100 < 0 OR NEW.carb_100 > 100))
  OR (NEW.sodium_100 IS NOT NULL AND (NEW.sodium_100 < 0 OR NEW.sodium_100 > 40000))
  OR (NEW.fiber_100 IS NOT NULL AND (NEW.fiber_100 < 0 OR NEW.fiber_100 > 100))
  OR (NEW.calcium_100 IS NOT NULL AND (NEW.calcium_100 < 0 OR NEW.calcium_100 > 40000))
  OR (NEW.iron_100 IS NOT NULL AND (NEW.iron_100 < 0 OR NEW.iron_100 > 1000))
  OR (NEW.added_sugar_100 IS NOT NULL AND (NEW.added_sugar_100 < 0 OR NEW.added_sugar_100 > 100))
BEGIN
  SELECT RAISE(ABORT, 'food per100 数值越界');
END;

CREATE TRIGGER IF NOT EXISTS trg_entries_check_ins
BEFORE INSERT ON meal_entries
WHEN NEW.grams <= 0 OR NEW.grams > 5000
  OR (NEW.snap_kcal_100 IS NOT NULL AND (NEW.snap_kcal_100 < 0 OR NEW.snap_kcal_100 > 900))
  OR (NEW.snap_protein_100 IS NOT NULL AND (NEW.snap_protein_100 < 0 OR NEW.snap_protein_100 > 100))
  OR (NEW.snap_fat_100 IS NOT NULL AND (NEW.snap_fat_100 < 0 OR NEW.snap_fat_100 > 100))
  OR (NEW.snap_carb_100 IS NOT NULL AND (NEW.snap_carb_100 < 0 OR NEW.snap_carb_100 > 100))
  OR (NEW.snap_sodium_100 IS NOT NULL AND (NEW.snap_sodium_100 < 0 OR NEW.snap_sodium_100 > 40000))
  OR (NEW.snap_fiber_100 IS NOT NULL AND (NEW.snap_fiber_100 < 0 OR NEW.snap_fiber_100 > 100))
  OR (NEW.snap_calcium_100 IS NOT NULL AND (NEW.snap_calcium_100 < 0 OR NEW.snap_calcium_100 > 40000))
  OR (NEW.snap_iron_100 IS NOT NULL AND (NEW.snap_iron_100 < 0 OR NEW.snap_iron_100 > 1000))
  OR (NEW.snap_added_sugar_100 IS NOT NULL AND (NEW.snap_added_sugar_100 < 0 OR NEW.snap_added_sugar_100 > 100))
BEGIN
  SELECT RAISE(ABORT, '条目数值越界');
END;

CREATE TRIGGER IF NOT EXISTS trg_entries_check_upd
BEFORE UPDATE ON meal_entries
WHEN NEW.grams <= 0 OR NEW.grams > 5000
  OR (NEW.snap_kcal_100 IS NOT NULL AND (NEW.snap_kcal_100 < 0 OR NEW.snap_kcal_100 > 900))
  OR (NEW.snap_protein_100 IS NOT NULL AND (NEW.snap_protein_100 < 0 OR NEW.snap_protein_100 > 100))
  OR (NEW.snap_fat_100 IS NOT NULL AND (NEW.snap_fat_100 < 0 OR NEW.snap_fat_100 > 100))
  OR (NEW.snap_carb_100 IS NOT NULL AND (NEW.snap_carb_100 < 0 OR NEW.snap_carb_100 > 100))
  OR (NEW.snap_sodium_100 IS NOT NULL AND (NEW.snap_sodium_100 < 0 OR NEW.snap_sodium_100 > 40000))
  OR (NEW.snap_fiber_100 IS NOT NULL AND (NEW.snap_fiber_100 < 0 OR NEW.snap_fiber_100 > 100))
  OR (NEW.snap_calcium_100 IS NOT NULL AND (NEW.snap_calcium_100 < 0 OR NEW.snap_calcium_100 > 40000))
  OR (NEW.snap_iron_100 IS NOT NULL AND (NEW.snap_iron_100 < 0 OR NEW.snap_iron_100 > 1000))
  OR (NEW.snap_added_sugar_100 IS NOT NULL AND (NEW.snap_added_sugar_100 < 0 OR NEW.snap_added_sugar_100 > 100))
BEGIN
  SELECT RAISE(ABORT, '条目数值越界');
END;
`;


/** v3：对话式后端——对话/消息/附件/回合/工具调用/餐次记录/校准/记忆/排膳/离线队列/审计 */
export const SCHEMA_V3_SQL = `
CREATE TABLE IF NOT EXISTS conversations (
  id          TEXT PRIMARY KEY,
  title       TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  archived    INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
);

CREATE TABLE IF NOT EXISTS messages (
  id             TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  kind           TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'voice', 'photo', 'card')),
  raw_text       TEXT NOT NULL,
  client_msg_id  TEXT NOT NULL,
  turn_id        TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages (conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client ON messages (conversation_id, client_msg_id);

CREATE TABLE IF NOT EXISTS attachments (
  id            TEXT PRIMARY KEY,
  message_id    TEXT NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('photo', 'audio')),
  path          TEXT NOT NULL,
  bytes         INTEGER NOT NULL,
  mime          TEXT NOT NULL,
  exif_stripped INTEGER NOT NULL DEFAULT 1 CHECK (exif_stripped IN (0, 1)),
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_turns (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  message_id       TEXT REFERENCES messages (id) ON DELETE SET NULL,
  input_kinds      TEXT NOT NULL DEFAULT 'text',
  model            TEXT,
  prompt_tokens    INTEGER,
  completion_tokens INTEGER,
  latency_ms       INTEGER,
  created_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id              TEXT PRIMARY KEY,
  turn_id         TEXT NOT NULL REFERENCES agent_turns (id) ON DELETE CASCADE,
  call_index      INTEGER NOT NULL,
  tool            TEXT NOT NULL,
  args_json       TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('ok', 'rejected', 'failed')),
  result_json     TEXT,
  error_code      TEXT,
  idempotency_key TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tool_calls_idem ON tool_calls (idempotency_key);

CREATE TABLE IF NOT EXISTS meal_records (
  id                    TEXT PRIMARY KEY,
  local_date            TEXT NOT NULL,
  meal_type             TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  source_message_id     TEXT REFERENCES messages (id) ON DELETE SET NULL,
  source_conversation_id TEXT REFERENCES conversations (id) ON DELETE SET NULL,
  confidence            TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  basis                 TEXT NOT NULL DEFAULT 'exact' CHECK (basis IN ('exact', 'estimated')),
  source_text           TEXT,
  note                  TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL,
  deleted_at            TEXT
);
CREATE INDEX IF NOT EXISTS idx_records_date ON meal_records (local_date, deleted_at);

CREATE TABLE IF NOT EXISTS meal_items (
  id             TEXT PRIMARY KEY,
  record_id      TEXT NOT NULL REFERENCES meal_records (id) ON DELETE CASCADE,
  food_id        TEXT REFERENCES foods (id) ON DELETE SET NULL,
  name_snapshot  TEXT NOT NULL,
  grams          REAL NOT NULL CHECK (grams > 0 AND grams <= 5000),
  categories     TEXT NOT NULL DEFAULT '[]',
  kcal_100       REAL,
  protein_100    REAL,
  fat_100        REAL,
  carb_100       REAL,
  fiber_100      REAL,
  sodium_100     REAL,
  confidence     TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  origin         TEXT NOT NULL CHECK (origin IN ('exact', 'estimated')),
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_record ON meal_items (record_id);

CREATE TABLE IF NOT EXISTS dish_calibrations (
  id            TEXT PRIMARY KEY,
  name_norm     TEXT NOT NULL UNIQUE,
  category      TEXT NOT NULL,
  kcal_100      REAL,
  protein_100   REAL,
  fat_100       REAL,
  carb_100      REAL,
  hits          INTEGER NOT NULL DEFAULT 1,
  corrected_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memory_facts (
  id               TEXT PRIMARY KEY,
  kind             TEXT NOT NULL CHECK (kind IN ('allergy', 'preference', 'habit', 'fact')),
  subject          TEXT NOT NULL,
  predicate        TEXT NOT NULL,
  value            TEXT NOT NULL,
  source_message_id TEXT REFERENCES messages (id) ON DELETE SET NULL,
  confidence       TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  created_at       TEXT NOT NULL,
  revoked_at       TEXT
);

CREATE TABLE IF NOT EXISTS meal_plans (
  id          TEXT PRIMARY KEY,
  local_date  TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('proposed', 'accepted', 'rejected', 'done')),
  payload_json TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outbox (
  id               TEXT PRIMARY KEY,
  client_msg_id    TEXT NOT NULL,
  conversation_id  TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  payload_json     TEXT NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('queued', 'parsing', 'done', 'dead')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  next_attempt_at  TEXT,
  last_error       TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_client ON outbox (conversation_id, client_msg_id);

CREATE TABLE IF NOT EXISTS model_usage (
  id               TEXT PRIMARY KEY,
  at               TEXT NOT NULL,
  provider         TEXT NOT NULL,
  model            TEXT NOT NULL,
  prompt_tokens    INTEGER,
  completion_tokens INTEGER,
  has_image        INTEGER NOT NULL DEFAULT 0 CHECK (has_image IN (0, 1)),
  turn_id          TEXT,
  client_msg_id    TEXT,
  status           TEXT NOT NULL CHECK (status IN ('ok', 'failed', 'interrupted')),
  estimated        INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_model_usage_at ON model_usage (at);

-- 原话只读：任何路径（含 AI tool call、导入）改不动已落库的用户原话
CREATE TRIGGER IF NOT EXISTS trg_messages_raw_readonly
BEFORE UPDATE OF raw_text ON messages
WHEN old.raw_text IS NOT new.raw_text
BEGIN
  SELECT RAISE(ABORT, 'messages.raw_text 只读：原话不可修改');
END;

CREATE TRIGGER IF NOT EXISTS trg_messages_no_delete
BEFORE DELETE ON messages
BEGIN
  SELECT RAISE(ABORT, 'messages 不可物理删除：走修订链');
END;

CREATE TABLE IF NOT EXISTS audit_log (
  id              TEXT PRIMARY KEY,
  actor           TEXT NOT NULL CHECK (actor IN ('user', 'agent', 'system')),
  action          TEXT NOT NULL,
  target_table    TEXT NOT NULL,
  target_id       TEXT,
  before_json     TEXT,
  after_json      TEXT,
  idempotency_key TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_idem ON audit_log (idempotency_key);
`;

/** 所有表的建表语句数量，供测试核对 schema 完整性 */
export const EXPECTED_TABLES = [
  'foods',
  'food_portions',
  'food_aliases',
  'meal_entries',
  'meal_templates',
  'template_items',
  'recipe_ingredients',
  'goals',
  'rule_events',
  'settings',
  'daily_goal',
  'batches',
  'conversations',
  'messages',
  'attachments',
  'agent_turns',
  'tool_calls',
  'meal_records',
  'meal_items',
  'dish_calibrations',
  'memory_facts',
  'meal_plans',
  'outbox',
  'model_usage',
  'audit_log',
] as const;
