import { describe, expect, it } from 'vitest';
import { TILE_DATA } from '../../data/calculatorConstants.js';
import { floorBoqItems, floorQuantities } from './floor.js';

const tile = TILE_DATA.interior.sizes['40x40']; // 0,4 × 0,4 m, 6 pcs/dus, perekat 4,5 kg/m², nat 2×8 mm
const base = {
  luas: '50',
  tile,
  clusterUnits: 1,
  clusterApplyMode: 'multiplied',
  inWpArea: '',
  inNosingSteps: '',
  inNosingWidth: '1.0',
  hitungPlint: true,
  plintMode: 'auto',
  plintPanjangRuang: '',
  plintLebarRuang: '',
  plintBukaanPintu: '0.9',
  plintManualMeter: '',
  plintSisiDepan: true,
  plintSisiBelakang: true,
  plintSisiKiri: true,
  plintSisiKanan: true,
};

describe('kalkulator lantai: besaran', () => {
  it('keramik, dus, adukan dasar, perekat, nat (50 m², 40×40)', () => {
    const q = floorQuantities(base);
    expect(q.tileAreaM2).toBeCloseTo(0.16, 10);
    expect(q.pcs).toBe(313); // ⌈50 / 0,16⌉
    expect(q.dus).toBe(53); // ⌈313 / 6⌉
    expect(q.semenKg).toBe(500);
    expect(q.semenZak).toBe(13);
    expect(q.pasirM3).toBeCloseTo(2.25, 10);
    expect(q.pasirKg).toBeCloseTo(3150, 6);
    expect(q.mortarKg).toBe(225);
    expect(q.mortarZak).toBe(6);
    // ((p + l)/(p·l)) × 0,002 × 0,008 × luas × 1600
    expect(q.natKg).toBeCloseTo((0.8 / 0.16) * 0.002 * 0.008 * 50 * 1600, 10);
  });

  it('plint: keliling ruang (otomatis dari luas), sisi terpilih, manual', () => {
    const side = Math.sqrt(50);
    expect(floorQuantities(base).plintMeterVal).toBeCloseTo(4 * side - 0.9, 10);
    expect(floorQuantities({ ...base, plintPanjangRuang: '10', plintLebarRuang: '5' }).plintMeterVal).toBeCloseTo(29.1, 10);
    expect(floorQuantities({ ...base, plintMode: 'sides', plintPanjangRuang: '10', plintLebarRuang: '5', plintSisiKiri: false }).plintMeterVal).toBeCloseTo(24.1, 10);
    expect(floorQuantities({ ...base, plintMode: 'manual', plintManualMeter: '12' }).plintPcs).toBe(30);
    expect(floorQuantities({ ...base, hitungPlint: false }).plintMeterVal).toBe(0);
  });

  it('cluster, waterproofing & nosing', () => {
    const q = floorQuantities({ ...base, clusterUnits: 3, inWpArea: '10', inNosingSteps: '14', inNosingWidth: '1.2' });
    expect(q.luasVal).toBe(150);
    expect(q.wpKg).toBe(45); // 30 m² × 1,5 kg
    expect(q.wpSets).toBe(2);
    expect(q.nosingMeter).toBeCloseTo(14 * 1.2 * 3, 10);
    expect(floorQuantities({ ...base, clusterUnits: 3, clusterApplyMode: 'single' }).luasVal).toBe(50);
  });
});

describe('kalkulator lantai: item ke RAB', () => {
  const options = {
    hargaKeramik: '',
    hargaSemen: '',
    hargaPasir: '',
    hargaMortar: '',
    hargaNat: '',
    hargaWaterproofing: '285000',
    hargaNosing: '45000',
    hargaPlint: '25000',
    catData: TILE_DATA.interior,
    activeSize: '40x40',
    tile,
    sendKeramikPcs: true,
    sendKeramikDus: false,
    sendSemen: false,
    sendPasir: false,
    sendMortar: false,
    sendNat: false,
    mortarUnit: 'sak',
    natUnit: 'bungkus',
    hitungPlint: true,
    sendPlint: true,
    sendWaterproofing: true,
    sendNosing: true,
  };

  it('centangan bawaan: keramik (pcs) & plint; waterproofing/nosing hanya bila ada isian', () => {
    const items = floorBoqItems(floorQuantities(base), options);
    expect(items.map((item) => [item.label, item.satuan, item.jumlah])).toEqual([
      [expect.stringContaining('Keramik Lantai Interior 40×40 cm'), expect.any(String), 313],
      [expect.stringMatching(/Plint/i), expect.any(String), expect.any(Number)],
    ]);
  });

  it('semua bahan: jumlah sesuai besaran', () => {
    const q = floorQuantities({ ...base, inWpArea: '10', inNosingSteps: '14' });
    const items = floorBoqItems(q, { ...options, sendKeramikDus: true, sendSemen: true, sendPasir: true, sendMortar: true, sendNat: true });
    const byUnit = Object.fromEntries(items.map((item) => [`${item.satuan}:${item.label.split(' ')[0]}`, item.jumlah]));
    expect(items.length).toBe(9);
    expect(Object.values(byUnit)).toContain(53); // dus
    expect(items.find((item) => /Waterproof/i.test(item.label)).jumlah).toBe(1); // 15 kg → 1 set 25 kg
    expect(items.find((item) => /Nosing/i.test(item.label)).jumlah).toBe(Math.ceil((14 * 1.05) / 2.7));
  });
});
