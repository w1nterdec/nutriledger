import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import { createCustomFood } from '../db/repo';
import type { Db } from '../db/port';
import { insertPhotoAttachments, savePhotoTurn, validatePhotos, canSeeImages } from './photo';
import type { PhotoInput } from './photo';
import { ingest } from './runtime';
import { MAX_PHOTOS_PER_TURN } from './voice';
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

function photo(over: Partial<PhotoInput> = {}): PhotoInput {
  return { reencoded: fakeReencoded(), ...over };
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

describe('S6 照片前置校验', () => {
  it('上限就是 MAX_PHOTOS_PER_TURN：4 张过，5 张 too_many', () => {
    expect(validatePhotos(Array.from({ length: MAX_PHOTOS_PER_TURN }, () => photo())).ok).toBe(true);
    const five = validatePhotos(Array.from({ length: MAX_PHOTOS_PER_TURN + 1 }, () => photo()));
    expect(five.ok).toBe(false);
    if (!five.ok) expect(five.reason).toBe('too_many');
  });

  it('非重编码 / 超长边 / 低置信分别给统一错误码并指出下标', () => {
    const raw = validatePhotos([photo(), photo({ reencoded: { ...fakeReencoded(), dataUrl: 'file:///storage/DCIM/IMG.jpg' } })]);
    expect(raw).toMatchObject({ ok: false, reason: 'not_reencoded', index: 1 });
    const big = validatePhotos([photo(), photo({ reencoded: { ...fakeReencoded(), width: 3000, height: 2000 } })]);
    expect(big).toMatchObject({ ok: false, reason: 'oversize', index: 1 });
    const low = validatePhotos([photo(), photo({ confidence: 'low' })]);
    expect(low).toMatchObject({ ok: false, reason: 'low_confidence', index: 1 });
  });

  it('空批可用；medium/high/缺省都不拦', () => {
    expect(validatePhotos([]).ok).toBe(true);
    expect(validatePhotos([photo({ confidence: 'medium' })]).ok).toBe(true);
    expect(validatePhotos([photo({ confidence: 'high' })]).ok).toBe(true);
    expect(validatePhotos([photo()]).ok).toBe(true);
  });
});

describe('S6 批量入库与整批回滚', () => {
  it('多图一次 turn：全部附件关联同一 messageId', async () => {
    const db = await fresh();
    const result = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm-multi', text: '', photos: [photo(), photo(), photo()],
    });
    expect(result.ok).toBe(true);
    expect(result.attachmentIds).toHaveLength(3);
    const attachments = await db.all('SELECT * FROM attachments');
    expect(attachments).toHaveLength(3);
    expect(new Set(attachments.map((a) => a.message_id)).size).toBe(1);
    expect(String(attachments[0]?.message_id)).toBe(result.messageId);
    const messages = await db.all('SELECT * FROM messages');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.kind).toBe('photo');
    await db.close();
  });

  it('insertPhotoAttachments 自己也是同一 messageId 批量落库', async () => {
    const db = await fresh();
    const ingested = await ingest(db, { conversationId: 'c', clientMsgId: 'm-direct', role: 'user', kind: 'photo', text: '' });
    const ids = await insertPhotoAttachments(db, ingested.messageId, [photo(), photo()]);
    expect(ids).toHaveLength(2);
    const rows = await db.all('SELECT * FROM attachments WHERE message_id = ?', [ingested.messageId]);
    expect(rows).toHaveLength(2);
    await db.close();
  });

  it('含低置信或超限的整批被拒，不落消息与附件', async () => {
    const db = await fresh();
    const low = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm-low', text: '', photos: [photo(), photo({ confidence: 'low' })],
    });
    expect(low).toMatchObject({ ok: false, reason: 'low_confidence' });
    const many = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm-many', text: '', photos: Array.from({ length: MAX_PHOTOS_PER_TURN + 1 }, () => photo()),
    });
    expect(many).toMatchObject({ ok: false, reason: 'too_many' });
    const raw = await savePhotoTurn(db, {
      conversationId: 'c', clientMsgId: 'm-raw', text: '', photos: [photo({ reencoded: { ...fakeReencoded(), dataUrl: 'file:///x.jpg' } })],
    });
    expect(raw).toMatchObject({ ok: false, reason: 'not_reencoded' });
    expect(await db.all('SELECT * FROM messages')).toHaveLength(0);
    expect(await db.all('SELECT * FROM attachments')).toHaveLength(0);
    await db.close();
  });

  it('部分失败整批回滚：第 2 条附件写失败不留半截', async () => {
    const db = await fresh();
    let attachmentWrites = 0;
    const flaky: Db = {
      ...db,
      async run(sql, params) {
        if (String(sql).startsWith('INSERT INTO attachments')) {
          attachmentWrites += 1;
          if (attachmentWrites === 2) throw new Error('注入的写入失败');
        }
        return db.run(sql, params);
      },
    };
    const result = await savePhotoTurn(flaky, {
      conversationId: 'c', clientMsgId: 'm-partial', text: '', photos: [photo(), photo(), photo()],
    });
    expect(result).toMatchObject({ ok: false, reason: 'insert_failed' });
    expect(await db.all('SELECT * FROM attachments')).toHaveLength(0);
    expect(await db.all('SELECT * FROM messages')).toHaveLength(0);
    expect(await db.all('SELECT * FROM conversations')).toHaveLength(0);
    await db.close();
  });
});
