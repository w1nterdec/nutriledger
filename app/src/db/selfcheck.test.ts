import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { runSelfCheck, type SelfCheckDeps } from './selfcheck';
import type { Db } from './port';

/** 内存库替身：验证自检流程本身（真机行为仍算未验证） */
function depsOver(open: () => Db): SelfCheckDeps {
  return {
    open: async () => ({ db: open(), encryption: 'unavailable' }),
  };
}

describe('数据自检流程', () => {
  it('建库、写入、关闭重开都能读到数据', async () => {
    const shared = openMemoryDb();
    const persistent: Db = { ...shared, close: async () => undefined };
    const steps = await runSelfCheck(depsOver(() => persistent), { database: 'selfcheck', encrypted: false });

    const byId = new Map(steps.map((s) => [s.id, s]));
    expect(byId.get('open')?.status).toBe('pass');
    expect(byId.get('migrate')?.status).toBe('pass');
    expect(byId.get('write')?.status).toBe('pass');
    expect(byId.get('read')?.status).toBe('pass');
    expect(byId.get('reopen')?.status).toBe('pass');
    expect(byId.get('summary')?.status).toBe('pass');
    // 不再有「清 WebView 存储」这一步（P0：自检不许清用户数据）
    expect(byId.has('webcache')).toBe(false);
  });

  it('打开失败时立即返回并标 fail', async () => {
    const steps = await runSelfCheck(
      {
        open: async () => {
          throw new Error('建库失败');
        },
      },
      { database: 'x', encrypted: false },
    );
    expect(steps).toHaveLength(1);
    expect(steps[0]?.status).toBe('fail');
  });

  it('重开读不到数据时判 fail（没落盘）', async () => {
    let opens = 0;
    const first = openMemoryDb();
    const steps = await runSelfCheck(
      {
        open: async () => {
          opens += 1;
          return { db: opens === 1 ? first : openMemoryDb(), encryption: 'unavailable' };
        },
      },
      { database: 'x', encrypted: false },
    );
    expect(steps.find((s) => s.id === 'reopen')?.status).toBe('fail');
    expect(steps.find((s) => s.id === 'summary')?.status).toBe('fail');
  });
});
