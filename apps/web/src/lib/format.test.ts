// SPDX-License-Identifier: GPL-3.0-or-later
// Biên lãi âm rất nhỏ làm tròn về 0 thì hiện "0%", không hiện "-0%".
import { describe, expect, it } from 'vitest';
import { pct, units } from './format.ts';

describe('pct, units không hiện -0', () => {
  it('pct', () => {
    expect(pct(-4)).toBe('0%');
    expect(pct(-0)).toBe('0%');
    expect(pct(7790)).toBe('77,9%');
    expect(pct(-1250)).toBe('-12,5%');
  });
  it('units', () => {
    expect(units(-0, 'bộ')).toBe('0 bộ');
  });
});
