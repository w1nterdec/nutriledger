import { DatabaseSync } from 'node:sqlite';
import type { Db, SqlParams } from './port';

/**
 * 测试与流水线用的内存实现（node:sqlite，Node 22+ 内置）。
 * 只用于单测 / 种子构建验证，不进正式包数据路径。
 */
export function openMemoryDb(): Db {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  return {
    async exec(sql) {
      db.exec(sql);
    },
    async all<T = Record<string, unknown>>(sql: string, params: SqlParams = []) {
      return db.prepare(sql).all(...params) as T[];
    },
    async run(sql, params = []) {
      db.prepare(sql).run(...params);
    },
    async scalar(sql, params = []) {
      const row = db.prepare(sql).get(...params) as Record<string, unknown> | undefined;
      if (!row) return null;
      const value = Object.values(row)[0];
      return typeof value === 'number' || typeof value === 'string' ? value : null;
    },
    async close() {
      db.close();
    },
  };
}
