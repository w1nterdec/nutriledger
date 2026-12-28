import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../db/memoryDb';
import { migrate } from '../db/migrate';
import {
  applyPartial,
  canUndo,
  clamp,
  clampPauseMs,
  consentValid,
  newVoiceSession,
  PAUSE_AUTO_SEND_MS,
  PAUSE_MAX_MS,
  PAUSE_MIN_MS,
  PAUSE_SETTING_KEY,
  readPauseMs,
  savePauseMs,
  shouldAutoSend,
  transition,
  VOICE_CONSENT_VERSION,
  UNDO_WINDOW_MS,
} from './voice';

async function fresh() {
  const db = await openMemoryDb();
  await migrate(db);
  return db;
}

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

describe('S5 停顿阈值设置', () => {
  it('clamp 收敛：非数字回落默认，越界截到边界', () => {
    expect(clampPauseMs(undefined)).toBe(PAUSE_AUTO_SEND_MS);
    expect(clampPauseMs(Number.NaN)).toBe(PAUSE_AUTO_SEND_MS);
    expect(clampPauseMs('abc')).toBe(PAUSE_AUTO_SEND_MS);
    expect(clampPauseMs(null)).toBe(PAUSE_AUTO_SEND_MS);
    expect(clampPauseMs(500)).toBe(PAUSE_MIN_MS);
    expect(clampPauseMs(799)).toBe(PAUSE_MIN_MS);
    expect(clampPauseMs(PAUSE_MIN_MS)).toBe(PAUSE_MIN_MS);
    expect(clampPauseMs(PAUSE_MAX_MS)).toBe(PAUSE_MAX_MS);
    expect(clampPauseMs(3001)).toBe(PAUSE_MAX_MS);
    expect(clampPauseMs(99999)).toBe(PAUSE_MAX_MS);
    expect(clampPauseMs(1500)).toBe(1500);
    expect(clampPauseMs('1600')).toBe(1600);
    expect(clampPauseMs('   ')).toBe(PAUSE_AUTO_SEND_MS);
  });

  it('clamp 与 clampPauseMs 是同一实现', () => {
    expect(clamp).toBe(clampPauseMs);
  });

  it('无设置时回落默认 1200', async () => {
    const db = await fresh();
    expect(await readPauseMs(db)).toBe(PAUSE_AUTO_SEND_MS);
    await db.close();
  });

  it('读设置：区间内原样，越界收敛，坏值回落默认', async () => {
    const db = await fresh();
    const cases: readonly (readonly [string, number])[] = [
      ['800', PAUSE_MIN_MS],
      ['2000', 2000],
      ['3000', PAUSE_MAX_MS],
      ['100', PAUSE_MIN_MS],
      ['99999', PAUSE_MAX_MS],
      ['abc', PAUSE_AUTO_SEND_MS],
    ];
    for (const [raw, expected] of cases) {
      await db.run('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)', [
        PAUSE_SETTING_KEY,
        raw,
        new Date().toISOString(),
      ]);
      expect(await readPauseMs(db)).toBe(expected);
    }
    await db.close();
  });

  it('savePauseMs 先收敛再落库，readPauseMs 读回一致', async () => {
    const db = await fresh();
    expect(await savePauseMs(db, 400)).toBe(PAUSE_MIN_MS);
    expect(await readPauseMs(db)).toBe(PAUSE_MIN_MS);
    expect(await savePauseMs(db, 2500)).toBe(2500);
    expect(await readPauseMs(db)).toBe(2500);
    expect(await savePauseMs(db, '坏值')).toBe(PAUSE_AUTO_SEND_MS);
    expect(await readPauseMs(db)).toBe(PAUSE_AUTO_SEND_MS);
    await db.close();
  });

  it('读到的阈值真的参与自动发送判定（800 边界）', async () => {
    const db = await fresh();
    await savePauseMs(db, PAUSE_MIN_MS);
    const threshold = await readPauseMs(db);
    expect(threshold).toBe(PAUSE_MIN_MS);
    let s = newVoiceSession(0);
    s = transition(s, 'listening', 0);
    s = applyPartial(s, ['吃了个苹果'], 100);
    expect(shouldAutoSend(s, 100 + threshold - 1, threshold)).toBe(false);
    expect(shouldAutoSend(s, 100 + threshold, threshold)).toBe(true);
    await db.close();
  });

  it('设置里写 3000 时，默认 1200 的判定不再触发', async () => {
    const db = await fresh();
    await savePauseMs(db, PAUSE_MAX_MS);
    const threshold = await readPauseMs(db);
    let s = newVoiceSession(0);
    s = transition(s, 'listening', 0);
    s = applyPartial(s, ['吃了个苹果'], 100);
    expect(shouldAutoSend(s, 100 + PAUSE_AUTO_SEND_MS, threshold)).toBe(false);
    expect(shouldAutoSend(s, 100 + threshold, threshold)).toBe(true);
    await db.close();
  });
});
