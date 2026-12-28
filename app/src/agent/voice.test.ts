import { describe, expect, it } from 'vitest';
import {
  applyPartial,
  canUndo,
  consentValid,
  newVoiceSession,
  PAUSE_MAX_MS,
  PAUSE_MIN_MS,
  shouldAutoSend,
  transition,
  VOICE_CONSENT_VERSION,
  UNDO_WINDOW_MS,
} from './voice';

describe('S5 语音状态机', () => {
  it('阈值常量在允许范围内', () => {
    expect(PAUSE_MIN_MS).toBeLessThanOrEqual(1200);
    expect(PAUSE_MAX_MS).toBeGreaterThanOrEqual(1200);
  });

  it('点按开始 → partial → 最终 → 发送', () => {
    let s = newVoiceSession(0);
    s = transition(s, 'listening', 0);
    s = applyPartial(s, ['晚上'], 100);
    expect(s.state).toBe('partial');
    expect(s.partial).toBe('晚上');
    s = applyPartial(s, ['晚上吃了一碗牛肉面'], 200);
    expect(s.partial).toBe('晚上吃了一碗牛肉面');
    s = transition(s, 'finalizing', 300);
    s = transition(s, 'sent', 400);
    expect(s.sentAt).toBe(400);
    expect(() => transition(s, 'listening')).toThrow(); // 已发送不能再听
  });

  it('停顿计时：阈值到才自动发送', () => {
    let s = newVoiceSession(0);
    s = transition(s, 'listening', 0);
    s = applyPartial(s, ['吃了个苹果'], 100);
    expect(shouldAutoSend(s, 1100)).toBe(false);
    expect(shouldAutoSend(s, 1301)).toBe(true);
  });

  it('撤销窗内可撤，窗外不可撤', () => {
    let s = newVoiceSession(0);
    s = transition(s, 'listening', 0);
    s = transition(s, 'finalizing', 900);
    s = transition(s, 'sent', 1000);
    s = transition(s, 'undo_window', 1000);
    expect(canUndo(s, 1000 + UNDO_WINDOW_MS)).toBe(true);
    expect(canUndo(s, 1000 + UNDO_WINDOW_MS + 1)).toBe(false);
    s = transition(s, 'idle', 9999);
    expect(canUndo(s, 9999)).toBe(false);
  });

  it('取消不留痕；识别为空不发空消息', () => {
    let s = newVoiceSession(0);
    s = transition(s, 'listening', 0);
    s = applyPartial(s, [], 100);
    expect(s.partial).toBe('');
    s = transition(s, 'cancelled', 200);
    expect(s.state).toBe('cancelled');
    s = transition(s, 'idle', 300);
    expect(s.finalText).toBe('');
  });

  it('同意要带版本号，版本不符视为未同意', () => {
    expect(consentValid({ consentedAt: 'x', version: VOICE_CONSENT_VERSION })).toBe(true);
    expect(consentValid({ consentedAt: 'x', version: 'old' })).toBe(false);
    expect(consentValid(null)).toBe(false);
  });
});
