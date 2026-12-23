import { describe, expect, it } from 'vitest';
import { concreteElement } from '../calc/concrete.js';
import { roofTrussGeometry, roofTrussTakeoff } from '../calc/roofTruss.js';
import { roofQuantities } from '../calc/roof.js';
import { buildBorepileItem } from '../foundationCalc.js';
import { calcRebarWeightPerM } from '../formatters.js';
import {
  buildStructureModel,
  footplatModel,
  rebarCageModel,
  sectionBars,
  spread,
  stairsModel,
  stirrupPath,
  stripFootingModel,
} from './model.js';

const part = (model, id) => model.parts.find((p) => p.id === id);
const pathLength = (path) => path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - path[i][0], p[1] - path[i][1], p[2] - path[i][2]), 0);

/** Semua angka di model harus terhingga (tidak ada NaN masuk ke WebGL). */
function allFinite(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(allFinite);
  if (value && typeof value === 'object') return Object.values(value).every(allFinite);
  return true;
}

describe('bantuan geometri', () => {
  it('spread merata termasuk ujung; satu titik di tengah', () => {
    expect(spread(3, 0, 1)).toEqual([0, 0.5, 1]);
    expect(spread(1, 2, 4)).toEqual([3]);
    expect(spread(0, 0, 1)).toEqual([]);
  });

  it('posisi tulangan: 4 sudut, tambahan merata di sisi; balok separuh atas/bawah', () => {
    const col = sectionBars(8, 0.1, 0.1, 'column');
    expect(col).toHaveLength(8);
    expect(col.every(({ u, v }) => Math.abs(u) <= 0.1 + 1e-9 && Math.abs(v) <= 0.1 + 1e-9)).toBe(true);
    const beam = sectionBars(6, 0.05, 0.1, 'beam');
    expect(beam.filter((b) => b.v < 0)).toHaveLength(3);
    expect(beam.filter((b) => b.v > 0)).toHaveLength(3);
    expect(sectionBars(2, 0.05, 0.1, 'beam').every((b) => b.v < 0)).toBe(true);
  });

  it('lintasan sengkang: keliling persegi + dua kait 135°', () => {
    const path = stirrupPath(0.05, 0.1, 0.008);
    expect(path).toHaveLength(7);
    expect(path[1]).toEqual([-0.05, 0.1]);
    expect(path[3]).toEqual([0.05, -0.1]);
  });
});

describe('beton (kalkulator cor beton)', () => {
  it('sloof 4 m 15/20: begel ⌊4 / 0,15⌋ + 1, bekisting 2 sisi, tulangan ilustrasi disembunyikan', () => {
    const model = buildStructureModel('sloof', { length: '4', width: '15', height: '20' });
    expect(model.stats.stirrups).toBe(27);
    expect(part(model, 'stirrups').offsets).toHaveLength(27);
    expect(model.stats.volume).toBeCloseTo(0.12, 10);
    expect(model.stats.formworkArea).toBeCloseTo(1.6, 10);
    expect(part(model, 'formwork').offsets).toHaveLength(2);
    expect(model.display.rebar).toBe(false);
    expect(model.dims.map((d) => d.label)).toEqual(['4,00 m', '15 cm', '20 cm']);
  });

  it('kolom 20/30 × 3,5 m: bekisting 4 sisi = 2 (b + h) × t', () => {
    const model = buildStructureModel('kolom', { width: '20', depth: '30', height: '3,5' });
    expect(model.stats.formworkArea).toBeCloseTo(2 * 0.5 * 3.5, 10);
    expect(model.parts.filter((p) => p.layer === 'formwork').reduce((n, p) => n + p.offsets.length, 0)).toBe(4);
    const ys = part(model, 'stirrups').offsets.map((o) => o[1]);
    expect(Math.min(...ys)).toBeCloseTo(0.03, 10);
    expect(Math.max(...ys)).toBeCloseTo(3.47, 10);
  });

  it('pelat bondek: wiremesh ⌈luas / 10⌉ lembar sama dengan kalkulator; konvensional: bekisting = luas', () => {
    const bondek = buildStructureModel('pelat', { length: '6', width: '5', thick: '12', method: 'bondek' });
    const calc = concreteElement({ currentType: 'pelat', inPelatPanjang: '6', inPelatLebar: '5', inPelatTebal: '12', inPelatMetode: 'bondek', inPelatJumlah: '1' });
    expect(bondek.stats.wiremeshSheets).toBe(calc.wiremesh);
    expect(bondek.stats.deckArea).toBe(calc.bondek);
    expect(bondek.stats.volume).toBeCloseTo(calc.volume, 10);
    const konv = buildStructureModel('pelat', { length: '6', width: '5', thick: '12', method: 'konvensional' });
    const calcKonv = concreteElement({ currentType: 'pelat', inPelatPanjang: '6', inPelatLebar: '5', inPelatTebal: '12', inPelatMetode: 'konvensional', inPelatJumlah: '1' });
    expect(konv.stats.formworkArea).toBe(calcKonv.bekisting);
    expect(part(konv, 'props').offsets.length).toBeGreaterThan(0);
  });

  it('tangga: jumlah anak tangga, volume & bekisting sama dengan kalkulator cor beton', () => {
    const model = stairsModel({ height: '3.6', width: '1.2', thick: '12', landing: '1.5' });
    const calc = concreteElement({ currentType: 'tangga', inTanggaTinggi: '3.6', inTanggaLebar: '1.2', inTanggaTebalPelat: '12', inTanggaBordesArea: '1.5', inTanggaJumlah: '1' });
    expect(model.stats.steps).toBe(20);
    expect(model.stats.volume).toBeCloseTo(calc.volume, 10);
    expect(model.stats.formworkArea).toBeCloseTo(calc.bekisting, 10);
    expect(part(model, 'risers').offsets).toHaveLength(20);
    const profile = part(model, 'stairs').profile;
    expect(Math.max(...profile.map((p) => p[1]))).toBeCloseTo(3.6, 10);
  });
});

