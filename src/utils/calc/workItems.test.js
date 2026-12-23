import { describe, expect, it } from 'vitest';
import * as actions from '../../context/boqActions.js';
import { docToState, stateToDoc } from '../../services/cloud/codec.js';
import { computeAnalysis, findTemplate, hsdCatalog } from '../ahsp.js';
import { calcFootplatTotals } from '../foundationCalc.js';
import { calculateMaterialTakeoff, positionNote } from '../materialTakeoff.js';
import { blankState, normalizeState } from '../normalize.js';
import { concreteTotals } from './concrete.js';
import { isPriceKey, listPrice } from './listPrice.js';
import * as work from './workItems.js';
import { wallRuasArea } from './wall.js';

const catalog = hsdCatalog();
const resolve = (specs) => work.resolveWorkItems(specs, catalog);
const brief = (items) => items.map((item) => [item.ahsp.tpl, item.jumlah, item.satuan]);

describe('kalkulator → item pekerjaan AHSP', () => {
  it('semua template yang dipakai tersedia', () => {
    const specs = [
      ...work.wallWork({ luasVal: 1, jenisBata: 'merah', sisi: 2 }),
      ...work.wallWork({ luasVal: 1, jenisBata: 'ringan', sisi: 1 }),
      ...work.electricalWork({ summary: { totalTitikLampu: 1, totalStopKontak: 1 } }),
      ...work.roofWork({ coveringType: 'genteng_beton', luas: 1 }),
      ...work.infrastructureWork({ calc: { totalLuasPaving: 1, volGalianSaluran: 1 }, pavingType: 'bata_6' }),
      ...work.stoneFoundationWork({ calc: { has: true, volPasangan: 1, volGalian: 1, volUrug: 1, volAan: 1, volUrugKembali: 1 }, rasio: '4', galianDalam: '1.5' }),
      ...work.stoneFoundationWork({ calc: { has: true, volPasangan: 1 }, rasio: '5', galianDalam: '' }),
      ...['30x30', '40x40'].flatMap((ukuran) => work.floorWork({ luas: 1, kategori: 'interior', ukuran })),
      ...work.floorWork({ luas: 1, kategori: 'dinding', ukuran: '20x20' }),
      ...Object.values(work.CONCRETE_TEMPLATES).map((template) => ({ template, label: '', jumlah: 1 })),
    ];
    expect(specs.filter((spec) => !findTemplate(spec.template))).toEqual([]);
  });

  it('dinding 100 m² bata merah 2 sisi', () => {
    const items = resolve(work.wallWork({ luasVal: 100, jenisBata: 'merah', sisi: '2' }));
    expect(brief(items)).toEqual([
      ['dinding.bata-1-5', 100, 'm²'],
      ['plester.1-4', 200, 'm²'],
      ['plester.acian', 200, 'm²'],
      ['cat.tembok-baru', 200, 'm²'],
    ]);
    expect(items[0].harga).toBe(computeAnalysis(items[0].ahsp).unitPrice);
    expect(items[0].harga).toBeGreaterThan(0);
  });

  it('harga mengikuti katalog proyek', () => {
    const byCode = new Map(catalog.byCode);
    byCode.set('M.59', { ...byCode.get('M.59'), harga: byCode.get('M.59').harga * 2 });
    const specs = work.wallWork({ luasVal: 1, jenisBata: 'merah', sisi: 2 });
    expect(work.resolveWorkItems(specs, { ...catalog, byCode })[0].harga).toBeGreaterThan(resolve(specs)[0].harga);
  });

  it('ukuran keramik & penutup tanpa tabel tidak menjadi pekerjaan', () => {
    expect(work.floorWork({ luas: 10, kategori: 'interior', ukuran: '60x60' })).toEqual([]);
    expect(work.roofWork({ coveringType: 'spandek', luas: 10 })).toEqual([]);
    expect(resolve(work.ceilingWork({ rooms: [{ jenisPenutup: 'grc', luas: 12 }] }))).toEqual([]);
    expect(brief(resolve(work.ceilingWork({ rooms: [{ jenisPenutup: 'grc', luas: 12 }, { jenisPenutup: 'gypsum', luas: 9 }], multiplier: 2 })))).toEqual([['plafon.gypsum-hollow', 18, 'm²']]);
  });

  it('cor beton dipisah per elemen dengan bekistingnya', () => {
    const elements = [
      { type: 'Sloof', volume: 0.3, bekisting: 4 },
      { type: 'Kolom', volume: 0.5, bekisting: 9 },
      { type: 'Volume Langsung', volume: 2, bekisting: 0 },
    ];
    const totalsFor = (part) => concreteTotals({ currentMutu: 'K250', elements: part, clusterApplyMode: 'multiplied', clusterUnits: 2 });
    expect(brief(resolve(work.concreteWork({ elements, mutu: 'K250', totalsFor })))).toEqual([
      ['beton.fc21', 0.6, 'm³'], ['bekisting.sloof', 8, 'm²'],
      ['beton.fc21', 1, 'm³'], ['bekisting.kolom', 18, 'm²'],
      ['beton.fc21', 4, 'm³'],
    ]);
  });

  it('pembesian digabung per diameter dengan berat bersih', () => {
    const groups = [{ type: 'ulir', diameter: 13, totalBerat: 60 }, { type: 'ulir', diameter: 13, totalBerat: 40.5 }, { type: 'polos', diameter: 8, totalBerat: 20 }];
    expect(brief(resolve(work.rebarWork({ groups })))).toEqual([['besi.ulir', 100.5, 'kg'], ['besi.polos', 20, 'kg']]);
  });

  it('footplat: beton dipisah per mutu, jumlahnya sama dengan total', () => {
    const base = { p: 1, l: 1, jumlah: 1, besiTotal: 10 };
    const list = [{ ...base, mutu: 'K250', volTotal: 0.3 }, { ...base, mutu: 'K225', volTotal: 0.2 }];
    const totalsFor = (part) => calcFootplatTotals({ fpList: part, clusterApplyMode: 'multiplied', effectiveMultiplier: 1, sharedRatio: 1, tGalian: true, galianDalam: '1.5' });
    expect(brief(resolve(work.footplatWork({ list, totalsFor, ulir: true, galianDalam: '1.5' })))).toEqual([
      ['tanah.galian-2m', 3, 'm³'], ['beton.fc21', 0.3, 'm³'], ['beton.fc20', 0.2, 'm³'], ['besi.ulir', 20, 'kg'],
    ]);
  });

  it('kunci centangan tidak berubah saat mutu, sisi, atau jumlah unit berubah', () => {
    const key = (sisi, note) => work.workKey(resolve(work.wallWork({ luasVal: 1, jenisBata: 'merah', sisi, note }))[1]);
    expect(key(1, '')).toBe(key(2, work.clusterNote(4)));
  });
});

