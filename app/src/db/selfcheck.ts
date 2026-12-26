import type { Db, DbEncryptionState, DbOpenOptions } from './port';
import { migrate } from './migrate';

/**
 * 真机自检（第 1 步验收门）：把「建库 / 落盘 / 加密状态 / 清 WebView 存储不影响数据」
 * 四件事变成屏幕上可读的结果，不需要拉 adb 也知道过没过。
 */
export type StepStatus = 'pass' | 'fail' | 'info';

export interface CheckStep {
  id: string;
  label: string;
  status: StepStatus;
  detail: string;
}

export interface SelfCheckDeps {
  open(options: DbOpenOptions): Promise<{ db: Db; encryption: DbEncryptionState }>;
  /** 清 WebView 侧存储（localStorage / sessionStorage / Cache Storage） */
  clearWebStorage(): Promise<void>;
}

export interface SelfCheckOptions {
  database: string;
  encrypted: boolean;
  passphrase?: string;
}

const PROBE_PREFIX = 'selfcheck:';

export async function runSelfCheck(
  deps: SelfCheckDeps,
  options: SelfCheckOptions,
): Promise<CheckStep[]> {
  const steps: CheckStep[] = [];
  const push = (step: CheckStep): void => {
    steps.push(step);
  };

  let db: Db | null = null;
  const dbOptions: DbOpenOptions = options.passphrase
    ? { database: options.database, encrypted: options.encrypted, passphrase: options.passphrase }
    : { database: options.database, encrypted: options.encrypted };

  try {
    const opened = await deps.open(dbOptions);
    db = opened.db;
    push({
      id: 'open',
      label: '打开数据库',
      status: 'pass',
      detail:
        opened.encryption === 'enabled'
          ? '已用口令加密打开'
          : '以未加密方式打开（无口令/安全存储未落地，界面上不得声称加密）',
    });
  } catch (error) {
    push({ id: 'open', label: '打开数据库', status: 'fail', detail: String(error) });
    return steps;
  }

  try {
    const version = await migrate(db);
    push({ id: 'migrate', label: `迁移到 schema v${version}`, status: 'pass', detail: `user_version = ${version}` });
  } catch (error) {
    push({ id: 'migrate', label: '执行迁移', status: 'fail', detail: String(error) });
    await db.close();
    return steps;
  }

  const probeId = `${PROBE_PREFIX}${Date.now()}`;
  try {
    await db.run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [
      probeId,
      'ok',
      new Date().toISOString(),
    ]);
    push({ id: 'write', label: '写入一条探针记录', status: 'pass', detail: probeId });
  } catch (error) {
    push({ id: 'write', label: '写入探针记录', status: 'fail', detail: String(error) });
  }

  try {
    const before = await countProbes(db);
    push({
      id: 'read',
      label: '读回探针',
      status: before > 0 ? 'pass' : 'fail',
      detail: `库内自检记录 ${before} 条（重启一次会 +1，说明数据落盘）`,
    });
  } catch (error) {
    push({ id: 'read', label: '读回探针', status: 'fail', detail: String(error) });
  }

  try {
    await deps.clearWebStorage();
    const after = await countProbes(db);
    push({
      id: 'webcache',
      label: '清空 WebView 存储后再读',
      status: after > 0 ? 'pass' : 'fail',
      detail: after > 0 ? `仍有 ${after} 条：数据不依赖 WebView 缓存` : '清缓存后数据丢失，数据层不可靠',
    });
  } catch (error) {
    push({ id: 'webcache', label: '清空 WebView 存储后再读', status: 'fail', detail: String(error) });
  }

  try {
    await db.close();
    db = null;
  } catch {
    // 关闭失败不阻断后续重开
  }

  try {
    const reopened = await deps.open(dbOptions);
    db = reopened.db;
    const count = await countProbes(db);
    push({
      id: 'reopen',
      label: '关闭并重新打开',
      status: count > 0 ? 'pass' : 'fail',
      detail: count > 0 ? `重开后仍读到 ${count} 条` : '重开后读不到数据',
    });
  } catch (error) {
    push({ id: 'reopen', label: '关闭并重新打开', status: 'fail', detail: String(error) });
  }

  if (db) {
    try {
      await db.close();
    } catch {
      // 忽略
    }
  }

  const failed = steps.filter((s) => s.status === 'fail').length;
  push({
    id: 'summary',
    label: failed === 0 ? '全部通过' : `${failed} 项未通过`,
    status: failed === 0 ? 'pass' : 'fail',
    detail:
      '加密「库文件用普通 sqlite3 打不开」一项仍需在电脑侧用 adb 取库文件复核，应用内只能报加密开关状态。',
  });

  return steps;
}

async function countProbes(db: Db): Promise<number> {
  const value = await db.scalar("SELECT COUNT(*) FROM settings WHERE key LIKE 'selfcheck:%'");
  const n = typeof value === 'string' ? Number.parseInt(value, 10) : Number(value);
  return Number.isFinite(n) ? n : 0;
}
