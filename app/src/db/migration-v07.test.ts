import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openMemoryDb } from './memoryDb';
import { migrate } from './migrate';
import { currentVersion } from './migrate';
import { validatePayload, restoreTables } from '../backup/backup';

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = resolve(here, '../../tests/fixtures/v07-backup.json');

interface Fixture {
  manifest: { app: string; format: number; schemaVersion: number; appVersion: string };
  tables: Record<string, Record<string, unknown>[]>;
}

function load(): Fixture {
  return JSON.parse(readFileSync(fixturePath, 'utf8')) as Fixture;
}

describe('v0.7 → v1.0.0 迁移夹具对账（P1-5）', () => {
  it('夹具本身完整可读', async () => {
    const db = await openMemoryDb();
    await migrate(db);
    const data = load();
    expect(data.manifest.schemaVersion).toBe(2);
    expect(validatePayload(data, { schemaVersion: 3, seedVersion: null }).ok).toBe(true);
    await db.close();
  });

  it('逐表条数与关键字段一致；旧 schema 缺的 v3 表按空补', async () => {
    const data = load();
    const db = await openMemoryDb();
    await migrate(db);

    const count = async (table: string): Promise<number> => (await db.all(`SELECT COUNT(*) AS n FROM ${table}`))[0]!.n as number;
    await restoreTables(db, data.tables, { schemaGap: true });
    for (const [table, rows] of Object.entries(data.tables)) {
      if (rows.length === 0) continue;
      // AI 凭据默认不导入，其余逐表一致
      const expectedRows = table === 'settings' ? rows.filter((r) => !String(r.key).startsWith('ai.')) : rows;
      if (expectedRows.length === 0) continue;
      expect(await count(table), table).toBe(expectedRows.length);
    }
    // v3 新增表必须存在且为空，不是被丢掉
    for (const table of ['conversations', 'messages', 'tool_calls', 'meal_records', 'model_usage', 'audit_log']) {
      expect(await count(table), table).toBe(0);
    }

    const entries = await db.all('SELECT * FROM meal_entries ORDER BY id');
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.food_name_snapshot)).toEqual(['牛肉面', '菠菜']);
    expect(entries.every((e) => typeof e.grams === 'number' && e.grams > 0)).toBe(true);
    await db.close();
  });

  it('原话/设置逐字保留；AI 凭据默认不导入', async () => {
    const data = load();
    const db = await openMemoryDb();
    await migrate(db);

    const restored = await restoreTables(db, data.tables, { schemaGap: true });
    expect(restored).toBeGreaterThan(0);
    const settings = await db.all<{ key: string; value: string }>('SELECT * FROM settings');
    expect(settings.find((s) => s.key === 'theme')?.value).toBe('white');
    expect(settings.some((s) => s.key.startsWith('ai.'))).toBe(false);

    // 显式要求带回 AI 设置时才导入（撤销等场景）
    const db2 = await openMemoryDb();
    await migrate(db2);
    await restoreTables(db2, data.tables, { schemaGap: true, sanitizeAi: false });
    expect((await db2.all('SELECT * FROM settings')).some((s) => String(s.key) === 'ai.endpoint')).toBe(true);
    await db2.close();
    await db.close();
  });

  it('迁移幂等：同一夹具导两次条数不翻倍', async () => {
    const data = load();
    const db = await openMemoryDb();
    await migrate(db);
    await restoreTables(db, data.tables, { schemaGap: true });
    await restoreTables(db, data.tables, { schemaGap: true });
    expect((await db.all('SELECT * FROM meal_entries'))).toHaveLength(2);
    await db.close();
  });

  it('迁移中途失败保留旧库（不允许清库）', async () => {
    const data = load();
    const db = await openMemoryDb();
    await migrate(db);
    await db.run("INSERT INTO settings (key, value, updated_at) VALUES ('keep', 'me', 'x')");
    const bad: Fixture = { ...data, tables: { ...data.tables, meal_entries: [{ id: 'e1' } as unknown as Record<string, unknown>] } };
    await expect(restoreTables(db, bad.tables, { schemaGap: true })).rejects.toThrow();
    expect((await db.all<{ value: string }>("SELECT * FROM settings WHERE key = 'keep'"))[0]?.value).toBe('me');
    expect(await currentVersion(db)).toBe(3);
    await db.close();
  });
});
