import { describe, expect, it } from 'vitest';
import { buildBorepileItem, buildFootplatItem } from './foundationCalc.js';
import { calcRebarWeightPerM } from './formatters.js';

const footplat = {
  fpList: [],
  fpNama: '',
  fpP: '1.2',
  fpL: '1',
  fpT: '0.25',
  fpJumlah: '1',
  fpMutu: 'K250',
  inFpIsBoundary: false,
  fpDiaX: '12',
  fpJarakX: '200',
  fpDiaY: '12',
  fpJarakY: '200',
  fpTLeher: false,
  fpLeherLebar: '',
  fpLeherTebal: '',
  fpLeherTinggi: '',
  fpLeherDiaUtama: '13',
  fpLeherJmlUtama: '4',
  fpLeherDiaSeng: '8',
  fpLeherJarakSeng: '200',
};

describe('footplat (kalkulator pondasi)', () => {
  it('1,2 × 1 m D12-200: arah Y ⌊1,2 / 0,2⌋ + 1 = 7 batang (dulu 6 karena galat floating point)', () => {
    const item = buildFootplatItem(footplat);
    // arah X: 6 batang × 1,2 m; arah Y: 7 batang × 1,0 m; dua lapis
    expect(item.besiTotal).toBeCloseTo((6 * 1.2 * 2 + 7 * 1 * 2) * calcRebarWeightPerM(12), 10);
    expect(item.volTotal).toBeCloseTo(0.3, 10);
    expect(item).toMatchObject({ nama: 'Tipe 1', p: 1.2, l: 1, t: 0.25, jumlah: 1, dimText: '1.2×1×0.25 m' });
  });

  it('leher 0,3 × 0,3 × 1,2 m sengkang Ø8-200: 7 sengkang, tulangan utama tinggi + 0,40 m', () => {
    const item = buildFootplatItem({ ...footplat, fpTLeher: true, fpLeherLebar: '0.3', fpLeherTebal: '0.3', fpLeherTinggi: '1.2' });
    const leher = 4 * 1.6 * calcRebarWeightPerM(13) + 7 * (2 * 0.22 + 2 * 0.22) * calcRebarWeightPerM(8);
    const pelat = (6 * 1.2 * 2 + 7 * 1 * 2) * calcRebarWeightPerM(12);
    expect(item.besiTotal).toBeCloseTo(pelat + leher, 10);
    expect(item.volTotal).toBeCloseTo(0.3 + 0.3 * 0.3 * 1.2, 10);
    expect(item.dimText).toBe('1.2×1×0.25 m + Leher 0.3×0.3×1.2m');
  });

  it('ukuran tidak sah → { error }; nama lanjut dari daftar', () => {
    expect(buildFootplatItem({ ...footplat, fpT: '' }).error).toMatch(/panjang, lebar, dan tebal/);
    expect(buildFootplatItem({ ...footplat, fpList: [{}, {}] }).nama).toBe('Tipe 3');
  });
});

describe('bore pile (kalkulator pondasi)', () => {
  it('spiral 4,2 m @150 mm: 28 lilitan (dulu 29 — 4,2 / 0,15 = 28,000000000000004)', () => {
    const item = buildBorepileItem({ nama: '', seq: 1, diameter: '40', kedalaman: '4.2', jumlah: '1', mutu: 'K225', diaUtama: '16', jmlUtama: '0', panjangUtama: '', diaSpiral: '8', jarakSpiral: '150' });
    expect(item.besiTotal).toBeCloseTo(28 * Math.PI * (0.4 - 0.15) * calcRebarWeightPerM(8), 10);
  });
});
