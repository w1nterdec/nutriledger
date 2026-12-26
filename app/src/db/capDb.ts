import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { Database as SqlJsDatabase, SqlJsStatic } from 'sql.js';
import { SCHEMA_VERSION } from './schema';
import type { Db, DbEncryptionState, DbOpenOptions, SqlParams } from './port';

/**
 * 适配器：
 * - 真机：@capacitor-community/sqlite（原生）。加密只在不缺口令时启用；缺口令按未加密打开并把
 *   状态标 'unavailable'，界面不得声称「本地加密」（口令来自 Keystore 背书存储，T0.4 未落地）。
 * - Web 预览/自动化：sql.js（wasm），落 localStorage —— **不承诺持久**，只用于开发与 E2E。
 */
function wrapNative(conn: SQLiteDBConnection): Db {
  return {
    async exec(sql) {
      await conn.execute(sql, false);
    },
    async all<T = Record<string, unknown>>(sql: string, params: SqlParams = []) {
      const res = await conn.query(sql, [...params], false);
      return (res.values ?? []) as T[];
    },
    async run(sql, params = []) {
      await conn.run(sql, [...params], false);
    },
    async scalar(sql, params = []) {
      const rows = await conn.query(sql, [...params], false);
      const first = (rows.values ?? [])[0] as Record<string, unknown> | undefined;
      if (!first) return null;
      const value = Object.values(first)[0];
      return typeof value === 'number' || typeof value === 'string' ? value : null;
    },
    async close() {
      await conn.close();
    },
  };
}

export async function openDeviceDb(
  options: DbOpenOptions,
): Promise<{ db: Db; encryption: DbEncryptionState }> {
  const canEncrypt = options.encrypted && typeof options.passphrase === 'string' && options.passphrase.length > 0;
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  const conn = await sqlite.createConnection(
    options.database,
    canEncrypt,
    canEncrypt ? 'encryption' : 'no-encryption',
    SCHEMA_VERSION,
    false,
  );
  await conn.open();
  return { db: wrapNative(conn), encryption: canEncrypt ? 'enabled' : 'unavailable' };
}

let sqlJs: SqlJsStatic | null = null;

async function loadSqlJs(): Promise<SqlJsStatic> {
  if (sqlJs) return sqlJs;
  const initSqlJs = (await import('sql.js')).default;
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  sqlJs = await initSqlJs({ locateFile: (file: string) => `${base}assets/${file}` });
  return sqlJs;
}

export async function openWebDb(
  options: DbOpenOptions,
): Promise<{ db: Db; encryption: DbEncryptionState }> {
  const SQL = await loadSqlJs();
  const storageKey = `nutriledger:${options.database}`;
  const saved = localStorage.getItem(storageKey);
  const db: SqlJsDatabase = saved
    ? new SQL.Database(new Uint8Array(JSON.parse(saved) as number[]))
    : new SQL.Database();

  const persist = (): void => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(Array.from(db.export())));
    } catch {
      // 预览模式写不进去也不阻断
    }
  };

  const query = <T,>(sql: string, params: SqlParams = []): T[] => {
    const stmt = db.prepare(sql);
    try {
      if (params.length > 0) stmt.bind([...params] as never);
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      return rows;
    } finally {
      stmt.free();
    }
  };

  const wrapper: Db = {
    async exec(sql) {
      db.run(sql);
      persist();
    },
    async all<T = Record<string, unknown>>(sql: string, params: SqlParams = []) {
      return query<T>(sql, params);
    },
    async run(sql, params = []) {
      if (params.length === 0) db.run(sql);
      else db.run(sql, [...params] as never);
      persist();
    },
    async scalar(sql, params = []) {
      const rows = query<Record<string, unknown>>(sql, params);
      if (rows.length === 0) return null;
      const value = Object.values(rows[0] ?? {})[0];
      return typeof value === 'number' || typeof value === 'string' ? value : null;
    },
    async close() {
      persist();
      db.close();
    },
  };

  return { db: wrapper, encryption: 'unavailable' };
}