describe('antrean → RAB → BOM', () => {
  const queued = () => {
    const items = actions.formatQueueItems(resolve(work.wallWork({ luasVal: 10, jenisBata: 'merah', sisi: 2 })));
    return actions.enqueueItems(blankState(), items);
  };

  it('analisa tetap utuh lewat dokumen cloud & normalisasi', () => {
    const state = normalizeState(docToState(stateToDoc(queued())));
    expect(state.pendingQueue.map((entry) => entry.ahsp?.tpl)).toEqual(['dinding.bata-1-5', 'plester.1-4', 'plester.acian', 'cat.tembok-baru']);
  });

  it('menjadi item AHSP, dan BOM & HOK mencantumkan semua pos', () => {
    const state = actions.applyAllPendingItems(queued());
    const items = state.categories.flatMap((cat) => cat.items).filter((item) => item.ahsp);
    expect(items).toHaveLength(4);
    expect(items.every((item) => item.code === 'AHSP' && item.harga === computeAnalysis(item.ahsp).unitPrice)).toBe(true);

    const takeoff = calculateMaterialTakeoff(state);
    const semen = takeoff.materials.find((row) => /Semen Portland/.test(row.name));
    const note = positionNote(semen);
    expect(note).toMatch(/Pasangan Dinding Bata Merah.*\(10 m²\)/);
    expect(note).toMatch(/Plesteran Dinding.*\(20 m²\)/);
    expect(note).toMatch(/Acian Dinding.*\(20 m²\)/);
    expect(positionNote(takeoff.labor.find((row) => row.name === 'Mandor')).split('; ')).toHaveLength(4);
  });

  it('kiriman ulang tidak menimpa analisa yang disunting pengguna', () => {
    const [entry] = queued().pendingQueue;
    const state = actions.applyAllPendingItems({ ...blankState(), pendingQueue: [entry] });
    const cat = state.categories.find((c) => c.items.some((item) => item.ahsp));
    const item = cat.items.find((it) => it.ahsp);
    const edited = actions.setItemAnalysis(state, cat.id, item.key, { ...item.ahsp, overhead: 25 });
    const next = actions.applyPendingItem({ ...edited, pendingQueue: [{ ...entry, jumlah: 15 }] }, entry.id, `replace::${cat.id}::${item.key}`);
    const result = next.categories.find((c) => c.id === cat.id).items.find((it) => it.key === item.key);
    expect(result.volume).toBe(15);
    expect(result.ahsp.overhead).toBe(25);
  });
});

