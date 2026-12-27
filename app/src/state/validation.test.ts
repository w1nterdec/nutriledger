import { describe, expect, it } from 'vitest';
import { LIMITS, validateGrams, validateName, validateNutrient } from './app';

describe('输入校验（P0-5）', () => {
  it('克数：非数字/越界都拒绝，边界值放行', () => {
    expect(validateGrams(100)).toBe(100);
    expect(validateGrams('100')).toBe(100);
    expect(validateGrams(LIMITS.gramsMin)).toBe(LIMITS.gramsMin);
    expect(validateGrams(LIMITS.gramsMax)).toBe(LIMITS.gramsMax);
    expect(() => validateGrams(0)).toThrow('克数');
    expect(() => validateGrams(LIMITS.gramsMax + 1)).toThrow('克数');
    expect(() => validateGrams(Number.NaN)).toThrow('克数');
    expect(() => validateGrams('abc')).toThrow('克数');
  });

  it('名称：空名与超长都拒绝，两端空白被裁掉', () => {
    expect(validateName('  番茄炒蛋 ')).toBe('番茄炒蛋');
    expect(() => validateName('   ')).toThrow('名称');
    expect(() => validateName('菜'.repeat(LIMITS.nameMax + 1))).toThrow('最多');
  });

  it('营养值：留空 = null（不是 0），负数与乱填拒绝', () => {
    expect(validateNutrient('')).toBeNull();
    expect(validateNutrient('12.5')).toBe(12.5);
    expect(validateNutrient('0')).toBe(0);
    expect(() => validateNutrient('-1')).toThrow('负');
    expect(() => validateNutrient('abc')).toThrow('数字');
  });
});
