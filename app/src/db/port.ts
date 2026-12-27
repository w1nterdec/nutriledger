/**
 * 数据层端口：仓储只依赖这个接口，换插件只改适配器（@capacitor-community/sqlite 弃坑时的逃生口）。
 * 全部为异步，同步实现（如 node:sqlite 测试替身）包一层 Promise 即可。
 */
export type SqlParams = readonly (string | number | null)[];

export interface Db {
  /** 执行多语句脚本（DDL / PRAGMA） */
  exec(sql: string): Promise<void>;
  /** 查询多行 */
  all<T = Record<string, unknown>>(sql: string, params?: SqlParams): Promise<T[]>;
  /** 写入（INSERT / UPDATE / DELETE） */
  run(sql: string, params?: SqlParams): Promise<void>;
  /** 单值查询，如 PRAGMA user_version */
  scalar(sql: string, params?: SqlParams): Promise<string | number | null>;
  close(): Promise<void>;
}

export interface DbOpenOptions {
  database: string;
  /** 期望加密；口令缺失时降级为未加密并在返回值里标注 */
  encrypted: boolean;
  passphrase?: string;
}

/** 事务包装：多步写库要么全成要么全回滚，不留半入账 */
export async function withTransaction(db: Db, fn: () => Promise<void>): Promise<void> {
  await db.exec('BEGIN');
  try {
    await fn();
    await db.exec('COMMIT');
  } catch (error) {
    try {
      await db.exec('ROLLBACK');
    } catch {
      // 回滚失败时保留原始错误
    }
    throw error;
  }
}

/** 实际生效的加密状态；'unavailable' 必须在界面上明示，不宣称本地加密 */
export type DbEncryptionState = 'enabled' | 'unavailable';
