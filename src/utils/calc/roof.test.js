import { describe, expect, it } from 'vitest';
import { roofBoqItems, roofCost, roofQuantities } from './roof.js';

// Bangunan 10 × 8 m, tritisan 0,5 m (efektif 11 × 9 m), kemiringan 30°.
const base = {
  lVal: 10,
  wVal: 8,
  oVal: 0.5,
  pVal: 30,
  roofType: 'pelana',
  coveringType: 'metal_pasir',
  clusterApplyMode: 'single',
  clusterUnits: 1,
  lisplangMode: 'auto',
  lisplangSisiDepan: true,
  lisplangSisiBelakang: true,
  lisplangSisiKiri: true,
  lisplangSisiKanan: true,
  lisplangManualMeter: '',
  nokMode: 'auto',
  nokManualMeter: '',
  talangManualMeter: '',
};

describe('kalkulator atap: geometri & bahan', () => {
  it('pelana 30°: luas miring 99 / cos 30° = 114,32 m² dan bahan', () => {
    const q = roofQuantities(base);
    expect(q.flatArea).toBe(99);
    expect(q.slopedArea).toBe(114.32);
    expect(q.ridgeLength).toBe(11);
    // 114,315 × 4,2 × 1,05 = 504,13 m' → 85 batang 6 m; reng 384,10 m' → 65 batang
    expect(q.trussBatang).toBe(85);
    expect(q.rengBatang).toBe(65);
    expect(q.coveringQty).toBe(163); // ⌈114,315 × 1,35 × 1,05⌉ lembar
    expect(q.coveringUnit).toBe('Lembar');
    expect(q.nokQty).toBe(13); // ⌈11 / 0,9⌉
    expect(q.perimeterLisplang).toBe(42.78); // 2 × 11 + 4 × 9 / (2 cos 30°)
    expect(q.lisplangQty).toBe(18);
    expect(q.sekrupQty).toBe(2287);
  });

  it('limasan: nok = bubungan utama + 4 jurai; lisplang keliling', () => {
    const q = roofQuantities({ ...base, roofType: 'limasan' });
    // utama 11 − 9 = 2; jurai √(4,5² + 4,5² + (4,5 tan 30°)²) = √47,25
    expect(q.ridgeLength).toBeCloseTo(2 + 4 * Math.sqrt(47.25), 2);
    expect(q.nokQty).toBe(33);
    expect(q.perimeterLisplang).toBe(40);
    expect(q.lisplangQty).toBe(17);
  });

  it('atap datar tanpa nok; dimensi kosong → semua nol', () => {
    expect(roofQuantities({ ...base, roofType: 'datar' }).nokQty).toBe(0);
    const empty = roofQuantities({ ...base, lVal: 0 });
    expect(empty).toMatchObject({ slopedArea: 0, trussBatang: 0, coveringQty: 0 });
  });

  it('lisplang per sisi & nok manual', () => {
    const q = roofQuantities({ ...base, lisplangMode: 'sides', lisplangSisiBelakang: false, lisplangSisiKanan: false, nokMode: 'manual', nokManualMeter: '10' });
    // depan 11 + sisi kiri miring 9 / cos 30° = 21,39 m' → 9 lembar
    expect(q.lisplangQty).toBe(9);
    expect(q.nokQty).toBe(12);
  });

  it('cluster 3 unit: jumlah bahan dikali 3', () => {
    const q = roofQuantities({ ...base, clusterApplyMode: 'multiplied', clusterUnits: 3 });
    expect(q.trussBatang).toBe(255);
    expect(q.slopedArea).toBe(342.95);
  });
});

describe('kalkulator atap: biaya & item RAB', () => {
  const prices = {
    hargaTrussC75: '100000',
    hargaRengR32: '50000',
    hargaPenutup: '40000',
    hargaNok: '30000',
    hargaLisplang: '60000',
    hargaSekrup: '50000',
    hargaTalang: '0',
  };
  const none = { sendTruss: false, sendReng: false, sendCovering: false, sendNok: false, sendLisplang: false, sendSekrup: false, sendTalang: false };

  it('biaya: rangka + sekrup per dus (⌈2.287 / 500⌉ = 5)', () => {
    const calc = roofQuantities(base);
    expect(roofCost({ ...prices, ...none, calc, sendTruss: true, sendSekrup: true, sekrupDispatchUnit: 'dus' })).toBe(85 * 100000 + 5 * 50000);
  });

  it('item RAB: penutup dengan kemiringan & sekrup per dus', () => {
    const calc = roofQuantities(base);
    const items = roofBoqItems({ ...prices, ...none, calc, pVal: 30, sendCovering: true, sendSekrup: true, sekrupDispatchUnit: 'dus' });
    expect(items[0]).toMatchObject({ label: 'Genteng Metal Berpasir 2×4 Daun (Kemiringan 30°)', satuan: 'Lembar', jumlah: 163 });
    expect(items[1]).toMatchObject({ satuan: 'Dus', jumlah: 5 });
  });
});
