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

/** 事务深度：嵌套时用 SAVEPOINT，避免内层 COMMIT 提前结束外层事务 */
const depth = new WeakMap<Db, number>();

/** 事务包装：多步写库要么全成要么全回滚；支持嵌套（SAVEPOINT） */
export async function withTransaction(db: Db, fn: () => Promise<void>): Promise<void> {
  const level = depth.get(db) ?? 0;
  const savepoint = `sp_${level}`;
  try {
    await db.exec(level === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
  } catch (error) {
    throw error;
  }
  depth.set(db, level + 1);
  try {
    await fn();
    await db.exec(level === 0 ? 'COMMIT' : `RELEASE ${savepoint}`);
  } catch (error) {
    try {
      await db.exec(level === 0 ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}`);
    } catch {
      // 回滚失败时保留原始错误
    }
    throw error;
  } finally {
    depth.set(db, level);
  }
}

/** 实际生效的加密状态；'unavailable' 必须在界面上明示，不宣称本地加密 */
export type DbEncryptionState = 'enabled' | 'unavailable';
