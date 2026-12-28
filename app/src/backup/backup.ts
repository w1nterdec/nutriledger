/**
 * 备份：加密导出 + 整库替换恢复（v1 口径）。
 * 格式：{ v, kdf:{name,iterations,salt}, iv, ciphertext } —— 头部字段进 AAD，防篡改。
 * 安全约束（P0）：列名白名单、KDF 迭代上下限、文件大小上限、导入前自动备份。
 */
import type { Db } from '../db/port';
import { withTransaction } from '../db/port';
import { SCHEMA_VERSION } from '../db/schema';

export interface BackupHeader {
  v: 1;
  kdf: { name: 'PBKDF2-SHA256'; iterations: number; salt: string };
  iv: string;
}

export interface BackupEnvelope extends BackupHeader {
  ciphertext: string;
}

export const KDF_MIN_ITERATIONS = 210_000;
/** 上限：防止有人用极高迭代把导入拖死 */
export const KDF_MAX_ITERATIONS = 2_000_000;
/** 备份文件大小上限（字节） */
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

const TABLES = [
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

/** 每张表允许导入的列：白名单，防止备份文件塞进未知列或表达式 */
export const ALLOWED_COLUMNS: Record<string, readonly string[]> = {
  foods: [
    'id',
    'name',
    'name_norm',
    'category',
    'source',
    'source_ref',
    'state',
    'basis',
    'edible_pct',
    'kcal_100',
    'protein_100',
    'fat_100',
    'carb_100',
    'fiber_100',
    'sodium_100',
    'calcium_100',
    'iron_100',
    'added_sugar_100',
    'quality_flags',
    'license_note',
    'fetched_at',
    'user_modified',
    'archived',
    'pinned',
    'created_at',
    'updated_at',
  ],
  food_portions: ['id', 'food_id', 'label', 'grams', 'is_default', 'source', 'created_at'],
  food_aliases: ['id', 'food_id', 'alias', 'alias_norm', 'kind', 'created_at'],
  meal_entries: [
    'id',
    'local_date',
    'meal_type',
    'eaten_at',
    'food_id',
    'food_name_snapshot',
    'category_snapshot',
    'source_snapshot',
    'grams',
    'snap_kcal_100',
    'snap_protein_100',
    'snap_fat_100',
    'snap_carb_100',
    'snap_fiber_100',
    'snap_sodium_100',
    'snap_calcium_100',
    'snap_iron_100',
    'snap_added_sugar_100',
    'origin',
    'confidence',
    'source_ref',
    'assumption_json',
    'note',
    'deleted_at',
    'batch_id',
    'created_at',
    'updated_at',
  ],
  meal_templates: ['id', 'name', 'kind', 'default_meal', 'pinned', 'use_count', 'last_used_at', 'created_at', 'updated_at'],
  template_items: ['id', 'template_id', 'food_id', 'name', 'grams', 'position'],
  recipe_ingredients: ['id', 'food_id', 'ingredient_id', 'name', 'grams', 'oil_level', 'position'],
  goals: [
    'id',
    'effective_from',
    'kcal',
    'kcal_low',
    'kcal_high',
    'protein_g',
    'fat_g',
    'carb_g',
    'fiber_g',
    'sodium_mg',
    'calcium_mg',
    'iron_mg',
    'basis_json',
    'created_at',
  ],
  rule_events: ['id', 'local_date', 'rule_code', 'severity', 'payload_json', 'dismissed_at', 'created_at'],
  settings: ['key', 'value', 'updated_at'],
  daily_goal: [
    'local_date',
    'goal_id',
    'kcal',
    'kcal_low',
    'kcal_high',
    'protein_g',
    'fat_g',
    'carb_g',
    'fiber_g',
    'sodium_mg',
    'calcium_mg',
    'iron_mg',
    'formula_ver',
    'basis_json',
    'created_at',
  ],
  batches: ['batch_id', 'item_count', 'created_at'],
  conversations: ['id', 'title', 'created_at', 'updated_at', 'archived'],
  messages: ['id', 'conversation_id', 'role', 'kind', 'raw_text', 'client_msg_id', 'turn_id', 'created_at'],
  attachments: ['id', 'message_id', 'kind', 'path', 'bytes', 'mime', 'exif_stripped', 'created_at'],
  agent_turns: ['id', 'conversation_id', 'message_id', 'input_kinds', 'model', 'prompt_tokens', 'completion_tokens', 'latency_ms', 'created_at'],
  tool_calls: ['id', 'turn_id', 'call_index', 'tool', 'args_json', 'status', 'result_json', 'error_code', 'idempotency_key', 'created_at'],
  meal_records: ['id', 'local_date', 'meal_type', 'source_message_id', 'source_conversation_id', 'confidence', 'basis', 'source_text', 'note', 'created_at', 'updated_at', 'deleted_at'],
  meal_items: ['id', 'record_id', 'food_id', 'name_snapshot', 'grams', 'categories', 'kcal_100', 'protein_100', 'fat_100', 'carb_100', 'fiber_100', 'sodium_100', 'confidence', 'origin', 'created_at'],
  dish_calibrations: ['id', 'name_norm', 'category', 'kcal_100', 'protein_100', 'fat_100', 'carb_100', 'hits', 'corrected_at'],
  memory_facts: ['id', 'kind', 'subject', 'predicate', 'value', 'source_message_id', 'confidence', 'created_at', 'revoked_at'],
  meal_plans: ['id', 'local_date', 'status', 'payload_json', 'created_at', 'updated_at'],
  outbox: ['id', 'client_msg_id', 'conversation_id', 'payload_json', 'status', 'attempts', 'next_attempt_at', 'last_error', 'created_at', 'updated_at'],
  audit_log: ['id', 'actor', 'action', 'target_table', 'target_id', 'before_json', 'after_json', 'idempotency_key', 'created_at'],
  model_usage: ['id', 'at', 'provider', 'model', 'prompt_tokens', 'completion_tokens', 'has_image', 'turn_id', 'client_msg_id', 'status', 'estimated'],
};

export async function dumpTables(
  db: Db,
  options: { includeAiSettings?: boolean } = {},
): Promise<Record<string, Record<string, unknown>[]>> {
  const { includeAiSettings = false } = options;
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of TABLES) {
    const rows = await db.all<Record<string, unknown>>(`SELECT * FROM ${table}`);
    out[table] =
      table === 'settings' && !includeAiSettings
        ? rows.filter((row) => !(typeof row.key === 'string' && row.key.startsWith('ai.')))
        : rows;
  }
  return out;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const headerBytes = (header: BackupHeader): Uint8Array => enc.encode(JSON.stringify(header));

export async function encryptBackup(
  payload: unknown,
  passphrase: string,
  iterations = KDF_MIN_ITERATIONS,
): Promise<BackupEnvelope> {
  if (passphrase.length < 8) throw new Error('备份口令至少 8 位');
  if (iterations < KDF_MIN_ITERATIONS || iterations > KDF_MAX_ITERATIONS) {
    throw new Error('KDF 迭代次数超出允许范围');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, iterations);
  const header: BackupHeader = {
    v: 1,
    kdf: { name: 'PBKDF2-SHA256', iterations, salt: toB64(salt) },
    iv: toB64(iv),
  };
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: headerBytes(header) as unknown as BufferSource },
    key,
    enc.encode(JSON.stringify(payload)),
  );
  return { ...header, ciphertext: toB64(ciphertext) };
}

