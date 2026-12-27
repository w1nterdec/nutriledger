import { describe, expect, it } from 'vitest';
import { createKeyStore } from './keyStore';

describe('Key 存放', () => {
  it('Web 分支跨实例共享（模块级单例），保存后另一个实例也读得到', async () => {
    const a = createKeyStore();
    const b = createKeyStore();
    await a.write('sk-test-123');
    expect(await b.read()).toBe('sk-test-123');
    await b.clear();
    expect(await a.read()).toBeNull();
    expect(a.persistent).toBe(false);
  });
});
