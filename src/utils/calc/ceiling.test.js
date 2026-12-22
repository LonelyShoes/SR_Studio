import { describe, expect, it } from 'vitest';
import { ceilingBoqItems, ceilingRoomQuantities, ceilingSegmentTotals, ceilingSummary } from './ceiling.js';

const settings = {
  jarakUtama: '120',
  jarakPembagi: '60',
  panjangBatangHollow: '4',
  skrupPerTitikRangka: '2',
  jarakGantung: '120',
  dropTinggi: '0.3',
  allowanceKawat: '0.3',
  luasLembar: '2.88',
  wasteLembar: '10',
  skrupPerLembar: '30',
  jenisPenutup: 'gypsum',
  hitungCompound: true,
  koefCompound: '0.35',
  koefTape: '1.1',
  tipePenggantung: 'kawat',
  panjangBatangLis: '4',
  lisCustomMode: 'auto',
  lisCustomMeter: '',
  hitungLis: true,
};

describe('kalkulator plafond: segmen & ruangan', () => {
  it('segmen: luas dijumlah; keliling multi-segmen × 0,75', () => {
    expect(ceilingSegmentTotals([])).toEqual({ luas: 0, keliling: 0 });
    expect(ceilingSegmentTotals([{ luas: 20, keliling: 18 }])).toEqual({ luas: 20, keliling: 18 });
    expect(ceilingSegmentTotals([{ luas: 20, keliling: 18 }, { luas: 10, keliling: 14 }])).toEqual({ luas: 30, keliling: 24 });
  });

  it('ruangan 20 m², keliling 18 m, gypsum, penggantung kawat', () => {
    const q = ceilingRoomQuantities({ ...settings, luas: 20, keliling: 18 });
    expect(q.jumlahLembar).toBe(8); // ⌈20 × 1,1 / 2,88⌉
    expect(q.batangUtama).toBe(5); // ⌈(20/1,2)/4⌉
    expect(q.batangPembagi).toBe(9); // ⌈(20/0,6)/4⌉
    expect(q.totalBatangRangka).toBe(14);
    expect(q.skrupRangkaTotal).toBe(56); // ⌈20/1,2/0,6 × 2⌉
    expect(q.skrupPenutupTotal).toBe(240);
    expect(q.titikGantung).toBe(14); // ⌈20/1,2/1,2⌉
    expect(q.panjangKawat).toBeCloseTo(8.4, 10);
    expect(q.fischerTotal).toBe(14);
    expect(q).toMatchObject({ useCompound: true, compoundKg: 7, panjangLisEfektif: 18, batangLis: 5 });
    expect(q.tapeM).toBeCloseTo(22, 10);
  });

  it('penggantung hollow, penutup non-gypsum, lis manual', () => {
    const q = ceilingRoomQuantities({ ...settings, luas: 20, keliling: 18, tipePenggantung: 'hollow', jenisPenutup: 'pvc', lisCustomMode: 'custom', lisCustomMeter: '25' });
    expect(q.panjangKawat).toBe(0);
    expect(q.panjangHollowPenggantung).toBeCloseTo(5.6, 10); // 14 × (0,3 + 0,1)
    expect(q.batangHollowPenggantung).toBe(2);
    expect(q).toMatchObject({ useCompound: false, compoundKg: 0, tapeM: 0, panjangLisEfektif: 25, batangLis: 7 });
  });
});

describe('kalkulator plafond: ringkasan & item RAB', () => {
  const room = { ...ceilingRoomQuantities({ ...settings, luas: 20, keliling: 18 }), luas: 20, keliling: 18 };
  const options = {
    dusSkrupPcs: '1000',
    boxFischerPcs: '100',
    beratKawatPerM: '0.02',
    sakCompoundKg: '25',
    rollTapeM: '75',
    hargaPenutup: '65000',
    hargaRangka: '45000',
    hargaPenggantungKawat: '',
    hargaPenggantungHollow: '',
    hargaSkrupDus: '',
    hargaFischerBox: '',
    hargaCompoundSak: '',
    hargaTapeRoll: '',
    hargaLisBatang: '',
  };

  it('dua ruangan: jumlah, kemasan, biaya', () => {
    const summary = ceilingSummary({ daftarRuangan: [room, room], ...options });
    expect(summary).toMatchObject({ totalLuas: 40, totalLembar: 16, totalBatangRangka: 28, totalSkrupAll: 592, totalDusSkrup: 1, totalFischer: 28, totalBoxFischer: 1, totalSakCompound: 1, totalRollTape: 1, hasCompound: true });
    expect(summary.totalKawatKg).toBeCloseTo(16.8 * 0.02, 10);
    expect(summary.totalEstimasiBiaya).toBe(16 * 65000 + 28 * 45000);
  });

  it('item RAB dikalikan unit cluster', () => {
    const summary = ceilingSummary({ daftarRuangan: [room], ...options });
    const items = ceilingBoqItems({
      ...options,
      summary,
      clusterApplyMode: 'multiplied',
      clusterUnits: 2,
      jenisPenutup: 'gypsum',
      tipePenggantung: 'kawat',
      sendPenutup: true,
      sendRangka: true,
      sendPenggantung: false,
      sendSkrup: false,
      sendFischer: false,
      sendCompound: false,
      sendTape: false,
      sendLis: false,
    });
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items[0]).toMatchObject({ category: 'plafond', jumlah: 16, harga: 65000 });
    expect(items[0].label).toMatch(/\[x2 Unit Cluster\]$/);
    expect(items[1]).toMatchObject({ jumlah: 28, harga: 45000 });
  });
});