export async function decryptBackup(envelope: BackupEnvelope, passphrase: string): Promise<unknown> {
  if (envelope.v !== 1) throw new Error('备份版本不支持');
  if (envelope.kdf?.name !== 'PBKDF2-SHA256') throw new Error('不支持的 KDF');
  const iterations = envelope.kdf.iterations;
  if (!Number.isInteger(iterations) || iterations < KDF_MIN_ITERATIONS) {
    // 拒绝降级：迭代次数被调低的一律当不可信
    throw new Error(`KDF 迭代次数低于下限（${iterations}）`);
  }
  if (iterations > KDF_MAX_ITERATIONS) throw new Error('KDF 迭代次数超出上限');
  if (envelope.ciphertext.length > MAX_BACKUP_BYTES * 2) throw new Error('备份文件过大');
  const rawBytes = fromB64(envelope.ciphertext);
  if (rawBytes.length > MAX_BACKUP_BYTES) throw new Error('备份文件过大');

  const salt = fromB64(envelope.kdf.salt);
  const iv = fromB64(envelope.iv);
  const key = await deriveKey(passphrase, salt, iterations);
  const header: BackupHeader = { v: envelope.v, kdf: envelope.kdf, iv: envelope.iv };
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource, additionalData: headerBytes(header) as unknown as BufferSource },
      key,
      fromB64(envelope.ciphertext) as unknown as BufferSource,
    );
  } catch {
    throw new Error('口令不对或备份已损坏');
  }
  return JSON.parse(dec.decode(plain));
}

