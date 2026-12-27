import { SCHEMA_SQL, SCHEMA_V2_SQL, SCHEMA_VERSION } from './schema';
import { withTransaction, type Db } from './port';

/**
 * 历史脚本留档（仅参考）：migrate 已改为分步幂等执行，不再整段跑这里。
 */
export const MIGRATIONS: readonly string[] = [
  /* v0 -> v1 */ SCHEMA_SQL,
  /* v1 -> v2 */ SCHEMA_V2_SQL,
];

export async function currentVersion(db: Db): Promise<number> {
  const raw = await db.scalar('PRAGMA user_version');
  const n = typeof raw === 'string' ? Number.parseInt(raw, 10) : Number(raw);
  return Number.isFinite(n) ? n : 0;
}

async function hasColumn(db: Db, table: string, column: string): Promise<boolean> {
  const rows = await db.all<{ name: string }>(`PRAGMA table_info(${table})`);
  return rows.some((row) => row.name === column);
}

export async function migrate(db: Db): Promise<number> {
  let version = await currentVersion(db);
  if (version >= SCHEMA_VERSION) return version;

  if (version === 0) {
    await withTransaction(db, async () => {
      await db.exec(SCHEMA_SQL);
      await db.exec('PRAGMA user_version = 1');
    });
    version = 1;
  }

  // 崩在 v1 之后也能从 v1 续跑：v2 的每条语句都幂等
  while (version < SCHEMA_VERSION) {
    if (version !== 1) {
      throw new Error(`库版本无法续跑（v${version}）`);
    }
    await withTransaction(db, async () => {
      if (!(await hasColumn(db, 'meal_entries', 'batch_id'))) {
        await db.exec('ALTER TABLE meal_entries ADD COLUMN batch_id TEXT');
      }
      await db.exec(SCHEMA_V2_SQL);
      await db.exec('PRAGMA user_version = 2');
    });
    version = 2;
  }
  return version;
}
