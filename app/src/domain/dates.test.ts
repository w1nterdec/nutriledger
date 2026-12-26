import { describe, expect, it } from 'vitest';
import { addDays, isFutureLocalDay, localDate, localIso } from './dates';

describe('本地日与日界', () => {
  it('同一天内不同时刻归同一 local_date', () => {
    const a = new Date(2026, 11, 26, 0, 5);
    const b = new Date(2026, 11, 26, 23, 55);
    expect(localDate(a)).toBe('2026-12-26');
    expect(localDate(b)).toBe('2026-12-26');
  });

  it('日界偏移：凌晨 2 点算前一天（边界 180 分钟）', () => {
    const early = new Date(2026, 11, 27, 2, 0);
    expect(localDate(early, 0)).toBe('2026-12-27');
    expect(localDate(early, 180)).toBe('2026-12-26');
    const noon = new Date(2026, 11, 27, 12, 0);
    expect(localDate(noon, 180)).toBe('2026-12-27');
  });

  it('加减天跨月跨年', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('未来日期判定', () => {
    const now = new Date(2026, 11, 26, 12, 0);
    expect(isFutureLocalDay('2026-12-27', now)).toBe(true);
    expect(isFutureLocalDay('2026-12-26', now)).toBe(false);
  });

  it('localIso 是无时区的本地时间串', () => {
    expect(localIso(new Date(2026, 0, 2, 3, 4, 5))).toBe('2026-01-02T03:04:05');
  });
});
