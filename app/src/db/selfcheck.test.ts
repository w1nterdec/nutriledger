import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { runSelfCheck, type SelfCheckDeps } from './selfcheck';
import type { Db } from './port';

/** 用内存库当替身：验证自检流程本身（真机行为仍算未验证） */
function depsOver(shared: Db, cleared: { n: number }): SelfCheckDeps {
  return {
    open: async () => ({ db: shared, encryption: 'unavailable' }),
    clearWebStorage: async () => {
      cleared.n += 1;
    },
  };
}

describe('数据自检流程', () => {
  it('建库、写入、清 WebView 存储、重开都能读到数据', async () => {
    const cleared = { n: 0 };
    // 内存替身：close() 置空，模拟「同一份落盘数据被重新打开」
    const shared = openMemoryDb();
    const persistent: Db = { ...shared, close: async () => undefined };
    const steps = await runSelfCheck(depsOver(persistent, cleared), {
      database: 'nutriledger',
      encrypted: false,
    });

    const byId = new Map(steps.map((s) => [s.id, s]));
    expect(byId.get('open')?.status).toBe('pass');
    expect(byId.get('migrate')?.status).toBe('pass');
    expect(byId.get('write')?.status).toBe('pass');
    expect(byId.get('read')?.status).toBe('pass');
    expect(byId.get('webcache')?.status).toBe('pass');
    expect(byId.get('reopen')?.status).toBe('pass');
    expect(byId.get('summary')?.status).toBe('pass');
    expect(cleared.n).toBe(1);
  });

  it('打开失败时立即返回并标 fail，不继续跑后续步骤', async () => {
    const steps = await runSelfCheck(
      {
        open: async () => {
          throw new Error('建库失败');
        },
        clearWebStorage: async () => undefined,
      },
      { database: 'x', encrypted: false },
    );
    expect(steps).toHaveLength(1);
    expect(steps[0]?.status).toBe('fail');
  });

  it('重开读不到数据时判 fail（数据没落盘）', async () => {
    let opens = 0;
    const db = openMemoryDb();
    const steps = await runSelfCheck(
      {
        open: async () => {
          opens += 1;
          // 第二次打开给一个全新的空库，模拟「没落盘」
          return { db: opens === 1 ? db : openMemoryDb(), encryption: 'unavailable' };
        },
        clearWebStorage: async () => undefined,
      },
      { database: 'x', encrypted: false },
    );
    const reopen = steps.find((s) => s.id === 'reopen');
    expect(reopen?.status).toBe('fail');
    expect(steps.find((s) => s.id === 'summary')?.status).toBe('fail');
  });
});
