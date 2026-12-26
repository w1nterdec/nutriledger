import { describe, expect, it } from 'vitest';
import { ringGeometry } from './ring-geometry';

const HIGH = 2370;

describe('Ring 区间口径', () => {
  it('未记录不画弧、不算偏多', () => {
    expect(ringGeometry(null, HIGH)).toEqual({ ratio: 0, over: false, overflow: 0 });
  });

  it('四舍五入到 3 位后符合各值预期', () => {
    const at = (v: number): number => Number(ringGeometry(v, HIGH).ratio.toFixed(3));
    expect(at(0)).toBe(0);
    expect(at(1050)).toBe(0.443);
    expect(at(2150)).toBe(0.907); // 目标值不在满环位置
    expect(at(2300)).toBe(0.97); // 区间内，不标偏多
    expect(at(2500)).toBe(1); // 超上限，弧封顶
  });

  it('只有超过上限才标偏多并给出超出量', () => {
    expect(ringGeometry(2300, HIGH).over).toBe(false);
    expect(ringGeometry(2370, HIGH).over).toBe(false);
    const over = ringGeometry(2500, HIGH);
    expect(over.over).toBe(true);
    expect(over.overflow).toBe(130);
  });

  it('异常输入不产生 NaN/Infinity', () => {
    expect(ringGeometry(Number.NaN, HIGH)).toEqual({ ratio: 0, over: false, overflow: 0 });
    expect(ringGeometry(Number.POSITIVE_INFINITY, HIGH).ratio).toBe(0);
    expect(ringGeometry(500, 0).ratio).toBe(1);
    expect(ringGeometry(-100, HIGH).ratio).toBe(0);
  });
});