describe('harga dari daftar harga', () => {
  it('konversi satuan dan penolakan satuan berbeda', () => {
    const semen = catalog.byCode.get('M.52').harga;
    expect(listPrice(catalog, ['M.52', 'sak'])).toBe(String(semen));
    expect(listPrice(catalog, ['M.47', 'm3', 6])).toBe(String(catalog.byCode.get('M.47').harga * 6));
    expect(listPrice(catalog, ['M.52', 'kg'])).toBe('');
    expect(listPrice(catalog, ['M.TIDAKADA', 'kg'])).toBe('');
    expect(listPrice(catalog, null)).toBe('');
  });

  it('kode yang dipakai kalkulator ada di katalog bawaan dengan satuan yang cocok', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = 'src/components/calculators/';
    const source = readdirSync(dir).filter((name) => name.endsWith('.jsx')).map((name) => readFileSync(dir + name, 'utf8')).join('\n');
    const pairs = [...source.matchAll(/\['(M\.\d+)', '(\w+)'/g)].map((m) => [m[1], m[2]]);
    expect(pairs.length).toBeGreaterThan(40);
    expect(pairs.filter((pair) => !listPrice(catalog, pair))).toEqual([]);
    const keys = [...source.matchAll(/useCalcPrice\('([^']+)'/g)].map((m) => m[1]);
    expect(keys.filter((key) => !isPriceKey(key))).toEqual([]);
    expect(source).not.toMatch(/usePersistentState\('sr_calc_\w*harga_/);
  });
});

describe('luas dinding dari ukuran', () => {
  const ruas = [{ p: '12', t: '3', n: '2' }, { p: '5', t: '3', n: '1' }, { p: '', t: '3', n: '1' }];
  const openings = [{ width: 0.9, height: 2.1, qty: 2 }, { width: 1, height: 1, qty: 1, isHookOnly: true }];
  it('jumlah ruas dikurangi bukaan', () => {
    expect(wallRuasArea({ ruas })).toMatchObject({ kotor: 87, bersih: 87 });
    const one = wallRuasArea({ ruas, openings, bukaanLain: '2' });
    expect(one.bersih).toBeCloseTo(87 - 3.78 - 1 - 2, 4);
    const cluster = wallRuasArea({ ruas, openings, clusterUnits: 4 });
    expect(cluster).toMatchObject({ jumlahBukaan: 2, hookDilewati: 1 });
    expect(cluster.bersih).toBeCloseTo(83.22, 4);
    expect(wallRuasArea({ ruas: [{ p: 1, t: 1, n: 1 }], bukaanLain: 5 }).bersih).toBe(0);
  });
});
