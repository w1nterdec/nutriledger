import type { Db } from '../db/port';
import { withTransaction } from '../db/port';
import { isReencodedJpeg, MAX_EDGE, type Reencoded } from '../ai/exif';
import { ingest } from './runtime';
import { executeTool } from './executor';
import { insertAttachment, insertMessage } from './store';
import { localParse } from './localParse';
import { MAX_PHOTOS_PER_TURN } from './voice';

/** 拍摄质量预检置信：low 视为不可用（模糊 / 过暗 / 疑似空白），不进 turn */
export type PhotoConfidence = 'high' | 'medium' | 'low';

export interface PhotoInput {
  /** 只接受重编码产物：调用方必须先把原图交给 reencodeImage */
  reencoded: Reencoded;
  /** 缺省视为可信；只有显式 low 才拦 */
  confidence?: PhotoConfidence;
}

/** 统一错误码：前置校验与入库失败都走这一个字段，调用方不必解析异常 */
export type PhotoErrorCode = 'too_many' | 'not_reencoded' | 'oversize' | 'low_confidence' | 'insert_failed';

export interface PhotoTurnResult {
  ok: boolean;
  reason?: PhotoErrorCode;
  messageId?: string;
  attachmentIds?: string[];
}

/** 前置校验结果：ok=false 时必带 reason；index 指首个不合格项（整体性原因没有下标） */
export type PhotoValidation =
  | { ok: true; reason?: undefined; index?: undefined }
  | { ok: false; reason: PhotoErrorCode; index?: number };

/**
 * 前置校验：结构（必须是重编码产物）+ 尺寸 + 单次上限 + 低置信。
 * 一次说清，任一项不合格整批退回，不做半截写入。
 */
export function validatePhotos(photos: readonly PhotoInput[]): PhotoValidation {
  if (photos.length > MAX_PHOTOS_PER_TURN) return { ok: false, reason: 'too_many' };
  for (let i = 0; i < photos.length; i += 1) {
    const photo = photos[i];
    if (!photo || !photo.reencoded || !isReencodedJpeg(photo.reencoded.dataUrl)) {
      return { ok: false, reason: 'not_reencoded', index: i };
    }
    if (Math.max(photo.reencoded.width, photo.reencoded.height) > MAX_EDGE) {
      return { ok: false, reason: 'oversize', index: i };
    }
    if (photo.confidence === 'low') {
      return { ok: false, reason: 'low_confidence', index: i };
    }
  }
  return { ok: true };
}

/**
 * 批量入库：同一 messageId 下多附件一次事务，任一条失败整批回滚。
 * 调用方需先过 validatePhotos。
 */
export async function insertPhotoAttachments(db: Db, messageId: string, photos: readonly PhotoInput[]): Promise<string[]> {
  const attachmentIds: string[] = [];
  await withTransaction(db, async () => {
    for (const photo of photos) {
      const id = crypto.randomUUID();
      await insertAttachment(db, {
        id,
        messageId,
        kind: 'photo',
        // 应用私有目录引用（真机写 Filesystem；Web 预览用 dataURL 引用）
        path: `attachments/${id}.jpg`,
        bytes: photo.reencoded.bytes,
        mime: 'image/jpeg',
        exifStripped: true,
      });
      attachmentIds.push(id);
    }
  });
  return attachmentIds;
}

/** 消息 + 全部附件一次事务：任一步失败整批回滚，不留下半截 turn */
async function writePhotoTurn(
  db: Db,
  input: { conversationId: string; clientMsgId: string; text: string; photos: readonly PhotoInput[] },
): Promise<{ messageId: string; attachmentIds: string[] }> {
  let messageId = '';
  let attachmentIds: string[] = [];
  await withTransaction(db, async () => {
    const ingested = await ingest(db, {
      conversationId: input.conversationId,
      clientMsgId: input.clientMsgId,
      role: 'user',
      kind: 'photo',
      text: input.text || '（图片）',
      online: true,
    });
    messageId = ingested.messageId;
    attachmentIds = await insertPhotoAttachments(db, ingested.messageId, input.photos);
  });
  return { messageId, attachmentIds };
}

/** 结构约束：网络层/入库层只接 Reencoded（canvas 重编码产物），不接原始 Blob 路径 */
export async function savePhotoTurn(
  db: Db,
  input: {
    conversationId: string;
    clientMsgId: string;
    text: string;
    photos: PhotoInput[];
  },
): Promise<PhotoTurnResult> {
  const check = validatePhotos(input.photos);
  if (!check.ok) return { ok: false, reason: check.reason };

  let written: { messageId: string; attachmentIds: string[] };
  try {
    written = await writePhotoTurn(db, input);
  } catch {
    return { ok: false, reason: 'insert_failed' };
  }

  const parsed = await localParse(db, input.text || '这顿吃了这些');
  if (parsed.items.length > 0) {
    await executeTool(db, {
      turnId: crypto.randomUUID(),
      callIndex: 0,
      tool: 'log',
      args: {
        items: parsed.items.map((i) => ({ name: i.name, grams_low: i.grams_low, grams_high: i.grams_high, categories: i.categories })),
        note: input.text || '看图记餐',
      },
      conversationId: input.conversationId,
      clientMsgId: input.clientMsgId,
      messageId: written.messageId,
    });
  }
  return { ok: true, messageId: written.messageId, attachmentIds: written.attachmentIds };
}

/** 视觉能力：设置里由 BYOK 配置给出，未标即视为不支持 */
export function canSeeImages(settings: { supportsVision?: boolean } | null): boolean {
  return settings?.supportsVision === true;
}

/** 图片消息落一条 AI 侧说明（识别经执行器回执渲染） */
export async function notePhotoTurn(db: Db, conversationId: string, text: string): Promise<void> {
  await insertMessage(db, {
    id: crypto.randomUUID(), conversationId, role: 'assistant', kind: 'text',
    rawText: text, clientMsgId: crypto.randomUUID(),
  });
}
