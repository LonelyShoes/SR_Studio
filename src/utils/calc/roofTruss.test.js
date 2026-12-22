import { describe, expect, it } from 'vitest';
import { roofTrussBoqItems, roofTrussGeometry, roofTrussTakeoff } from './roofTruss.js';

// Bentang 8 m, kemiringan 30°, tritisan 0,8 m, bangunan 12 m, jarak kuda-kuda 1,5 m.
const dims = { L: 8, alpha: 30, O: 0.8, P: 12, S: 1.5 };
const options = {
  coveringType: 'metal_pasir',
  nokMode: 'auto',
  nokType: 'metal_pasir',
  nokManual: '',
  lisplangActive: true,
  lisplangMode: 'auto',
  lisplangType: 'grc_single',
  lisplangManual: '',
  lisplangSisiDepan: true,
  lisplangSisiBelakang: true,
  lisplangSisiKiri: true,
  lisplangSisiKanan: true,
  talangActive: true,
  talangType: 'pvc_kotak',
  talangLoc: 'both_eaves',
  talangManual: '',
};
const cos30 = Math.cos(Math.PI / 6);

describe('studio kuda-kuda: geometri', () => {
  it('king post: H = 4 tan 30°, batang atas 9,6 / cos 30°, web 4√3', () => {
    const g = roofTrussGeometry({ ...dims, trussType: 'king_post' });
    expect(g.H).toBeCloseTo(4 * Math.tan(Math.PI / 6), 10);
    expect(g.members).toHaveLength(8);
    expect(g.lenTopChord).toBeCloseTo(9.6 / cos30, 10);
    expect(g.lenBottomChord).toBeCloseTo(8, 10);
    expect(g.lenWeb).toBeCloseTo(4 * Math.sqrt(3), 10);
  });

  it('monopitch: 11 batang, puncak di sisi kanan', () => {
    const g = roofTrussGeometry({ L: 6, alpha: 15, O: 0.5, trussType: 'monopitch' });
    expect(g.members).toHaveLength(11);
    expect(g.H).toBeCloseTo(6 * Math.tan((15 * Math.PI) / 180), 10);
  });
});

describe('studio kuda-kuda: kebutuhan bahan', () => {
  const geometry = roofTrussGeometry({ ...dims, trussType: 'king_post' });
  const t = roofTrussTakeoff({ ...dims, ...options, trussType: 'king_post', trussGeometry: geometry });

  it('rangka C75 & reng', () => {
    expect(t.trussCount).toBe(9); // ⌊12 / 1,5⌋ + 1
    expect(t.slopeLength).toBeCloseTo(4.8 / cos30, 10);
    // 9 × 26,013 + bracing 48 + X-bracing 4√(1,5² + 7,68) = 294,72 m → ⌈× 1,05 / 6⌉
    expect(t.totalTrussC75Meters).toBeCloseTo(9 * (9.6 / cos30 + 8 + 4 * Math.sqrt(3)) + 48 + 4 * Math.sqrt(9.93), 8);
    expect(t.c75Batang).toBe(52);
    expect(t.totalRengLines).toBe(32); // (⌈5,54 / 0,385⌉ + 1) × 2 lereng
    expect(t.rengBatang).toBe(74); // 32 × 13,2 m × 1,05 / 6
    expect(t.roofArea).toBeCloseTo(2 * (4.8 / cos30) * 13.2, 8);
  });

  it('nok, lisplang, talang, sekrup', () => {
    expect(t.ridgeMeters).toBeCloseTo(13.2, 10);
    expect(t.nokPieces).toBe(17); // ⌈13,2 × 1,05 / 0,85⌉
    expect(t.lisplangLembar).toBe(21); // (2 × 13,2 + 2 × 11,09) × 1,05 / 2,44
    expect(t).toMatchObject({ talangBatang: 7, talangBracket: 40, talangCorong: 4, talangSambungan: 5, talangTutup: 4 });
    expect(t.screwsTruss).toBe(9 * 10 * 4 + 32);
    expect(t.totalScrews).toBe(Math.ceil((392 + 576 + 1025 + 126 + 120) * 1.05));
    expect(t.sekrupDus).toBe(3);
    expect(t.dynaboltRingbalk).toBe(36);
  });

  it('monopitch tanpa nok; talang satu sisi', () => {
    const g = roofTrussGeometry({ ...dims, trussType: 'monopitch' });
    const m = roofTrussTakeoff({ ...dims, ...options, trussType: 'monopitch', trussGeometry: g });
    expect(m.nokPieces).toBe(0);
    expect(m.talangMeters).toBeCloseTo(13.2, 10);
  });

  it('item RAB: C75 dikali unit cluster', () => {
    const items = roofTrussBoqItems({
      ...dims,
      trussType: 'king_post',
      coveringType: 'metal_pasir',
      materialTakeoff: t,
      clusterUnits: 2,
      hargaC75: '', hargaReng: '', hargaPenutup: '', hargaNok: '', hargaLisplang: '', hargaTalang: '', hargaSekrup: '',
      sekrupUnit: 'dus',
      sendC75: true, sendReng: false, sendCover: false, sendNok: false, sendLisplang: false, sendTalang: false, sendSekrup: false,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ satuan: 'Batang', jumlah: 104, harga: 99700 });
    expect(items[0].label).toContain('[Total 2 Unit Cluster]');
  });
});
