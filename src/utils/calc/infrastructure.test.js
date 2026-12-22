import { describe, expect, it } from 'vitest';
import { infrastructureBoqItems, infrastructureCost, infrastructureQuantities } from './infrastructure.js';

const input = {
  pavingPanjang: '100',
  pavingLebar: '6',
  pavingAreaTambahan: '50',
  pavingType: 'bata_6',
  tebalAbuBatu: '0.05',
  tebalSirtu: '0.15',
  hitungKanstin: true,
  sisiKanstin: '2',
  panjangSaluran: '120',
  tipeSaluran: 'uditch_40',
  pakaiTutupUditch: true,
  panjangPagar: '240',
  tinggiPagar: '2.0',
  tipePagar: 'panel_beton',
};

describe('kalkulator infrastruktur kawasan', () => {
  it('paving, lapisan, kanstin', () => {
    const q = infrastructureQuantities(input);
    expect(q.totalLuasPaving).toBe(650);
    expect(q.totalPcsPaving).toBe(Math.ceil(650 * 44 * 1.03));
    expect(q.volAbuBatu).toBe(39); // 650 × 0,05 × 1,2
    expect(q.volSirtu).toBe(121.88); // 650 × 0,15 × 1,25
    expect(q.panjangKanstinMeter).toBe(200);
    expect(q.pcsKanstin).toBe(500);
  });

  it('saluran U-ditch 40 & pagar panel beton', () => {
    const q = infrastructureQuantities(input);
    expect(q.namaUditch).toContain('40×40');
    expect(q.batangUditch).toBe(100);
    expect(q.tutupUditch).toBe(200);
    expect(q.volGalianSaluran).toBe(43.2); // 120 × 0,6 × 0,6
    expect(q.panelPcs).toBe(100 * 5); // 100 bentang × 5 lembar (2 m / 0,4)
    expect(q.tiangKolomPcs).toBe(101);
  });

  it('jenis paving lain & biaya yang dicentang', () => {
    expect(infrastructureQuantities({ ...input, pavingType: 'grass_block' }).totalPcsPaving).toBe(Math.ceil(650 * 8.3 * 1.03));
    const calc = infrastructureQuantities(input);
    const cost = infrastructureCost({
      calc,
      hargaPaving: '100000',
      hargaAbuBatu: '0',
      hargaSirtu: '0',
      hargaKanstin: '10000',
      hargaUditch: '0',
      hargaTutupUditch: '0',
      hargaGalian: '0',
      hargaPagar: '0',
      hargaPosSatpam: '15000000',
      hargaGerbang: '0',
      lebarGerbang: '0',
      includePosSatpam: true,
      includeGerbang: false,
      sendPaving: true,
      sendAbuBatu: false,
      sendSirtu: false,
      sendKanstin: true,
      sendUditch: false,
      sendTutupUditch: false,
      sendGalianSaluran: false,
      sendPagarKawasan: false,
      sendPosSatpam: true,
      sendGerbangKawasan: false,
    });
    expect(cost).toBe(650 * 100000 + 500 * 10000 + 15000000);
  });

  it('item RAB: paving dengan luas di label', () => {
    const calc = infrastructureQuantities(input);
    const items = infrastructureBoqItems({
      calc,
      panjangSaluran: '120',
      tipeTutup: 'grill',
      tipePagar: 'panel_beton',
      tipePos: 'standar',
      includePosSatpam: false,
      includeGerbang: false,
      lebarGerbang: '0',
      hargaPaving: '',
      hargaAbuBatu: '',
      hargaSirtu: '',
      hargaKanstin: '',
      hargaUditch: '',
      hargaTutupUditch: '',
      hargaGalian: '',
      hargaPagar: '',
      hargaPosSatpam: '',
      hargaGerbang: '',
      sendPaving: true,
      sendAbuBatu: false,
      sendSirtu: false,
      sendKanstin: false,
      sendUditch: true,
      sendTutupUditch: false,
      sendGalianSaluran: false,
      sendPagarKawasan: false,
      sendPosSatpam: false,
      sendGerbangKawasan: false,
    });
    expect(items[0]).toMatchObject({ satuan: 'm²', jumlah: 650 });
    expect(items[0].label).toContain('Luas 650.0 m²');
    expect(items[1].jumlah).toBe(100);
  });
});
