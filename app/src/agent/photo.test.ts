import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood } from '../db/repo';
import { savePhotoTurn, canSeeImages } from './photo';
import type { Reencoded } from '../ai/exif';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

const jpegDataUrl = (n = 200): string => `data:image/jpeg;base64,${'A'.repeat(n)}`;

function fakeReencoded(): Reencoded {
  return { blob: new Blob(['x'], { type: 'image/jpeg' }), dataUrl: jpegDataUrl(), width: 800, height: 600, bytes: 100 };
}

describe('S6 照片挂 turn', () => {
  it('只发图也落消息，附件关联 turn，EXIF 标记已剥离', async () => {
    const db = await fresh();
    const result = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm1', text: '', photos: [{ reencoded: fakeReencoded() }],
    });
    expect(result.ok).toBe(true);
    const messages = await db.all('SELECT * FROM messages');
    expect(messages[0]?.kind).toBe('photo');
    const attachments = await db.all('SELECT * FROM attachments');
    expect(attachments).toHaveLength(1);
    expect(attachments[0]?.exif_stripped).toBe(1);
    expect(String(attachments[0]?.path).startsWith('attachments/')).toBe(true);
    await db.close();
  });

  it('图加文字共同研判：文字进 note，记录经执行器写库', async () => {
    const db = await fresh();
    await createCustomFood(db, { name: '米饭', category: 'grain_potato', kcal_100: 130, protein_100: 2.7, fat_100: 0.3, carb_100: 28, fiber_100: null, sodium_100: null });
    const result = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm2', text: '这是午饭，米饭只吃了一半', photos: [{ reencoded: fakeReencoded() }],
    });
    expect(result.ok).toBe(true);
    expect(await db.all('SELECT * FROM meal_records')).toHaveLength(1);
    expect((await db.all('SELECT raw_text FROM messages'))[0]?.raw_text).toContain('米饭只吃了一半');
    await db.close();
  });

  it('多图上限 4；超限、非重编码、超长边都被拒', async () => {
    const db = await fresh();
    const five = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm3', text: '', photos: Array.from({ length: 5 }, () => ({ reencoded: fakeReencoded() })),
    });
    expect(five.reason).toBe('too_many');

    const raw = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm4', text: '', photos: [{ reencoded: { ...fakeReencoded(), dataUrl: 'file:///storage/DCIM/IMG.jpg' } }],
    });
    expect(raw.reason).toBe('not_reencoded');

    const big = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm5', text: '', photos: [{ reencoded: { ...fakeReencoded(), width: 3000, height: 2000 } }],
    });
    expect(big.reason).toBe('oversize');
    expect(await db.all('SELECT * FROM attachments')).toHaveLength(0);
    await db.close();
  });

  it('视觉能力未标即视为不支持（不静默丢图）', () => {
    expect(canSeeImages(null)).toBe(false);
    expect(canSeeImages({})).toBe(false);
    expect(canSeeImages({ supportsVision: true })).toBe(true);
  });
});
