import type { Db } from '../db/port';
import { isReencodedJpeg, MAX_EDGE, type Reencoded } from '../ai/exif';
import { ingest } from './runtime';
import { executeTool } from './executor';
import { insertAttachment, insertMessage } from './store';
import { localParse } from './localParse';
import { MAX_PHOTOS_PER_TURN } from './voice';

export interface PhotoInput {
  /** 只接受重编码产物：调用方必须先把原图交给 reencodeImage */
  reencoded: Reencoded;
}

export interface PhotoTurnResult {
  ok: boolean;
  reason?: 'too_many' | 'not_reencoded' | 'oversize';
  messageId?: string;
  attachmentIds?: string[];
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
  if (input.photos.length > MAX_PHOTOS_PER_TURN) return { ok: false, reason: 'too_many' };
  for (const photo of input.photos) {
    if (!isReencodedJpeg(photo.reencoded.dataUrl)) return { ok: false, reason: 'not_reencoded' };
    if (Math.max(photo.reencoded.width, photo.reencoded.height) > MAX_EDGE + 1) return { ok: false, reason: 'oversize' };
  }

  const ingested = await ingest(db, {
    conversationId: input.conversationId,
    clientMsgId: input.clientMsgId,
    role: 'user',
    kind: 'photo',
    text: input.text || '（图片）',
    online: true,
  });

  const attachmentIds: string[] = [];
  for (const photo of input.photos) {
    const id = crypto.randomUUID();
    await insertAttachment(db, {
      id,
      messageId: ingested.messageId,
      kind: 'photo',
      // 应用私有目录引用（真机写 Filesystem；Web 预览用 dataURL 引用）
      path: `attachments/${id}.jpg`,
      bytes: photo.reencoded.bytes,
      mime: 'image/jpeg',
      exifStripped: true,
    });
    attachmentIds.push(id);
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
      messageId: ingested.messageId,
    });
  }
  return { ok: true, messageId: ingested.messageId, attachmentIds };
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
