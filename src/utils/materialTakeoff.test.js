import { describe, expect, it } from 'vitest';
import { blankState } from './normalize.js';
import { calculateMaterialTakeoff, canonicalUnit } from './materialTakeoff.js';

describe('BOM: satuan baku', () => {
  it('m3/m³ dan m2/m² disatukan', () => {
    expect(canonicalUnit('m3')).toBe('m³');
    expect(canonicalUnit(' M3 ')).toBe('m³');
    expect(canonicalUnit('m^2')).toBe('m²');
    expect(canonicalUnit('sak')).toBe('sak');
  });

  it('pasir dari analisa SNI (m³) dan belanja langsung (m3) menjadi satu baris', () => {
    const state = blankState('2026-12-01');
    const cat = state.categories[1];
    cat.items.push({ id: 'x2', uraian: 'Pasangan dinding bata merah 1:4', satuan: 'm2', harga: 150000, volume: 20 });
    cat.items.push({ id: 'x3', uraian: 'Pasir Pasang', satuan: 'm3', harga: 380000, volume: 5 });
    const pasir = calculateMaterialTakeoff(state).materials.filter((m) => m.name === 'Pasir Pasang');
    expect(pasir).toHaveLength(1);
    expect(pasir[0].unit).toBe('m³');
    expect(pasir[0].quantity).toBeCloseTo(5.86, 2);
  });
});

describe('BOM: harga dinamis peka satuan', () => {
  it('harga semen per sak di RAB tidak dipakai sebagai harga per kg', () => {
    const state = blankState('2026-12-01');
    const cat = state.categories[1];
    cat.items.push({ id: 'x1', uraian: 'Semen Portland (PC)', satuan: 'sak', harga: 70000, volume: 100 });
    cat.items.push({ id: 'x2', uraian: 'Pasangan dinding bata merah 1:4', satuan: 'm2', harga: 150000, volume: 20 });
    const semen = calculateMaterialTakeoff(state).materials.find((m) => m.name.startsWith('Semen Portland'));
    expect(semen.unit).toBe('sak');
    expect(semen.quantity).toBe(106);
    // 100 sak × 70.000 + 230 kg × (70.000 / 40)
    expect(semen.estimatedCost).toBe(7000000 + 230 * 1750);
  });
});
