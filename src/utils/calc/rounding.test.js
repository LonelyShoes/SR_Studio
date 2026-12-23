import { describe, expect, it } from 'vitest';
import { ceilQty, countBySpacing, floorQty } from './rounding.js';

describe('pembulatan jumlah kebal galat floating point', () => {
  it('kasus galat nyata di JavaScript', () => {
    expect(Math.floor(1.2 / 0.2)).toBe(5); // bukti galat bawaan
    expect(floorQty(1.2 / 0.2)).toBe(6);
    expect(Math.ceil(0.07 * 100)).toBe(8); // bukti galat bawaan: 7,000000000000001
    expect(ceilQty(0.07 * 100)).toBe(7);
    expect(ceilQty((0.1 * 3) / 0.1)).toBe(3);
  });

  it('nilai yang memang tidak bulat tetap dibulatkan seperti biasa', () => {
    expect(ceilQty(2.0001)).toBe(3);
    expect(floorQty(5.9999)).toBe(5);
    expect(ceilQty(162.042)).toBe(163);
    expect(floorQty(6.666)).toBe(6);
    expect(ceilQty(0)).toBe(0);
    expect(ceilQty(4)).toBe(4);
    expect(Number.isNaN(ceilQty(NaN))).toBe(true);
  });

  it('jumlah per jarak: ⌊L / s⌋ + 1 termasuk kedua ujung', () => {
    expect(countBySpacing(1.2, 0.2)).toBe(7); // Math.floor memberi 6
    expect(countBySpacing(1, 0.15)).toBe(7);
    expect(countBySpacing(4, 0.15)).toBe(27);
    expect(countBySpacing(12, 1.2)).toBe(11);
    expect(countBySpacing(0.7, 0.1)).toBe(8); // 0,7 / 0,1 = 6,999999999999999
  });
});
