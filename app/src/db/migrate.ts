import { SCHEMA_SQL, SCHEMA_V2_SQL, SCHEMA_V3_SQL, SCHEMA_VERSION } from './schema';
import { withTransaction, type Db } from './port';

export async function currentVersion(db: Db): Promise<number> {
  const raw = await db.scalar('PRAGMA user_version');
  const n = typeof raw === 'string' ? Number.parseInt(raw, 10) : Number(raw);
  return Number.isFinite(n) ? n : 0;
}

async function hasColumn(db: Db, table: string, column: string): Promise<boolean> {
  const rows = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return rows.some((row) => row.name === column);
}

async function migrateToV1(db: Db): Promise<void> {
  await db.exec(SCHEMA_SQL);
  await db.exec('PRAGMA user_version = 1');
}

async function migrateToV2(db: Db): Promise<void> {
  // 只有这条 ALTER 不是幂等的，先查列再决定；其余语句全带 IF NOT EXISTS
  if (!(await hasColumn(db, 'meal_entries', 'batch_id'))) {
    await db.exec('ALTER TABLE meal_entries ADD COLUMN batch_id TEXT');
  }
  await db.exec(SCHEMA_V2_SQL);
  await db.exec('PRAGMA user_version = 2');
}

async function migrateToV3(db: Db): Promise<void> {
  await db.exec(SCHEMA_V3_SQL);
  await db.exec('PRAGMA user_version = 3');
}

const STEPS: Record<number, (db: Db) => Promise<void>> = {
  0: migrateToV1,
  1: migrateToV2,
  2: migrateToV3,
};

/**
 * 只前进不后退；每步都在事务里且幂等——崩在任何位置都能重跑续上。
 * 中间态缺脚本（版本号未知）直接报错，不猜。
 */
export async function migrate(db: Db): Promise<number> {
  let version = await currentVersion(db);
  while (version < SCHEMA_VERSION) {
    const step = STEPS[version];
    if (!step) throw new Error(`缺少迁移脚本 v${version} -> v${version + 1}`);
    await withTransaction(db, () => step(db));
    version += 1;
  }
  return version;
}
