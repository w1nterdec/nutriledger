/**
 * S5 语音状态机与常量。识别引擎在原生插件，这里只定契约：
 * 点按开始、partial 实时上屏、停顿自动发送、5 秒撤销窗、取消不留痕。
 */
export const VOICE_CONSENT_VERSION = 'voice-consent-v1';
export const VOICE_LANG = 'zh-CN';

/** 停顿自动发送阈值：最终结果后无新 partial 达此毫秒即发送（0.8–3.0 秒可调） */
export const PAUSE_AUTO_SEND_MS = 1200;
export const PAUSE_MIN_MS = 800;
export const PAUSE_MAX_MS = 3000;

/** 发送后的撤销窗口 */
export const UNDO_WINDOW_MS = 5000;

/** 一次最多附的图（S6） */
export const MAX_PHOTOS_PER_TURN = 4;

export type VoiceState =
  | 'idle'
  | 'listening'
  | 'partial'
  | 'finalizing'
  | 'sent'
  | 'undo_window'
  | 'cancelled'
  | 'error';

export interface VoiceSession {
  state: VoiceState;
  partial: string;
  finalText: string;
  startedAt: number;
  lastPartialAt: number;
  sentAt: number | null;
  errorCode: string | null;
}

export function newVoiceSession(at: number = Date.now()): VoiceSession {
  return { state: 'idle', partial: '', finalText: '', startedAt: at, lastPartialAt: at, sentAt: null, errorCode: null };
}

const ALLOWED: Record<VoiceState, readonly VoiceState[]> = {
  idle: ['listening'],
  listening: ['partial', 'finalizing', 'cancelled', 'error'],
  partial: ['partial', 'finalizing', 'cancelled', 'error'],
  finalizing: ['sent', 'error'],
  sent: ['undo_window'],
  undo_window: ['idle', 'listening', 'error'],
  cancelled: ['idle', 'listening'],
  error: ['idle', 'listening'],
};

export function transition(session: VoiceSession, next: VoiceState, at: number = Date.now()): VoiceSession {
  if (!ALLOWED[session.state].includes(next)) throw new Error(`语音状态不允许 ${session.state} → ${next}`);
  const patch: Partial<VoiceSession> = { state: next };
  if (next === 'sent') patch.sentAt = at;
  if (next === 'cancelled' || next === 'idle') patch.finalText = next === 'idle' ? '' : session.finalText;
  return { ...session, ...patch };
}

/** partial 到达：文本只能递增或替换为更长的识别修正，不允许回退变短（纠错以整句替换处理） */
export function applyPartial(session: VoiceSession, matches: string[], at: number = Date.now()): VoiceSession {
  if (session.state !== 'listening' && session.state !== 'partial') return session;
  const text = matches.join('').trim();
  if (!text) return session;
  const state = session.state === 'listening' ? 'partial' : session.state;
  return { ...session, state, partial: text.length >= session.partial.length ? text : text, lastPartialAt: at };
}

/** 是否到了自动发送点：已有 partial 且停顿超阈值 */
export function shouldAutoSend(session: VoiceSession, at: number = Date.now(), thresholdMs: number = PAUSE_AUTO_SEND_MS): boolean {
  if (session.state !== 'partial' && session.state !== 'finalizing') return false;
  const base = session.finalText ? session.startedAt : session.lastPartialAt;
  return at - base >= thresholdMs;
}

/** 撤销是否仍在窗口内 */
export function canUndo(session: VoiceSession, at: number = Date.now(), windowMs: number = UNDO_WINDOW_MS): boolean {
  return session.state === 'undo_window' && session.sentAt !== null && at - session.sentAt <= windowMs;
}

export interface VoiceConsent {
  consentedAt: string;
  version: string;
}

export function consentValid(consent: VoiceConsent | null): boolean {
  return consent?.version === VOICE_CONSENT_VERSION;
}
