import { describe, expect, it } from 'vitest';
import { formatBytes, last7DaysUsage } from './DataPanel';
import type { UsageSummary } from '../agent/store';

function summary(byDay: UsageSummary['byDay']): UsageSummary {
  return { calls: 0, promptTokens: 0, completionTokens: 0, images: 0, failed: 0, byDay };
}

/** 与 DataPanel 同口径的本地日键（今天往回数 delta 天） */
function dayKey(delta: number): string {
  const d = new Date();
  d.setDate(d.getDate() - delta);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

describe('DataPanel 统计口径', () => {
  it('近 7 天含今天与第 6 天，不含第 7 天及更早', () => {
    const s = summary({
      [dayKey(0)]: { calls: 1, promptTokens: 10, completionTokens: 5 },
      [dayKey(6)]: { calls: 2, promptTokens: 20, completionTokens: 8 },
      [dayKey(7)]: { calls: 100, promptTokens: 1000, completionTokens: 500 },
      [dayKey(30)]: { calls: 7, promptTokens: 70, completionTokens: 7 },
    });
    expect(last7DaysUsage(s)).toEqual({ calls: 3, promptTokens: 30, completionTokens: 13 });
  });

  it('空用量返回全 0', () => {
    expect(last7DaysUsage(summary({}))).toEqual({ calls: 0, promptTokens: 0, completionTokens: 0 });
  });

  it('formatBytes 分档与缺失值', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1023)).toBe('1023 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
