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
  // 外键保护按连接保证，不依赖建库时写过的那一次
  await conn.execute('PRAGMA foreign_keys = ON', false);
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

const IDB_NAME = 'nutriledger-preview';
const IDB_STORE = 'dbs';

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(IDB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet(key: string): Promise<Uint8Array | null> {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readonly');
    const request = tx.objectStore(IDB_STORE).get(key);
    request.onsuccess = () => resolve((request.result as Uint8Array | undefined) ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function idbPut(key: string, value: Uint8Array): Promise<void> {
  const idb = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearWebDbStorage(database: string): Promise<void> {
  const key = `nutriledger:${database}`;
  try {
    const idb = await openIdb();
    await new Promise<void>((resolve) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // 预览模式清不掉也不阻断
  }
  try {
    localStorage.removeItem(key);
  } catch {
    // 忽略
  }
}

export async function openWebDb(
  options: DbOpenOptions,
): Promise<{ db: Db; encryption: DbEncryptionState }> {
  const SQL = await loadSqlJs();
  const storageKey = `nutriledger:${options.database}`;

  // 预览持久化走 IndexedDB：localStorage 只有约 5 MB，种子库一灌就写爆，之前会静默丢数据
  let saved: Uint8Array | null = null;
  try {
    saved = await idbGet(storageKey);
  } catch {
    saved = null;
  }
  if (!saved) {
    const legacy = localStorage.getItem(storageKey);
    if (legacy) {
      try {
        saved = new Uint8Array(JSON.parse(legacy) as number[]);
        localStorage.removeItem(storageKey);
      } catch {
        saved = null;
      }
    }
  }

  const db: SqlJsDatabase = saved ? new SQL.Database(saved) : new SQL.Database();
  db.run('PRAGMA foreign_keys = ON');

  let queue: Promise<void> = Promise.resolve();
  const persist = (): void => {
    queue = queue.then(() => idbPut(storageKey, db.export())).catch(() => undefined);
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
      await queue;
      try {
        await idbPut(storageKey, db.export());
      } catch {
        // 预览模式写不进去也不阻断
      }
      db.close();
    },
  };

  return { db: wrapper, encryption: 'unavailable' };
}