export interface BackupManifest {
  app: string;
  format: number;
  schemaVersion: number;
  appVersion: string;
  seedVersion: string | null;
  createdAt: string;
}

export interface BackupPayload {
  manifest: BackupManifest;
  tables: Record<string, Record<string, unknown>[]>;
}

export const BACKUP_FORMAT = 2;
/** 仍然可导入的历史格式 */
export const LEGACY_BACKUP_FORMATS: readonly number[] = [1];

export async function buildManifest(db: Db, appVersion: string): Promise<BackupManifest> {
  const rows = await db.all<{ value: string }>("SELECT value FROM settings WHERE key = 'seed.version'");
  return {
    app: 'nutriledger',
    format: BACKUP_FORMAT,
    schemaVersion: SCHEMA_VERSION,
    appVersion,
    seedVersion: rows[0]?.value ?? null,
    createdAt: new Date().toISOString(),
  };
}

/** 导入前校验清单：格式受支持、schema 不新于当前；旧 schema 与种子版本差异只提示 */
export function validatePayload(
  payload: unknown,
  current: { schemaVersion: number; seedVersion: string | null },
): { ok: true; manifest: BackupManifest; tables: Record<string, Record<string, unknown>[]>; warnings: string[] } | { ok: false; reason: string } {
  if (!payload || typeof payload !== 'object') return { ok: false, reason: '备份内容不是对象' };
  const candidate = payload as Partial<BackupPayload>;
  const manifest = candidate.manifest;
  if (!manifest || typeof manifest !== 'object') return { ok: false, reason: '备份缺少清单' };
  if (manifest.app !== 'nutriledger') return { ok: false, reason: '不是本应用的备份' };
  if (manifest.format !== BACKUP_FORMAT && !LEGACY_BACKUP_FORMATS.includes(manifest.format)) {
    return { ok: false, reason: `备份格式版本不支持（${manifest.format}）` };
  }
  if (manifest.schemaVersion > current.schemaVersion) {
    return { ok: false, reason: `备份 schema 版本比当前新（备份 ${manifest.schemaVersion}，当前 ${current.schemaVersion}）` };
  }
  if (!candidate.tables || typeof candidate.tables !== 'object') return { ok: false, reason: '备份缺少数据表' };
  const warnings: string[] = [];
  if (manifest.schemaVersion < current.schemaVersion) {
    warnings.push(`备份 schema 较旧（v${manifest.schemaVersion} → v${current.schemaVersion}），v3 新增的对话/工具/审计表会为空`);
  }
  if ((manifest.seedVersion ?? null) !== current.seedVersion) {
    warnings.push(`种子库版本不同（备份 ${manifest.seedVersion ?? '无'}，当前 ${current.seedVersion ?? '无'}），食物数值可能对不上`);
  }
  return { ok: true, manifest, tables: candidate.tables, warnings };
}

