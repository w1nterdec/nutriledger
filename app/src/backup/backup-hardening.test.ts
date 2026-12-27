import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { SCHEMA_VERSION } from '../db/schema';
import { migrate } from '../db/migrate';
import { addEntries, createCustomFood, getFood } from '../db/repo';
import {
  buildManifest,
  findAiSettingsRows,
  validatePayload,
  decryptBackup,
  dumpTables,
  encryptBackup,
  KDF_MAX_ITERATIONS,
  previewTables,
  restoreTables,
  snapshotForUndo,
  undoRestore,
  type BackupEnvelope,
} from './backup';

async function seeded() {
  const db = openMemoryDb();
  await migrate(db);
  const id = await createCustomFood(db, {
    name: '米饭',
    category: 'grain_potato',
    kcal_100: 116,
    protein_100: 2.6,
    fat_100: 0.3,
    carb_100: 25.9,
    fiber_100: 0.3,
    sodium_100: 2,
  });
  const food = await getFood(db, id);
  if (!food) throw new Error('种子失败');
  await addEntries(db, [{ food, grams: 150, key: 'k1' }], '2026-12-26', 'lunch');
  return db;
}

describe('备份恢复加固（P0-2）', () => {
  it('预览只统计不写库', async () => {
    const db = await seeded();
    const dump = await dumpTables(db);
    const preview = previewTables(dump);
    expect(preview.find((p) => p.table === 'foods')?.rows).toBe(1);
    expect(preview.find((p) => p.table === 'meal_entries')?.rows).toBe(1);
    await db.close();
  });

  it('列名白名单：注入未知列直接拒绝，且不写库', async () => {
    const db = await seeded();
    const dump = await dumpTables(db);
    const poisoned = {
      ...dump,
      foods: [{ ...(dump.foods?.[0] ?? {}), evil_column: 'x' }],
    };
    expect(() => previewTables(poisoned)).toThrow('未知字段');
    await expect(restoreTables(db, poisoned)).rejects.toThrow('未知字段');

    const rows = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM foods');
    expect(Number(rows[0]?.n)).toBe(1);
    await db.close();
  });

  it('KDF 迭代超上限拒绝，防止导入被拖死', async () => {
    const db = await seeded();
    const dump = await dumpTables(db);
    const envelope = await encryptBackup({ tables: dump }, 'long-enough-pass');
    const tooBig: BackupEnvelope = { ...envelope, kdf: { ...envelope.kdf, iterations: KDF_MAX_ITERATIONS + 1 } };
    await expect(decryptBackup(tooBig, 'long-enough-pass')).rejects.toThrow('上限');
    await db.close();
  });

  it('导入前自动快照可撤销：导入后能退回导入前状态', async () => {
    const db = await seeded();
    const before = await snapshotForUndo(db);

    // 一次合法的替换：食物改名（保持外键一致）
    const dump = await dumpTables(db);
    const renamed = {
      ...dump,
      foods: (dump.foods ?? []).map((row) => ({ ...row, name: '改名米饭' })),
    };
    await restoreTables(db, renamed);
    const afterImport = await db.all<{ name: string }>('SELECT name FROM foods');
    expect(afterImport.map((r) => r.name)).toContain('改名米饭');

    // 导入前快照可回滚
    await undoRestore(db, before);
    const restored = await db.all<{ name: string }>('SELECT name FROM foods');
    expect(restored.map((r) => r.name)).toContain('米饭');
    await db.close();
  });
});

describe('备份清单校验', () => {
  it('导出带清单：schema 版本、种子版本、应用版本', async () => {
    const db = await openMemoryDb();
    await migrate(db);
    const manifest = await buildManifest(db, '0.6.0');
    expect(manifest.app).toBe('nutriledger');
    expect(manifest.schemaVersion).toBe(SCHEMA_VERSION);
    expect(manifest.seedVersion).toBeNull();
    expect(manifest.appVersion).toBe('0.6.0');
    await db.close();
  });

  it('缺清单 / 别的应用 / schema 不一致一律拒绝', () => {
    const current = { schemaVersion: SCHEMA_VERSION, seedVersion: null };
    expect(validatePayload({ tables: {} }, current).ok).toBe(false);
    expect(
      validatePayload({ manifest: { app: 'other', format: 1, schemaVersion: SCHEMA_VERSION }, tables: {} }, current).ok,
    ).toBe(false);
    const bad = validatePayload(
      { manifest: { app: 'nutriledger', format: 1, schemaVersion: SCHEMA_VERSION + 1 }, tables: {} },
      current,
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toContain('schema');
  });

  it('种子版本不同只提示不拒绝', () => {
    const result = validatePayload(
      {
        manifest: {
          app: 'nutriledger',
          format: 1,
          schemaVersion: SCHEMA_VERSION,
          appVersion: '0.6.0',
          seedVersion: 'abc',
          createdAt: '2026-12-27',
        },
        tables: { foods: [] },
      },
      { schemaVersion: SCHEMA_VERSION, seedVersion: 'def' },
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.warnings.join(' ')).toContain('种子库版本不同');
  });
});

describe('备份里的 AI 配置', () => {
  it('能识别 ai.* 设置行', () => {
    const keys = findAiSettingsRows({
      settings: [
        { key: 'ai.endpoint', value: 'https://x' },
        { key: 'ai.consentedHost', value: 'x' },
        { key: 'theme', value: 'white' },
      ],
    });
    expect(keys).toEqual(['ai.endpoint', 'ai.consentedHost']);
  });

  it('整库替换时丢掉 ai.*，导入后必须重新配置并同意', async () => {
    const db = await openMemoryDb();
    await migrate(db);
    await db.run("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('ai.endpoint', 'https://old', 'x')");
    await db.run("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('theme', 'white', 'x')");
    const dump = await dumpTables(db);
    expect((dump.settings ?? []).some((r) => r.key === 'ai.endpoint')).toBe(true);

    await restoreTables(db, { ...dump, settings: [] });
    const keys = (await db.all<{ key: string }>('SELECT key FROM settings')).map((r) => r.key);
    expect(keys).not.toContain('ai.endpoint');
    await db.close();
  });
});
