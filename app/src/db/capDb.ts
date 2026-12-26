import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { SCHEMA_VERSION } from './schema';
import type { Db, DbEncryptionState, DbOpenOptions, SqlParams } from './port';

/**
 * 真机适配器（Capacitor + @capacitor-community/sqlite）。
 * 加密只在不缺口令时才启用；缺口令时按未加密打开并把状态标为 'unavailable'，
 * 界面不得声称「本地加密」——加密口令来自 Keystore 背书存储（M2 前未落地）。
 * 真机可行性未验证（本机无 adb 设备），见 app/README「未验证」。
 */
function wrap(conn: SQLiteDBConnection): Db {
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
  return { db: wrap(conn), encryption: canEncrypt ? 'enabled' : 'unavailable' };
}
