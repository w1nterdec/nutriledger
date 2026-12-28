import { Capacitor } from '@capacitor/core';
import {
  SpeechRecognition,
} from '@capacitor-community/speech-recognition';
import { useState, useEffect, useRef } from 'preact/hooks';
import { getDb } from '../state/app';
import { executeTool } from '../agent/executor';
import { ingest } from '../agent/runtime';
import { localParse } from '../agent/localParse';
import { insertMessage, revokeVoiceTurn } from '../agent/store';
import { MEAL_LABEL } from '../agent/mealTime';
import {
  VOICE_CONSENT_VERSION,
  VOICE_LANG,
  canUndo,
  consentValid,
  newVoiceSession,
  transition,
  applyPartial,
  type VoiceSession,
} from '../agent/voice';

const ENVELOPE = [16, 34, 52, 64, 44, 58, 28, 40, 18];

/**
 * 帧3 语音：整屏状态。点按 orb 开始聆听，partial 实时上屏，
 * 停顿自动发送并给 5 秒撤销窗；取消不留痕（S5）。
 */
export function Voice({ onDone }: { onDone: (sentText: string | null) => void }) {
  const db = getDb();
  const [session, setSession] = useState<VoiceSession>(() => newVoiceSession());
  const [consented, setConsented] = useState<boolean | null>(null);
  const timer = useRef<number | null>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    void import('../agent/store').then((store) =>
      store.getVoiceConsent(db).then((consent) => setConsented(consentValid(consent))),
    );
    return () => {
      if (timer.current !== null) window.clearInterval(timer.current);
    };
  }, [db]);

  const patch = (next: VoiceSession): void => setSession(next);

  const stopEngine = async (): Promise<void> => {
    try {
      await SpeechRecognition.stop();
    } catch {
      /* 引擎未在跑，忽略 */
    }
  };

  const send = async (text: string): Promise<void> => {
    const clientMsgId = crypto.randomUUID();
    const ingested = await ingest(db, {
      conversationId: 'main', clientMsgId, role: 'user', kind: 'voice', text, online: true,
    });
    const parsed = await localParse(db, text);
    let turnId = '';
    if (parsed.items.length > 0) {
      turnId = crypto.randomUUID();
      await executeTool(db, {
        turnId, callIndex: 0, tool: 'log',
        args: {
          items: parsed.items.map((i) => ({ name: i.name, grams_low: i.grams_low, grams_high: i.grams_high, categories: i.categories })),
          note: text,
        },
        conversationId: 'main', clientMsgId, messageId: ingested.messageId,
      });
    }
    const summary = parsed.items.length > 0 ? `记下了，按${MEAL_LABEL[parsed.mealType] ?? '加餐'}算。` : '没听出吃的，再说一次？';
    await insertMessage(db, {
      id: crypto.randomUUID(), conversationId: 'main', role: 'assistant', kind: 'text',
      rawText: summary, clientMsgId: crypto.randomUUID(),
    });
    patch(transition(sessionRef.current, 'undo_window'));
    timer.current = window.setInterval(() => {
      const current = sessionRef.current;
      if (!canUndo(current)) {
        if (timer.current !== null) window.clearInterval(timer.current);
        onDone(text);
      }
    }, 500);
    onDone(text);
  };

  const start = async (): Promise<void> => {
    const grantedFlag = (state: unknown): boolean => typeof state === 'object' && state !== null && (state as { granted?: unknown }).granted === true;
    const granted = Capacitor.isNativePlatform()
      ? grantedFlag((await SpeechRecognition.requestPermissions()).speechRecognition) || grantedFlag((await SpeechRecognition.checkPermissions()).speechRecognition)
      : true;
    if (!granted) {
      patch({ ...newVoiceSession(), state: 'error', errorCode: 'permission' });
      return;
    }
    patch(transition(newVoiceSession(), 'listening'));
    const sub = await SpeechRecognition.addListener('partialResults', (data) => {
      setSession((current) => applyPartial(current, data.matches));
    });
    try {
      await SpeechRecognition.start({ language: VOICE_LANG, partialResults: true, popup: false, maxResults: 1 });
    } catch {
      await sub.remove();
      patch({ ...newVoiceSession(), state: 'error', errorCode: 'engine' });
      return;
    }
    let lastSeen = Date.now();
    timer.current = window.setInterval(() => {
      const current = sessionRef.current;
      lastSeen = current.lastPartialAt || lastSeen;
      if (current.state === 'partial' && Date.now() - lastSeen >= 1200) {
        if (timer.current !== null) window.clearInterval(timer.current);
        void stopEngine().then(() => {
          const text = sessionRef.current.partial.trim();
          if (text) void send(text);
          else patch({ ...newVoiceSession(), state: 'cancelled' });
        });
      }
    }, 200);
  };

  const cancel = async (): Promise<void> => {
    if (timer.current !== null) window.clearInterval(timer.current);
    await stopEngine();
    patch(transition(sessionRef.current, 'cancelled'));
    onDone(null);
  };

  const undo = async (): Promise<void> => {
    const rows = await db.all<{ id: string; turn_id: string }>(
      "SELECT mr.id AS id, tc.turn_id AS turn_id FROM meal_records mr JOIN tool_calls tc ON 1=0 WHERE 1=0",
    );
    void rows;
    // 本轮 turn 的工具调用与记录：按最近一次 log 调用回滚
    const call = (await db.all<{ turn_id: string; result_json: string | null }>(
      "SELECT turn_id, result_json FROM tool_calls WHERE tool = 'log' ORDER BY created_at DESC LIMIT 1",
    ))[0];
    if (!call) {
      onDone(null);
      return;
    }
    let recordIds: string[] = [];
    if (call.result_json) {
      try {
        const payload = JSON.parse(call.result_json) as { payload?: { recordId?: string } };
        if (payload.payload?.recordId) recordIds = [payload.payload.recordId];
      } catch {
        recordIds = [];
      }
    }
    await revokeVoiceTurn(db, call.turn_id, recordIds);
    await insertMessage(db, {
      id: crypto.randomUUID(), conversationId: 'main', role: 'system', kind: 'text',
      rawText: '刚才那条已撤销，记录已作废（原话保留在对话里）。', clientMsgId: crypto.randomUUID(),
    });
    onDone(null);
  };

  if (consented === null) return null;

  if (consented === false) {
    return (
      <div class="voice">
        <p class="voice__permit">系统识别可能把音频交给厂商处理，转出文字发给你自配的模型，本地不存原始音频。</p>
        <div class="chat__chips">
          <button type="button" class="chip chip--on" onClick={() => void agree(db, setConsented)}>同意并使用</button>
          <button type="button" class="chip" onClick={async () => {
            const store = await import('../agent/store');
            await store.setVoiceConsent(db, null);
            onDone(null);
          }}>不用语音</button>
        </div>
      </div>
    );
  }

  return (
    <div class="voice" onClick={cancel}>
      <div class="wave" aria-hidden="true">
        {ENVELOPE.map((h) => <i key={h} style={{ height: `${h}px` }} />)}
      </div>
      <p class="transcript">{session.partial ? `「${session.partial}」` : '…'}</p>
      <button
        type="button"
        class="orb"
        aria-label={session.state === 'listening' || session.state === 'partial' ? '结束聆听并发送' : '开始聆听'}
        onClick={(event) => {
          event.stopPropagation();
          if (session.state === 'listening' || session.state === 'partial') {
            if (timer.current !== null) window.clearInterval(timer.current);
            void stopEngine().then(() => {
              const text = sessionRef.current.partial.trim();
              if (text) void send(text);
            });
          } else void start();
        }}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      </button>
      {session.state === 'error' ? <p class="voice__err">识别不可用（权限或引擎），可以打字。</p> : null}
      {canUndo(session) ? (
        <button type="button" class="chip" onClick={(event) => { event.stopPropagation(); void undo(); }}>
          撤销刚才那条
        </button>
      ) : null}
      <p className="note">也可以打字…</p>
    </div>
  );
}

async function agree(db: ReturnType<typeof getDb>, setConsented: (value: boolean) => void): Promise<void> {
  const store = await import('../agent/store');
  await store.setVoiceConsent(db, { consentedAt: new Date().toISOString(), version: VOICE_CONSENT_VERSION });
  setConsented(true);
}
