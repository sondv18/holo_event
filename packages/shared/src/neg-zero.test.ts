// SPDX-License-Identifier: GPL-3.0-or-later
// Số 0 mang dấu âm (vd. 0 × -1, làm tròn số âm rất nhỏ) không được hiện "-0 ₫" / "-0".
import { describe, expect, it } from 'vitest';
import { formatMoney, formatNumber, formatQty, noNegZero } from './index.ts';

describe('định dạng không hiện -0', () => {
  it('tiền', () => {
    expect(formatMoney(-0)).toBe('0 ₫');
    expect(formatMoney(0 * -5)).toBe('0 ₫');
    expect(formatMoney(-0.4)).toBe('0 ₫');
    expect(formatMoney(-1500)).toMatch(/^-1\.500 ₫$/);
  });
  it('số và số lượng', () => {
    expect(formatNumber(-0)).toBe('0');
    expect(formatQty(-0)).toBe('0');
    expect(formatQty(-0.2)).toBe('0');
    expect(formatQty(-1500)).toBe('-1,5');
    expect(Object.is(noNegZero(-0), 0)).toBe(true);
  });
});
