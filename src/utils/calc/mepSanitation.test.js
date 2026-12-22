import { describe, expect, it } from 'vitest';
import { mepBoqItems, mepCircuit, mepTotals, sanitationBoqItems, sanitationTotals } from './mepSanitation.js';

const circuitForm = {
  daftarSirkuit: [],
  cNama: '',
  cJenisKabel: 'nym_2x1.5',
  cMcbAmp: '6',
  cFeederDist: '8',
  cSpanDist: '3',
  cTitikLampu: '4',
  cTitikSaklarTunggal: '2',
  cTitikSaklarGanda: '',
  cTitikSaklarTriple: '',
  cTitikStopKontak: '3',
  cTitikStopKontakAC: '',
  cDropSaklar: '',
  cDropSK: '',
};

const noPrices = {
  hargaKabel2x15: '', hargaKabel3x15: '', hargaKabel3x25: '', hargaKabel3x4: '', hargaPipaKonduit: '',
  hargaSaklarTunggal: '', hargaSaklarGanda: '', hargaSaklarTriple: '', hargaStopKontak: '', hargaStopKontakAC: '',
  hargaFittingLampu: '', hargaLampuLED: '', hargaMcbBox: '', hargaMcbUnit: '', hargaInbowDus: '', hargaTDus: '',
};

const circuits = [
  { jenisKabel: 'nym_2x1.5', panjangKabelRaw: 46.75, titikLampu: 4, titikSaklarTunggal: 2, titikSaklarGanda: 0, titikSaklarTriple: 0, titikStopKontak: 3, titikStopKontakAC: 0 },
  { jenisKabel: 'nym_3x2.5', panjangKabelRaw: 20, titikLampu: 0, titikSaklarTunggal: 0, titikSaklarGanda: 0, titikSaklarTriple: 0, titikStopKontak: 2, titikStopKontakAC: 1 },
];

describe('kalkulator MEP', () => {
  it('panjang kabel sirkuit: (feeder + bentang antar titik + jatuhan) × 1,10', () => {
    const c = mepCircuit(circuitForm);
    // 9 titik → 8 bentang × 3 m + feeder 8 = 32; jatuhan saklar 2 × 1,5 + stop kontak 3 × 2,5 = 10,5
    expect(c.panjangKabelRaw).toBeCloseTo((32 + 10.5) * 1.1, 10);
    expect(c).toMatchObject({ nama: 'Grup 1', titikLampu: 4, titikStopKontak: 3, dropSaklar: 1.5, dropSK: 2.5 });
  });

  it('sirkuit tanpa titik beban → { error }', () => {
    const c = mepCircuit({ ...circuitForm, cTitikLampu: '', cTitikSaklarTunggal: '', cTitikStopKontak: '' });
    expect(c.error).toMatch(/minimal satu titik beban/);
  });

  it('rekap: konduit per 3 m, inbow/T-dus, MCB grup + utama, biaya', () => {
    const t = mepTotals({ ...noPrices, daftarSirkuit: circuits, hargaKabel2x15: '1000', hargaMcbBox: '100000', hargaMcbUnit: '50000' });
    expect(t.totalKabelAll).toBeCloseTo(66.75, 10);
    expect(t.totalBatangKonduit).toBe(23); // ⌈66,75 / 3⌉
    expect(t.totalInbowDus).toBe(8); // 2 saklar + 5 stop kontak + 1 AC
    expect(t.totalTDus).toBe(8); // 4 lampu + 2 sirkuit × 2
    expect(t).toMatchObject({ totalMcbGrup: 2, totalMcbAll: 3 });
    expect(t.totalEstimasiMep).toBeCloseTo(46.75 * 1000 + 100000 + 3 * 50000, 6);
  });

  it('item RAB: kabel per roll 50 m untuk cluster 2 unit', () => {
    const totals = mepTotals({ ...noPrices, daftarSirkuit: circuits });
    const items = mepBoqItems({
      ...noPrices,
      hargaKabel2x15: '1000',
      mepSummary: totals,
      clusterApplyMode: 'multiplied',
      clusterUnits: 2,
      kabelSatuanMode: 'roll50',
      sendKabel: true,
      sendKonduit: false,
      sendSaklarSK: false,
      sendLampu: false,
      sendMcbPanel: false,
      sendDusAksesoris: false,
      inSdpLt2: false,
      inKwhCluster: false,
      hargaSdp: '',
      hargaKwh: '',
    });
    const kabel = items.find((item) => /2x1\.5/.test(item.label));
    expect(kabel).toMatchObject({ satuan: 'Roll', jumlah: 2, harga: 50000 }); // ⌈46,75 × 2 / 50⌉
    expect(kabel.label).toContain('[x2 Unit Cluster]');
  });
});