export interface PreviewRow {
  table: string;
  rows: number;
}

/** 备份里的 AI 配置一律不导入：端点与同意必须由本机重新确认 */
export function findAiSettingsRows(data: Record<string, Record<string, unknown>[]>): string[] {
  const rows = data.settings ?? [];
  return rows
    .filter((row) => typeof row.key === 'string' && row.key.startsWith('ai.'))
    .map((row) => row.key as string);
}

/** 备份里的 AI 配置一律不导入：端点与同意必须由本机重新确认 */
function stripAiSettings(data: Record<string, Record<string, unknown>[]>): Record<string, Record<string, unknown>[]> {
  const settings = data.settings ?? [];
  return {
    ...data,
    settings: settings.filter((row) => !(typeof row.key === 'string' && row.key.startsWith('ai.'))),
  };
}

export function previewTables(data: Record<string, Record<string, unknown>[]>): PreviewRow[] {
  const preview: PreviewRow[] = [];
  for (const table of TABLES) {
    const rows = data[table];
    if (!rows) continue;
    if (!Array.isArray(rows)) throw new Error(`备份里 ${table} 不是数组`);
    for (const row of rows) {
      const cols = Object.keys(row);
      const allowed = ALLOWED_COLUMNS[table] ?? [];
      const bad = cols.filter((c) => !allowed.includes(c));
      if (bad.length > 0) throw new Error(`备份里 ${table} 含未知字段：${bad.join(', ')}`);
    }
    preview.push({ table, rows: rows.length });
  }
  return preview;
}

/** 整库替换：先删后插，整个过程在一个事务里，失败则回滚不留半截数据 */
export async function restoreTables(
  db: Db,
  data: Record<string, Record<string, unknown>[]>,
  options: { sanitizeAi?: boolean; requireAllTables?: boolean; schemaGap?: boolean } = {},
): Promise<number> {
  const { sanitizeAi = true, requireAllTables = true, schemaGap = false } = options;
  const missing = TABLES.filter((table) => !Array.isArray(data[table]));
  if (missing.length > 0) {
    if (schemaGap) {
      // 旧 schema 备份：缺的是新版本才有的表，按空表处理
      for (const table of missing) (data as Record<string, unknown>)[table] = [];
    } else if (requireAllTables) {
      throw new Error(`备份缺少整表：${missing.join('、')}（拒绝清空缺失的表）`);
    }
  }
  const payload = sanitizeAi ? stripAiSettings(data) : data;
  previewTables(payload);
  let count = 0;
  await withTransaction(db, async () => {
    for (const table of [...TABLES].reverse()) {
      await db.run(`DELETE FROM ${table}`);
    }
    for (const table of TABLES) {
      const rows = payload[table] ?? [];
      for (const row of rows) {
        const cols = Object.keys(row);
        if (cols.length === 0) continue;
        const placeholders = cols.map(() => '?').join(', ');
        await db.run(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
          cols.map((c) => row[c] as string | number | null),
        );
        count += 1;
      }
    }
  });
  return count;
}

/** 导入前的自动备份：返回可撤销用的快照（同一进程内有效） */
export async function snapshotForUndo(db: Db): Promise<Record<string, Record<string, unknown>[]>> {
  // 快照必须原样：连 ai.* 一起带走，撤销才谈得上「回到导入前」
  return dumpTables(db, { includeAiSettings: true });
}

export async function undoRestore(
  db: Db,
  snapshot: Record<string, Record<string, unknown>[]>,
): Promise<number> {
  // 撤销要原样回到导入前，连 AI 设置一起还
  return restoreTables(db, snapshot, { sanitizeAi: false });
}