describe('pondasi', () => {
  it('footplat 1,25 × 1 × 0,3: anyaman ⌊L / jarak⌋ + 1 dua lapis, leher sesuai kalkulator', () => {
    const model = footplatModel({ fpP: '1.25', fpL: '1', fpT: '0.3', fpDiaX: '12', fpJarakX: '150', fpDiaY: '10', fpJarakY: '200', fpTLeher: true, fpLeherLebar: '0.3', fpLeherTebal: '0.3', fpLeherTinggi: '1', fpLeherDiaUtama: '13', fpLeherJmlUtama: '6', fpLeherDiaSeng: '8', fpLeherJarakSeng: '150' });
    expect(model.stats).toMatchObject({ nX: 7, nY: 7, meshLayers: 2, neckBars: 6, neckStirrups: 7 });
    expect(part(model, 'mesh-x').offsets).toHaveLength(14);
    expect(part(model, 'mesh-y').offsets).toHaveLength(14);
    expect(part(model, 'neck-main').offsets).toHaveLength(6);
    expect(pathLength(part(model, 'neck-main').path)).toBeCloseTo(1.4, 10); // tinggi leher + 0,40 m
  });

  it('footplat 1,2 m @200 mm & bore pile 4,2 m @150 mm: jumlah sama dengan kalkulator setelah perbaikan pembulatan', () => {
    expect(footplatModel({ fpP: '1.2', fpL: '1', fpT: '0.25', fpJarakX: '200', fpJarakY: '200' }).stats).toMatchObject({ nX: 6, nY: 7 });
    expect(buildStructureModel('borepile', { bpDiameter: '40', bpKedalaman: '4.2', bpJarakSpiral: '150' }).stats.turns).toBe(28);
  });

  it('footplat: lantai kerja, urug, galian hanya bila dicentang', () => {
    const base = { fpP: '1', fpL: '1', fpT: '0.25', fpLKTebal: '0.05', fpUrugTebal: '0.1', fpGalianDalam: '1.2' };
    expect(footplatModel(base).parts.some((p) => p.layer === 'ground')).toBe(false);
    const all = footplatModel({ ...base, fpTLK: true, fpTUrug: true, fpTGalian: true });
    expect(['lean', 'sand', 'pit'].every((id) => part(all, id))).toBe(true);
    expect(part(all, 'sand').at[1]).toBeCloseTo(-0.05 - 0.05, 10);
  });

  it('batu kali: luas trapesium, potongan maks 2 m, batu stabil antar render', () => {
    const params = { bkLebarAtas: '0.3', bkLebarBawah: '0.7', bkTinggi: '0.8', bkPanjang: '45', bkTAan: true, bkAanTebal: '0.2', bkTUrug: true, bkUrugTebal: '0.05' };
    const model = stripFootingModel(params);
    expect(model.stats.area).toBeCloseTo(0.4, 10);
    expect(model.stats.shownLength).toBe(2);
    expect(model.note).toContain('45,00 m');
    expect(part(model, 'masonry').profile[0]).toEqual([-0.35, 0.25]);
    expect(stripFootingModel(params).parts).toEqual(model.parts);
    expect(model.stats.stones).toBeGreaterThan(50);
  });

  it('bore pile: lilitan spiral = ⌈kedalaman / jarak⌉ dan beratnya sama dengan kalkulator pondasi', () => {
    const model = buildStructureModel('borepile', { bpDiameter: '40', bpKedalaman: '6', bpJmlUtama: '8', bpDiaUtama: '16', bpDiaSpiral: '8', bpJarakSpiral: '150' });
    expect(model.stats.turns).toBe(40);
    expect(part(model, 'main').offsets).toHaveLength(8);
    const calc = buildBorepileItem({ nama: '', seq: 1, diameter: '40', kedalaman: '6', jumlah: '1', mutu: 'K225', diaUtama: '16', jmlUtama: '0', panjangUtama: '', diaSpiral: '8', jarakSpiral: '150' });
    expect(model.stats.turns * Math.PI * (0.4 - 0.15) * calcRebarWeightPerM(8)).toBeCloseTo(calc.besiTotal, 8);
  });
});

