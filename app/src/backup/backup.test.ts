import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood, getFood, addEntry } from '../db/repo';
import {
  decryptBackup,
  dumpTables,
  encryptBackup,
  KDF_MIN_ITERATIONS,
  restoreTables,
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
  await addEntry(db, { food, grams: 150, localDate: '2026-12-26', mealType: 'lunch' });
  return db;
}

describe('加密备份回环', () => {
  it('导出 → 清库 → 导入，数据一致', async () => {
    const source = await seeded();
    const dump = await dumpTables(source);
    const envelope = await encryptBackup({ tables: dump }, 'correct horse battery');

    // 密文里不能出现明文食物名
    expect(envelope.ciphertext).not.toContain('米饭');

    const target = openMemoryDb();
    await migrate(target);
    const payload = (await decryptBackup(envelope, 'correct horse battery')) as {
      tables: Record<string, Record<string, unknown>[]>;
    };
    const count = await restoreTables(target, payload.tables);
    expect(count).toBeGreaterThan(0);

    const rows = await target.all<{ name: string }>('SELECT name FROM foods');
    expect(rows.map((r) => r.name)).toContain('米饭');
    const entries = await target.all<{ grams: number }>('SELECT grams FROM meal_entries');
    expect(entries[0]?.grams).toBe(150);

    await source.close();
    await target.close();
  });

  it('错口令干净失败，不给出半截数据', async () => {
    const db = await seeded();
    const dump = await dumpTables(db);
    const envelope = await encryptBackup({ tables: dump }, 'right-password');
    await expect(decryptBackup(envelope, 'wrong-password')).rejects.toThrow('口令不对');
    await db.close();
  });

  it('KDF 迭代被调低一律拒绝（防降级）', async () => {
    const db = await seeded();
    const dump = await dumpTables(db);
    const envelope = await encryptBackup({ tables: dump }, 'some-password', KDF_MIN_ITERATIONS);
    const downgraded: BackupEnvelope = {
      ...envelope,
      kdf: { ...envelope.kdf, iterations: 1000 },
    };
    await expect(decryptBackup(downgraded, 'some-password')).rejects.toThrow('KDF 迭代次数低于下限');
    await db.close();
  });

  it('密文被改动即失败（AAD + GCM 完整性）', async () => {
    const db = await seeded();
    const dump = await dumpTables(db);
    const envelope = await encryptBackup({ tables: dump }, 'tamper-check');
    const mutated: BackupEnvelope = { ...envelope, iv: envelope.iv.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) };
    await expect(decryptBackup(mutated, 'tamper-check')).rejects.toThrow();
    await db.close();
  });

  it('口令太短直接拒绝', async () => {
    await expect(encryptBackup({}, 'short')).rejects.toThrow('至少 8 位');
  });
});