const sanitationForm = {
  pdamTorenDist: '10',
  pipaUtamaDia: '3/4',
  cabangDistPerTitik: '',
  qtyKranDinding: '2',
  qtyShower: '1',
  qtyWastafel: '1',
  qtyClosetDuduk: '1',
  qtyClosetJongkok: '0',
  qtySinkDapur: '1',
  qtyMesinCuci: '1',
  distSepticTank: '6',
  diaPipaKotor: '4',
  distGreyWater: '8',
  diaPipaBekas: '2',
  qtyFloorDrain: '2',
  qtyBakKontrol: '1',
  distPipaVent: '3',
  hargaPipaAW12: '', hargaPipaAW34: '', hargaPipaAW1: '', hargaPipaD2: '', hargaPipaD3: '', hargaPipaD4: '',
  hargaKranAir: '', hargaShower: '', hargaWastafelUnit: '', hargaClosetDudukUnit: '', hargaClosetJongkokUnit: '',
  hargaFloorDrainUnit: '', hargaBiotankUnit: '2500000', hargaBakKontrolUnit: '300000',
};

describe('kalkulator sanitasi', () => {
  it('pipa per batang 4 m (+10%), fitting, biotank karena ada kloset', () => {
    const t = sanitationTotals(sanitationForm);
    expect(t.totalTitikAirBersih).toBe(7);
    expect(t.btgPipaUtama).toBe(3); // 10 × 1,1 = 11 m
    expect(t.totalMeterPipaCabang).toBeCloseTo(7 * 2.5 * 1.1, 10); // cabang bawaan 2,5 m/titik
    expect(t.btgPipaCabang12).toBe(5);
    expect(t.btgPipaKotor).toBe(2); // 6,6 m
    expect(t.btgPipaBekas).toBe(3); // 8,8 m
    expect(t.btgPipaVent).toBe(1);
    expect(t.totalFittingTeeElbow).toBe(18); // ⌈7 × 2,5⌉
    expect(t.totalEstimasiSanitasi).toBe(2500000 + 300000);
  });

  it('item RAB: pipa air bersih per batang', () => {
    const totals = sanitationTotals(sanitationForm);
    const items = sanitationBoqItems({
      ...sanitationForm,
      sanitasiSummary: totals,
      clusterApplyMode: 'single',
      clusterUnits: 1,
      pipaSatuanMode: 'batang',
      sendPipaAirBersih: true,
      sendPipaAirKotor: false,
      sendPipaAirBekas: false,
      sendSaniterKran: false,
      sendSaniterKloset: false,
      sendSepticTank: false,
      enableRiser: false,
      inRiserTinggi: '',
      inRiserShafts: '',
      inRoofTank: 'none',
      inBoosterPump: false,
      inRadar: false,
      inBiofilType: 'standar',
      hargaRoofTank: '',
      hargaBoosterPump: '',
      hargaRadar: '',
    });
    expect(items.map((item) => item.jumlah)).toEqual([5, 3]);
    expect(items[0].label).toContain('1/2 Inch');
  });
});