describe('rangka tulangan (kalkulator Tulangan Besi)', () => {
  const base = { panjangElemen: '4', pokokQty: '6', pokokDia: '13', pokokTipe: 'ulir', pokokKait: '0.4', hasSengkang: true, sengkangP: '15', sengkangL: '20', sengkangJarak: '15', sengkangDia: '8', sengkangTipe: 'polos', hasAnchor: true, anchorFaktorTanam: '40', anchorFaktorLewatan: '40' };

  it('kolom: sengkang ⌊L / s⌋ + 1, panjang potong & stek 80D seperti kalkulator', () => {
    const model = rebarCageModel({ ...base, tipeStruktur: 'kolom' });
    expect(model.stats).toMatchObject({ mainBars: 6, stirrups: 27, anchors: 6 });
    expect(model.stats.mainLength).toBeCloseTo(4.4, 10);
    expect(model.stats.stirrupLength).toBeCloseTo(2 * (0.15 + 0.2) + 2 * 0.08, 10);
    expect(model.stats.anchorLength).toBeCloseTo(1.04, 10);
    expect(pathLength(part(model, 'stek').path)).toBeCloseTo(1.04, 10);
    expect(part(model, 'stek').offsets).toHaveLength(6);
    expect(part(model, 'main').offsets).toHaveLength(6);
    expect(pathLength(part(model, 'main').path)).toBeCloseTo(4.38, 10); // 0,02 → L + kait
  });

  it('balok: tanpa stek; kait di kedua ujung; sengkang bisa dimatikan', () => {
    const model = rebarCageModel({ ...base, tipeStruktur: 'balok' });
    expect(model.stats.anchors).toBe(0);
    expect(part(model, 'stek')).toBeUndefined();
    expect(model.parts.filter((p) => p.id.startsWith('main')).reduce((n, p) => n + p.offsets.length, 0)).toBe(6);
    expect(part(model, 'main-atas').path).toHaveLength(4);
    const noStirrup = rebarCageModel({ ...base, tipeStruktur: 'sloof', hasSengkang: false });
    expect(noStirrup.stats.stirrups).toBe(0);
    expect(part(noStirrup, 'stirrups')).toBeUndefined();
  });
});

