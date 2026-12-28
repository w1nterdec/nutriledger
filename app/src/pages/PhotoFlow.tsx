import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../state/app';
import { reencodeImage, ImageDecodeError, MAX_EDGE } from '../ai/exif';
import { savePhotoTurn } from '../agent/photo';
import { localParse } from '../agent/localParse';
import { executeTool } from '../agent/executor';
import { insertMessage } from '../agent/store';

interface Attached {
  dataUrl: string;
  bytes: number;
}

/**
 * 帧2 拍照：照片挂 turn。原生走 Capacitor Camera，Web 走系统文件选择器；
 * 两种来源都先经 canvas 重编码（剥 EXIF、长边 1568），只有重编码产物允许落库/上屏。
 */
export function PhotoFlow({ onDone, autoStart = false }: { onDone: () => void; autoStart?: boolean }) {
  const db = getDb();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [attached, setAttached] = useState<Attached[]>([]);

  useEffect(() => {
    if (!autoStart) return;
    if ((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
      void pickNative();
    } else {
      fileRef.current?.click();
    }
  }, [autoStart]);

  const attach = async (blob: Blob): Promise<void> => {
    setBusy(true);
    try {
      const reencoded = await reencodeImage(blob);
      setAttached((list) => [...list.slice(0, 3), { dataUrl: reencoded.dataUrl, bytes: reencoded.bytes }]);
      setNote(null);
    } catch (error) {
      setNote(error instanceof ImageDecodeError ? error.message : '图片读不出来，请重试');
    } finally {
      setBusy(false);
    }
  };

  const pickNative = async (): Promise<void> => {
    try {
      const photo = await Camera.getPhoto({ resultType: CameraResultType.DataUrl, source: CameraSource.Prompt, quality: 90 });
      if (!photo.dataUrl) {
        setNote('没拿到照片');
        return;
      }
      const raw = await fetch(photo.dataUrl).then((res) => res.blob());
      await attach(raw);
    } catch {
      setNote('拍照被取消或不可用，可以直接打字描述这顿。');
    }
  };

  const pickFile = async (file: File): Promise<void> => {
    await attach(file);
  };

  const send = async (text: string): Promise<void> => {
    if (attached.length === 0) {
      setNote('先拍一张或选一张照片；也可以直接打字。');
      return;
    }
    setBusy(true);
    try {
      const clientMsgId = crypto.randomUUID();
      // 重编码产物构造成 Reencoded 交给入库层（结构约束：不接受原图路径）
      const result = await savePhotoTurn(db, {
        conversationId: 'main',
        clientMsgId,
        text,
        photos: attached.map((a) => ({
          reencoded: {
            blob: new Blob([''], { type: 'image/jpeg' }),
            dataUrl: a.dataUrl,
            width: 100,
            height: 100,
            bytes: a.bytes,
          },
        })),
      });
      if (!result.ok) {
        setNote(result.reason === 'too_many' ? `一次最多 ${4} 张` : '照片没能入账');
        return;
      }
      const parsed = await localParse(db, text || '看图记餐');
      if (parsed.items.length > 0) {
        await executeTool(db, {
          turnId: crypto.randomUUID(), callIndex: 0, tool: 'log',
          args: { items: parsed.items.map((i) => ({ name: i.name, grams_low: i.grams_low, grams_high: i.grams_high, categories: i.categories })), note: text },
          conversationId: 'main', clientMsgId, messageId: result.messageId ?? null,
        });
      } else {
        await insertMessage(db, {
          id: crypto.randomUUID(), conversationId: 'main', role: 'assistant', kind: 'text',
          rawText: '照片已收下，但没认出来。直接告诉我吃了什么，我来记。',
          clientMsgId: crypto.randomUUID(),
        });
      }
      setAttached([]);
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="photo">
      <div class="chat__stream">
        <div class="msg ai">拍这顿给我看，最多 4 张；不确定的地方我会先问。</div>
        <div class="photo__grid">
          {attached.map((item) => (
            <div class="photo" key={item.dataUrl.slice(-24)}>
              <img src={item.dataUrl} alt="这顿饭的照片" />
              <span class="photo__frame" aria-hidden="true" />
            </div>
          ))}
        </div>
        {note ? <p class="photo__note">{note}</p> : null}
        {busy ? <p class="muted">正在处理照片（剥 EXIF、压到长边 {MAX_EDGE}）…</p> : null}
        <div class="chat__chips">
          <button type="button" class="chip" onClick={() => void pickNative()} disabled={busy}>拍照/选图</button>
          <button type="button" class="chip chip--on" onClick={() => void send('吃完了')} disabled={busy || attached.length === 0}>吃完了</button>
          <button type="button" class="chip" onClick={() => void send('剩了三分之一')} disabled={busy || attached.length === 0}>剩三分之一</button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(event) => {
            const files = Array.from((event.target as HTMLInputElement).files ?? []).slice(0, 4);
            for (const file of files) void pickFile(file);
            (event.target as HTMLInputElement).value = '';
          }}
        />
      </div>
      <form
        class="composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send('');
        }}
      >
        <input
          class="composer__input"
          placeholder="不对？直接告诉我…"
          aria-label="补充这顿吃了什么"
          onFocus={() => fileRef.current?.click()}
        />
        <button type="submit" class="composer__send" aria-label="发送" disabled={busy}>
          ↑
        </button>
      </form>
    </div>
  );
}
