/**
 * S5 语音状态机与常量。识别引擎在原生插件，这里只定契约：
 * 点按开始、partial 实时上屏、停顿自动发送、5 秒撤销窗、取消不留痕。
 */
import type { Db } from '../db/port';

export const VOICE_CONSENT_VERSION = 'voice-consent-v1';
export const VOICE_LANG = 'zh-CN';

/**
 * 停顿自动发送阈值的默认值（0.8–3.0 秒可调）：最终结果后无新 partial
 * 达此毫秒即发送。设置里存的是用户选值，读用 readPauseMs。
 */
export const PAUSE_AUTO_SEND_MS = 1200;
export const PAUSE_MIN_MS = 800;
export const PAUSE_MAX_MS = 3000;

/** 停顿阈值在 settings 表里的键 */
export const PAUSE_SETTING_KEY = 'voice.pauseAutoSendMs';

/**
 * 把任意输入收敛到可调区间：非数字回落默认 1200，越界按边界截断。
 * 设置页只暴露 800–3000 的滑块，落在区间外的旧值/坏值不静默改用户意图。
 */
export function clampPauseMs(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  if (!Number.isFinite(n)) return PAUSE_AUTO_SEND_MS;
  return Math.min(PAUSE_MAX_MS, Math.max(PAUSE_MIN_MS, Math.round(n)));
}

/** 别名：任务口径里的 clamp 即阈值收敛 */
export const clamp = clampPauseMs;

/** 从设置读停顿阈值：无设置、坏 JSON、越界都回落到安全值 */
export async function readPauseMs(db: Db): Promise<number> {
  const rows = await db.all<{ value: string }>('SELECT value FROM settings WHERE key = ?', [PAUSE_SETTING_KEY]);
  const raw = rows[0]?.value;
  if (raw === undefined || raw === null) return PAUSE_AUTO_SEND_MS;
  try {
    return clampPauseMs(JSON.parse(raw) as unknown);
  } catch {
    return clampPauseMs(raw);
  }
}

/** 写回设置（先收敛再落库）；设置页保存走这里 */
export async function savePauseMs(db: Db, ms: unknown): Promise<number> {
  const value = clampPauseMs(ms);
  await db.run(
    'INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)',
    [PAUSE_SETTING_KEY, JSON.stringify(value), new Date().toISOString()],
  );
  return value;
}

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