describe('atap', () => {
  it('studio kuda-kuda: jumlah kuda-kuda & jalur reng sesuai hitungan studio', () => {
    const dims = { L: 8, alpha: 30, O: 0.8, P: 12, S: 1.5, trussType: 'fink' };
    const geometry = roofTrussGeometry(dims);
    const takeoff = roofTrussTakeoff({ ...dims, coveringType: 'metal_pasir', nokMode: 'auto', nokType: 'metal_pasir', lisplangActive: true, lisplangMode: 'auto', lisplangType: 'grc_single', lisplangSisiDepan: true, lisplangSisiBelakang: true, lisplangSisiKiri: true, lisplangSisiKanan: true, talangActive: true, talangType: 'pvc_kotak', talangLoc: 'both_eaves', trussGeometry: geometry });
    const model = buildStructureModel('roofTruss', { ...dims, coveringType: 'metal_pasir', talangLoc: 'both_eaves', geometry, takeoff });
    expect(model.stats.trusses).toBe(9);
    expect(part(model, 'truss-top').offsets).toHaveLength(9);
    expect(model.stats.rengLines).toBe(takeoff.totalRengLines);
    expect(part(model, 'cover-0')).toBeDefined();
    expect(part(model, 'cover-1')).toBeDefined();
    expect(buildStructureModel('roofTruss', {})).toBeNull();
  });

  it('studio kuda-kuda: standar sama dengan mode luas — profil C75, ikatan angin, penutup tembus, legenda lengkap', () => {
    const dims = { L: 8, alpha: 30, O: 0.8, P: 12, S: 1.2, trussType: 'howe' };
    const geometry = roofTrussGeometry(dims);
    const takeoff = roofTrussTakeoff({ ...dims, coveringType: 'spandek', nokMode: 'auto', nokType: 'spandek', lisplangActive: true, lisplangMode: 'auto', lisplangType: 'grc_single', lisplangSisiDepan: true, lisplangSisiBelakang: true, lisplangSisiKiri: true, lisplangSisiKanan: true, talangActive: true, talangType: 'pvc_kotak', talangLoc: 'both_eaves', trussGeometry: geometry });
    const model = buildStructureModel('roofTruss', { ...dims, coveringType: 'spandek', talangLoc: 'both_eaves', geometry, takeoff });
    expect(['truss-top', 'truss-bottom', 'truss-web', 'bracing'].every((id) => part(model, id).profile === 'C')).toBe(true);
    expect(model.stats.bracing).toBe(8); // 4 lajur memanjang + X di bentang ujung (2 diagonal × 2 bidang)
    expect(part(model, 'bracing').items.filter((item) => item.from[2] === 0 && item.to[2] > 11)).toHaveLength(4);
    expect(model.shell).toEqual({ layer: 'covering', label: 'Penutup' });
    expect(model.display.shell).toBe('transparent');
    expect(['ridge', 'fascia', 'gutter'].every((id) => part(model, id).layer === 'accessories')).toBe(true);
    expect(part(model, 'ringbalk').offsets).toHaveLength(2);
    expect(model.labels[0].text).toBe('30°');
    expect(model.legend.map((item) => item.label)).toEqual(['C75 kuda-kuda + ikatan', 'Reng R32', 'Spandek', 'Nok', 'Lisplang', 'Talang']);
    expect(model.title).toContain('Howe');
  });

  it('atap standar: pelana 2 bidang + nok; limasan 4 bidang + nok & 4 jurai; persegi → piramida', () => {
    const base = { lVal: 12, wVal: 8, oVal: 0.8, pVal: 30, coveringType: 'metal_pasir' };
    const pelana = buildStructureModel('roof', { ...base, roofType: 'pelana', calc: roofQuantities({ ...base, roofType: 'pelana', clusterApplyMode: 'single', clusterUnits: 1, lisplangMode: 'auto', nokMode: 'auto' }) });
    expect(pelana.parts.filter((p) => p.layer === 'covering' && p.kind === 'panel')).toHaveLength(2);
    expect(part(pelana, 'ridge').items).toHaveLength(1);
    expect(part(pelana, 'ridge').layer).toBe('accessories');
    expect(pelana.shell.layer).toBe('covering');
    const limasan = buildStructureModel('roof', { ...base, roofType: 'limasan' });
    expect(limasan.parts.filter((p) => p.kind === 'panel' && p.layer === 'covering')).toHaveLength(4);
    expect(part(limasan, 'ridge').items).toHaveLength(5);
    const pyramid = buildStructureModel('roof', { ...base, wVal: 12, roofType: 'limasan' });
    expect(part(pyramid, 'ridge').items).toHaveLength(4);
    expect(part(buildStructureModel('roof', { ...base, roofType: 'datar' }), 'ridge')).toBeUndefined();
  });
});

describe('semua jenis', () => {
  const cases = [
    ['sloof', {}],
    ['balok', { length: '5', width: '20', height: '40' }],
    ['kolom', {}],
    ['pelat', { method: 'bondek' }],
    ['pelat', {}],
    ['tangga', {}],
    ['footplat', { fpTLeher: true }],
    ['batukali', { bkTAan: true, bkAanTebal: '0.2', bkTGalian: true, bkGalianDalam: '1' }],
    ['borepile', {}],
    ['rebar', { tipeStruktur: 'kolom' }],
    ['rebar', { tipeStruktur: 'sloof' }],
    ['roof', { roofType: 'miring' }],
  ];

  it.each(cases)('%s: id unik, angka terhingga, lapisan & legenda ada', (type, params) => {
    const model = buildStructureModel(type, params);
    expect(model).not.toBeNull();
    const ids = model.parts.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(allFinite(model.parts)).toBe(true);
    expect(allFinite(model.dims.map((d) => [d.from, d.to, d.dir, d.offset]))).toBe(true);
    expect(model.layers.length).toBeGreaterThan(0);
    expect(model.legend.length).toBeGreaterThan(0);
    expect(model.title).toBeTruthy();
  });

  it('jenis tak dikenal → null; isian kosong memakai bawaan yang wajar', () => {
    expect(buildStructureModel('jembatan', {})).toBeNull();
    expect(buildStructureModel('sloof', { length: '', width: 'abc' }).stats.volume).toBeCloseTo(4 * 0.15 * 0.2, 10);
  });
});
