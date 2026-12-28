/**
 * 生成 v0.7 迁移夹具（P1-5）：schema v2 的脱敏样本库，含记录/原话/设置/待处理队列。
 * 运行：pnpm exec tsx scripts/make-v07-fixture.ts
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { openMemoryDb } from '../src/db/memoryDb';
import { SCHEMA_SQL, SCHEMA_V2_SQL, EXPECTED_TABLES } from '../src/db/schema';
const V3_TABLES = ['conversations','messages','attachments','agent_turns','tool_calls','meal_records','meal_items','dish_calibrations','memory_facts','meal_plans','outbox','model_usage','audit_log'];

async function dumpV2(db: Awaited<ReturnType<typeof openMemoryDb>>): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of EXPECTED_TABLES) {
    if (V3_TABLES.includes(table)) continue;
    out[table] = await db.all(`SELECT * FROM ${table}`);
  }
  return out;
}

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, '../tests/fixtures/v07-backup.json');

async function main() {
  const db = await openMemoryDb();
  await db.exec(SCHEMA_SQL);
  await db.exec('ALTER TABLE meal_entries ADD COLUMN batch_id TEXT');
  await db.exec(SCHEMA_V2_SQL);

  // 两条 v0.x 餐次记录（旧结构）
  await db.run(
    `INSERT INTO meal_entries
       (id, local_date, meal_type, food_id, food_name_snapshot, category_snapshot, source_snapshot,
        grams, snap_kcal_100, snap_protein_100, snap_fat_100, snap_carb_100,
        origin, eaten_at, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, 'custom', ?, ?, NULL, NULL, NULL, 'exact', ?, ?, ?)`,
    ['e1', '2026-12-26', 'lunch', '牛肉面', 'grain_potato', 400, 130, '2026-12-26T12:00:00Z', '2026-12-26T12:00:00Z', '2026-12-26T12:00:00Z'],
  );
  await db.run(
    `INSERT INTO meal_entries
       (id, local_date, meal_type, food_id, food_name_snapshot, category_snapshot, source_snapshot,
        grams, snap_kcal_100, snap_protein_100, snap_fat_100, snap_carb_100,
        origin, eaten_at, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?, 'custom', ?, ?, NULL, NULL, NULL, 'estimated', ?, ?, ?)`,
    ['e2', '2026-12-26', 'dinner', '菠菜', 'vegetable', 200, 24, '2026-12-26T19:00:00Z', '2026-12-26T19:00:00Z', '2026-12-26T19:00:00Z'],
  );
  await db.run("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('ai.endpoint', 'https://v0.example.com/v1', '2026-12-26T01:00:00Z')");
  await db.run("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('theme', 'white', '2026-12-26T01:00:00Z')");
  await db.run("INSERT INTO batches (batch_id, item_count, created_at) VALUES ('b1', 1, '2026-12-26T12:00:00Z')");

  const tables = await dumpV2(db);
  const manifest = {
    app: 'nutriledger',
    format: 1,
    schemaVersion: 2,
    seedVersion: null,
    exportedAt: '2026-12-27T00:00:00.000Z',
    appVersion: '0.7.0',
  };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ manifest, tables }, null, 2), 'utf8');
  console.log(`已写 ${out}：meal_entries=${tables.meal_entries.length} settings=${tables.settings.length}`);
  await db.close();
}

await main();
