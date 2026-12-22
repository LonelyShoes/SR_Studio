import { describe, expect, it } from 'vitest';
import { CONCRETE_MIX } from '../../data/calculatorConstants.js';
import { concreteBoqItems, concreteElement, concreteTotals } from './concrete.js';

const blank = {
  currentType: 'sloof',
  inPanjang: '',
  inLebar: '',
  inTinggi: '',
  inJumlah: '1',
  inKolomLebar: '',
  inKolomTebal: '',
  inKolomTinggi: '',
  inKolomJumlah: '1',
  inPelatPanjang: '',
  inPelatLebar: '',
  inPelatTebal: '12',
  inPelatMetode: 'konvensional',
  inPelatJumlah: '1',
  inTanggaTinggi: '3.6',
  inTanggaLebar: '1.0',
  inTanggaTebalPelat: '12',
  inTanggaBordesArea: '1.0',
  inTanggaJumlah: '1',
  inDirectVol: '',
  inDirectJumlah: '1',
};

describe('kalkulator beton: elemen', () => {
  it('sloof 10 m × 15/20 cm ×2: volume & bekisting 2 sisi', () => {
    const el = concreteElement({ ...blank, inPanjang: '10', inLebar: '15', inTinggi: '20', inJumlah: '2' });
    expect(el.volume).toBeCloseTo(0.6, 10);
    expect(el.bekisting).toBeCloseTo(8, 10);
    expect(el).toMatchObject({ qty: 2, label: 'Sloof', dimText: '10 m × 15/20 cm' });
  });

  it('kolom 20/20 × 3,5 m ×4: bekisting 4 sisi', () => {
    const el = concreteElement({ ...blank, currentType: 'kolom', inKolomLebar: '20', inKolomTebal: '20', inKolomTinggi: '3.5', inKolomJumlah: '4' });
    expect(el.volume).toBeCloseTo(0.56, 10);
    expect(el.bekisting).toBeCloseTo(11.2, 10);
  });

  it('pelat bondek 6 × 5 m × 12 cm: bondek = luas, wiremesh per 10 m²', () => {
    const el = concreteElement({ ...blank, currentType: 'pelat', inPelatPanjang: '6', inPelatLebar: '5', inPelatMetode: 'bondek' });
    expect(el.volume).toBeCloseTo(3.6, 10);
    expect(el).toMatchObject({ bondek: 30, wiremesh: 3, bekisting: 0 });
  });

  it('tangga 3,6 m: 20 trap', () => {
    const el = concreteElement({ ...blank, currentType: 'tangga' });
    expect(el.dimText).toContain('20 Trap');
    // pelat miring √(6² + 3,6²) × 1 × 0,12 + 20 trap × ½ × 0,18 × 0,30 + bordes 1 × 0,12
    expect(el.volume).toBeCloseTo(Math.sqrt(48.96) * 0.12 + 0.54 + 0.12, 10);
  });

  it('validasi menjadi { error }', () => {
    expect(concreteElement({ ...blank, inPanjang: '10' }).error).toMatch(/panjang, lebar, dan tinggi/);
    expect(concreteElement({ ...blank, currentType: 'volume' }).error).toMatch(/volume beton/);
    expect(concreteElement({ ...blank, currentType: 'volume', inDirectVol: '2,5', inDirectJumlah: '2' }).volume).toBeCloseTo(5, 10);
  });
});

describe('kalkulator beton: total & item RAB', () => {
  const elements = [
    { volume: 2, bekisting: 10, bondek: 0, wiremesh: 0, isSharedBoundary: false },
    { volume: 1, bekisting: 4, bondek: 0, wiremesh: 0, isSharedBoundary: true },
  ];

  it('bahan K250 untuk 3 m³', () => {
    const t = concreteTotals({ currentMutu: 'K250', elements, clusterApplyMode: 'multiplied', clusterUnits: 1, clusterTypology: 'double', clusterRowUnits: 4 });
    expect(t.totalVolume).toBe(3);
    expect(t.semenKg).toBe(3 * CONCRETE_MIX.K250.semen);
    expect(t.semenZak).toBe(Math.ceil((3 * CONCRETE_MIX.K250.semen) / 40));
    expect(t.pasirM3).toBeCloseTo((3 * CONCRETE_MIX.K250.pasir) / 1400, 10);
    expect(t.totalBekisting).toBe(14);
    expect(t.pctSemen + t.pctPasir + t.pctKerikil).toBeCloseTo(100, 8);
  });

  it('cluster dinding bersama: elemen batas dikalikan (n+1)/(2n)', () => {
    const t = concreteTotals({ currentMutu: 'K250', elements, clusterApplyMode: 'multiplied', clusterUnits: 4, clusterTypology: 'shared', clusterRowUnits: 4 });
    expect(t.totalVolume).toBeCloseTo(2 * 4 + 1 * 4 * 0.625, 10);
    expect(t.volumeHematShared).toBeCloseTo(1.5, 10);
  });

  it('item RAB: semen (sak) dengan label cluster', () => {
    const t = concreteTotals({ currentMutu: 'K250', elements, clusterApplyMode: 'multiplied', clusterUnits: 1, clusterTypology: 'double', clusterRowUnits: 4 });
    const items = concreteBoqItems({
      ...t,
      currentMutu: 'K250',
      clusterTypology: 'double',
      sendSemen: true,
      sendPasir: false,
      sendKerikil: false,
      sendBondek: false,
      sendWiremesh: false,
      sendBekisting: true,
      agregatDispatchUnit: 'm3',
      hargaSemen: '70000',
      hargaPasir: '',
      hargaKerikil: '',
      hargaBondek: '',
      hargaWiremesh: '',
      hargaBekisting: '',
    });
    expect(items[0]).toMatchObject({ jumlah: t.semenZak, harga: 70000 });
    expect(items[1]).toMatchObject({ jumlah: 14, harga: 165000 });
  });
});
