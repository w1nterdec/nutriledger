import { SCHEMA_SQL, SCHEMA_V2_SQL, SCHEMA_VERSION } from './schema';
import type { Db } from './port';

/**
 * 迁移纪律：只前进不后退，版本号存 PRAGMA user_version。
 * v1 为基线；后续每次 schema 变化新增 `MIGRATIONS[n]`，绝不改已发布的历史语句。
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

/** 幂等：已是最新版则什么都不做 */
export async function migrate(db: Db): Promise<number> {
  let version = await currentVersion(db);
  while (version < SCHEMA_VERSION) {
    const sql = MIGRATIONS[version];
    if (!sql) {
      throw new Error(`缺少迁移脚本 v${version} -> v${version + 1}`);
    }
    await db.exec(sql);
    version += 1;
    await db.exec(`PRAGMA user_version = ${version}`);
  }
  return version;
}
