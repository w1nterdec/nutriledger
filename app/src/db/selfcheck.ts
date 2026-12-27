import type { Db, DbEncryptionState, DbOpenOptions } from './port';
import { migrate } from './migrate';

/**
 * 真机自检（数据层验收）：建库 / 迁移 / 写入 / 重开复读。
 * 三条纪律（P0）：
 * - 用独立数据库名，绝不碰主库连接，也不清 WebView 存储
 * - 只在用户点「跑一次」时执行，改口令不逐字重跑
 * - 每一步都 try/catch，失败如实显示，不抛异常给页面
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
}

export interface SelfCheckOptions {
  /** 自检专用库名，不要传主库 */
  database: string;
  encrypted: boolean;
  passphrase?: string;
}

const PROBE_PREFIX = 'selfcheck:';

export async function runSelfCheck(deps: SelfCheckDeps, options: SelfCheckOptions): Promise<CheckStep[]> {
  const steps: CheckStep[] = [];
  const push = (step: CheckStep): void => {
    steps.push(step);
  };

  const openOptions: DbOpenOptions = options.passphrase
    ? { database: options.database, encrypted: options.encrypted, passphrase: options.passphrase }
    : { database: options.database, encrypted: options.encrypted };

  let db: Db | null = null;
  let encryption: DbEncryptionState = 'unavailable';

  try {
    const opened = await deps.open(openOptions);
    db = opened.db;
    encryption = opened.encryption;
    push({
      id: 'open',
      label: '打开自检库（独立于主库）',
      status: 'pass',
      detail:
        encryption === 'enabled'
          ? '已用口令加密打开'
          : '以未加密方式打开（无口令/安全存储未落地，界面上不得声称加密）',
    });
  } catch (error) {
    push({ id: 'open', label: '打开自检库', status: 'fail', detail: String(error) });
    return steps;
  }

  try {
    const version = await migrate(db);
    push({ id: 'migrate', label: `迁移到 schema v${version}`, status: 'pass', detail: `user_version = ${version}` });
  } catch (error) {
    push({ id: 'migrate', label: '执行迁移', status: 'fail', detail: String(error) });
    await safeClose(db);
    return steps;
  }

  const probeId = `${PROBE_PREFIX}${Date.now()}`;
  try {
    await db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [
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
      detail: `库内自检记录 ${before} 条（每跑一次 +1，说明写进去了）`,
    });
  } catch (error) {
    push({ id: 'read', label: '读回探针', status: 'fail', detail: String(error) });
  }

  await safeClose(db);
  db = null;

  try {
    const reopened = await deps.open(openOptions);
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

  await safeClose(db);

  const failed = steps.filter((s) => s.status === 'fail').length;
  push({
    id: 'summary',
    label: failed === 0 ? '全部通过' : `${failed} 项未通过`,
    status: failed === 0 ? 'pass' : 'fail',
    detail:
      encryption === 'enabled'
        ? '加密已开：可在电脑侧 adb 取库文件用 sqlite3 打开复核（应报 not a database）。'
        : '加密「库文件用普通 sqlite3 打不开」一项仍需在电脑侧用 adb 取库文件复核；应用内只能报加密开关状态。',
  });

  return steps;
}

async function countProbes(db: Db): Promise<number> {
  const value = await db.scalar("SELECT COUNT(*) FROM settings WHERE key LIKE 'selfcheck:%'");
  const n = typeof value === 'string' ? Number.parseInt(value, 10) : Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function safeClose(db: Db | null): Promise<void> {
  if (!db) return;
  try {
    await db.close();
  } catch {
    // 关不掉也不影响结论
  }
}
