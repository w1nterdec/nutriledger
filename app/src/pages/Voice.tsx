import { Capacitor } from '@capacitor/core';
import {
  SpeechRecognition,
} from '@capacitor-community/speech-recognition';
import { useState, useEffect, useRef } from 'preact/hooks';
import { getDb } from '../state/app';
import {
  VOICE_CONSENT_VERSION,
  VOICE_LANG,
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
  const [hint, setHint] = useState<string | null>(null);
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

  /** 点按说话 → 识别成文字 → 交回输入框（不自动写库，用户可改可发） */
  const finish = (text: string): void => {
    if (timer.current !== null) window.clearInterval(timer.current);
    patch(transition(sessionRef.current, text ? 'sent' : 'cancelled'));
    onDone(text.trim());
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
    // 停顿只做提示，不自动发送：由用户点 orb 结束（按下说话→识别成文字→回输入框）
    timer.current = window.setInterval(() => {
      const current = sessionRef.current;
      if (current.state === 'partial') setHint('说完点一下 orb');
    }, 4000);
  };

  const cancel = async (): Promise<void> => {
    if (timer.current !== null) window.clearInterval(timer.current);
    await stopEngine();
    patch(transition(sessionRef.current, 'cancelled'));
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
              finish(text);
            });
          } else void start();
        }}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      </button>
      {hint ? <p className="note">{hint}</p> : null}
      {session.state === 'error' ? <p class="voice__err">识别不可用（权限或引擎），可以打字。</p> : null}
      <p className="note">点一下开始，再点一下结束 · 文字会落到输入框，可改再发 · 也可以直接打字…</p>
    </div>
  );
}

async function agree(db: ReturnType<typeof getDb>, setConsented: (value: boolean) => void): Promise<void> {
  const store = await import('../agent/store');
  await store.setVoiceConsent(db, { consentedAt: new Date().toISOString(), version: VOICE_CONSENT_VERSION });
  setConsented(true);
}
