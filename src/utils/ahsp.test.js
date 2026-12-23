import { describe, expect, it } from 'vitest';
import {
  buildCatalog,
  componentFromCatalog,
  computeAnalysis,
  createAnalysis,
  describeAnalysisChange,
  encodeAnalysis,
  findTemplate,
  hsdCatalog,
  koefText,
  normalizeAnalysis,
  refreshAnalysisPrices,
  analysisLibraryStatus,
  searchCatalog,
  searchTemplates,
  templateBadge,
  templateReference,
  upgradeAnalysis,
} from './ahsp.js';
import { AHSP_PREVIOUS } from '../data/ahspPrevious.js';
import { AHSP_RESOURCES, AHSP_TEMPLATES } from '../data/ahspDatabase.js';
import { ITEM_DATABASE } from '../data/itemDatabase.js';
import * as actions from '../context/boqActions.js';
import { blankState, ensureOrder, normalizeState } from './normalize.js';
import { docToState, stateToDoc } from '../services/cloud/codec.js';
import { describeRecords, revertPatch, summarizePatch } from '../services/cloud/changes.js';
import { applyPatch, diffTree, sanitizeTree } from '../services/cloud/tree.js';
import { calculateMaterialTakeoff } from './materialTakeoff.js';
import * as XLSX from 'xlsx';
import { buildAhspSheet } from './exportAhsp.js';

const tree = (state) => sanitizeTree(stateToDoc(state));

describe('pustaka AHSP', () => {
  it('setiap komponen template merujuk sumber daya yang ada & berharga', () => {
    const catalog = hsdCatalog();
    const ids = new Set();
    for (const template of AHSP_TEMPLATES) {
      expect(ids.has(template.id), template.id).toBe(false);
      ids.add(template.id);
      expect(ITEM_DATABASE.categories.some((cat) => cat.id === template.category), template.id).toBe(true);
      for (const [ref, koef] of template.components) {
        const known = AHSP_RESOURCES[ref] || catalog.byCode.get(ref);
        expect(known, `${template.id}: ${ref}`).toBeTruthy();
        expect(koef, `${template.id}: ${ref}`).toBeGreaterThan(0);
      }
      const analysis = createAnalysis(template);
      expect(analysis.comps.every((component) => component.harga > 0), template.id).toBe(true);
      expect(computeAnalysis(analysis).unitPrice, template.id).toBeGreaterThan(0);
    }
  });

  it('galian tanah 1 m (Permen PUPR 8/2023 U.3.4.1.a.1): 0,75 OH pekerja + 0,038 OH mandor + 10% biaya umum & keuntungan', () => {
    const result = computeAnalysis(createAnalysis(findTemplate('tanah.galian-1m')));
    expect(result.groups.upah.total).toBe(0.75 * 145000 + 0.038 * 170000); // 115.210
    expect(result.groups.bahan.total).toBe(0);
    expect(result.overheadAmount).toBe(11521);
    expect(result.unitPrice).toBe(126731);
  });

  it('semen dihitung per kg dari harga per sak (1 sak = 40 kg)', () => {
    const analysis = createAnalysis(findTemplate('dinding.bata-1-4'), { overhead: 0 });
    const semen = analysis.comps.find((component) => component.code === 'M.52');
    expect(semen).toMatchObject({ satuan: 'kg', koef: 11.5, harga: 1748.75, factor: 1 / 40, note: '1 sak = 40 kg' });
    const result = computeAnalysis(analysis);
    expect(result.groups.bahan.items.find((item) => item.code === 'M.52').jumlah).toBe(20110.63);
    expect(result.overheadAmount).toBe(0);
  });

  it('pencarian template & katalog', () => {
    expect(searchTemplates('beton k-250').map((t) => t.id)).toEqual(['beton.k250']);
    expect(searchTemplates('', { category: 'lantai' }).length).toBeGreaterThanOrEqual(3);
    expect(searchCatalog('tukang batu')[0]).toMatchObject({ code: 'L.02.03', kind: 'upah' });
    expect(searchCatalog('M.52')[0]).toMatchObject({ uraian: 'Semen Portland', satuan: 'Sak' });
    expect(componentFromCatalog(searchCatalog('Mandor')[0], 0.05)).toMatchObject({ kind: 'upah', koef: 0.05, harga: 170000 });
  });
});

describe('normalisasi & penyimpanan analisa', () => {
  it('encode kanonik ⇄ decode, termasuk dari string JSON', () => {
    const analysis = createAnalysis(findTemplate('plester.1-4'));
    const encoded = encodeAnalysis(analysis);
    expect(typeof encoded).toBe('string');
    expect(normalizeAnalysis(encoded)).toEqual(analysis);
    expect(encodeAnalysis(normalizeAnalysis(encoded))).toBe(encoded);
    expect(normalizeAnalysis('bukan json')).toBeNull();
    expect(normalizeAnalysis({ comps: 'x' })).toBeNull();
    expect(encodeAnalysis(null)).toBe('');
  });

  it('nilai tak valid dibersihkan', () => {
    const clean = normalizeAnalysis({
      overhead: '12,5x',
      comps: [{ id: 'a', kind: 'aneh', code: 'L.01.01', koef: -3, harga: 'abc' }, { id: 'a', uraian: 'Ganda', koef: 1, harga: 5 }, null],
    });
    expect(clean.overhead).toBe(12);
    expect(clean.comps).toHaveLength(2);
    expect(clean.comps[0]).toMatchObject({ kind: 'upah', koef: 0, harga: 0, uraian: 'Komponen' });
    expect(clean.comps[1].id).not.toBe('a');
  });

  it('memperbarui harga dasar dari katalog lain', () => {
    const analysis = createAnalysis(findTemplate('dinding.bata-1-4'));
    const catalog = buildCatalog([{ items: [['M.52', 'Semen Portland', 'Sak', 80000, 'P'], ['L.01.01', 'Pekerja', 'OH', 145000, 'P']] }]);
    const { analysis: refreshed, changed } = refreshAnalysisPrices(analysis, catalog);
    expect(changed).toEqual([{ uraian: 'Semen Portland (PC)', from: 1748.75, to: 2000 }]);
    expect(refreshed.comps.find((component) => component.code === 'M.52').harga).toBe(2000);
  });

  it('menjelaskan perubahan analisa', () => {
    const before = createAnalysis(findTemplate('tanah.galian-1m'));
    const after = {
      ...before,
      overhead: 15,
      comps: [{ ...before.comps[0], koef: 0.9 }, { id: 'x', kind: 'bahan', code: '', uraian: 'Terpal', satuan: 'm2', koef: 1, harga: 5000 }],
    };
    expect(describeAnalysisChange(encodeAnalysis(before), encodeAnalysis(after))).toEqual([
      'Biaya umum & keuntungan 10% → 15%',
      'Koef. Pekerja: 0,75 → 0,9',
      '+ Terpal (koef. 1 m2)',
      '− Mandor',
    ]);
    expect(describeAnalysisChange('', encodeAnalysis(before))[0]).toMatch(/Analisa dibuat/);
    expect(koefText(70)).toBe('70');
    expect(koefText(0.025)).toBe('0,025');
  });
});

describe('item RAB beranalisa', () => {
  function withAhspItem() {
    const state = ensureOrder(blankState('2026-01-01'));
    const cat = state.categories.find((c) => c.id === 'tanah_pondasi');
    const analysis = createAnalysis(findTemplate('tanah.galian-1m'));
    const next = ensureOrder(
      actions.addAnalysisItem(state, cat.id, { key: 'ahsp-1', uraian: 'Galian tanah pondasi', satuan: 'm3', analysis, volume: 10 })
    );
    return { state: next, cat, item: next.categories.find((c) => c.id === cat.id).items.find((it) => it.key === 'ahsp-1') };
  }

  it('harga satuan item = hasil analisa; mengubah analisa menghitung ulang harga', () => {
    const { state, cat, item } = withAhspItem();
    expect(item).toMatchObject({ harga: 126731, hargaDefault: 126731, custom: true, volume: 10, code: 'AHSP' });
    const edited = { ...item.ahsp, comps: item.ahsp.comps.map((c) => (c.code === 'L.01.01' ? { ...c, koef: 1 } : c)) };
    const next = actions.setItemAnalysis(state, cat.id, 'ahsp-1', edited);
    const updated = next.categories.find((c) => c.id === cat.id).items.find((it) => it.key === 'ahsp-1');
    expect(updated.harga).toBe(Math.round((145000 + 0.038 * 170000) * 1.1));
    const detached = actions.setItemAnalysis(next, cat.id, 'ahsp-1', null);
    const plain = detached.categories.find((c) => c.id === cat.id).items.find((it) => it.key === 'ahsp-1');
    expect(plain.ahsp).toBeUndefined();
    expect(plain.harga).toBe(updated.harga);
  });

  it('bertahan melewati dokumen cloud, normalisasi, dan memuat ulang', () => {
    const { state, item } = withAhspItem();
    const doc = tree(state);
    const record = Object.values(doc.cats.tanah_pondasi.items).find((it) => it.uraian === 'Galian tanah pondasi');
    expect(record.source.startsWith('AHSP:')).toBe(true);
    expect(record.ahsp).toBeUndefined();
    const back = docToState(doc, state);
    expect(back.categories.find((c) => c.id === 'tanah_pondasi').items.find((it) => it.key === 'ahsp-1').ahsp).toEqual(item.ahsp);
    const reloaded = normalizeState(JSON.parse(JSON.stringify(state)));
    expect(reloaded.categories.find((c) => c.id === 'tanah_pondasi').items.find((it) => it.key === 'ahsp-1').ahsp).toEqual(item.ahsp);
  });

  it('riwayat: perubahan analisa tercatat sebagai satu field dan bisa dikembalikan', () => {
    const { state, cat, item } = withAhspItem();
    const edited = { ...item.ahsp, overhead: 15 };
    const after = actions.setItemAnalysis(state, cat.id, 'ahsp-1', edited);
    const patch = diffTree(tree(state), tree(after));
    const [record] = summarizePatch(tree(state), patch);
    expect(Object.keys(record.changes).sort()).toEqual(['ahsp', 'harga', 'hargaDefault']);
    expect(record.changes.ahsp.from.startsWith('{')).toBe(true); // JSON tanpa awalan "AHSP:"
    expect(describeRecords([record])).toBe('Analisa "Galian tanah pondasi"');
    expect(describeAnalysisChange(record.changes.ahsp.from, record.changes.ahsp.to)).toEqual(['Biaya umum & keuntungan 10% → 15%']);
    const reverted = applyPatch(tree(after), revertPatch(record, tree(after)).patch);
    expect(reverted).toEqual(tree(state));
  });

  it('rekap bahan & upah menguraikan item AHSP persis menurut koefisiennya', () => {
    const { state, cat } = withAhspItem();
    // Tambah pasangan bata (berisi bahan) agar jalur bahan ikut teruji: 20 m2.
    const bata = actions.addAnalysisItem(state, 'dinding', {
      key: 'ahsp-2',
      uraian: 'Dinding bata',
      satuan: 'm2',
      analysis: createAnalysis(findTemplate('dinding.bata-1-4')),
      volume: 20,
    });
    void cat;
    const result = calculateMaterialTakeoff(bata);
    const pekerja = result.labor.find((entry) => entry.name === 'Pekerja');
    expect(pekerja.quantity).toBeCloseTo(10 * 0.75 + 20 * 0.2, 6); // galian 10 m3 + bata 20 m2
    // Rekap HOK dibulatkan 1 desimal (perilaku tampilan BOM): 0,38 + 0,066 = 0,446 → 0,4.
    expect(result.labor.find((entry) => entry.name === 'Mandor').quantity).toBe(Math.round((10 * 0.038 + 20 * 0.0033) * 10) / 10);
    const brick = result.materials.find((entry) => entry.name === 'Bata Merah');
    expect(brick.quantity).toBeCloseTo(20 * 71.91, 6);
    expect(result.summary.totalSemenKg).toBe(Math.round(20 * 11.5));
  });

  it('lembar Excel analisa: rumus hidup merujuk baris yang benar & nilai sama dengan aplikasi', () => {
    expect(buildAhspSheet(XLSX, ensureOrder(blankState('2026-01-01')))).toBeNull();
    const { state } = withAhspItem();
    const ws = buildAhspSheet(XLSX, state, 'Uji');
    const cell = (ref) => ws[ref];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
    const pekerjaRow = rows.findIndex((row) => row[1] === 'Pekerja') + 1;
    expect(cell(`E${pekerjaRow}`).v).toBe(0.75);
    expect(cell(`F${pekerjaRow}`).v).toBe(145000);
    expect(cell(`G${pekerjaRow}`).f).toBe(`E${pekerjaRow}*F${pekerjaRow}`);
    const finalRow = rows.findIndex((row) => String(row[1]).startsWith('Harga satuan pekerjaan')) + 1;
    expect(cell(`G${finalRow}`).f).toMatch(/^ROUND\(G\d+\+G\d+,0\)$/);
    expect(cell(`G${finalRow}`).v).toBe(126731);
  });
});

describe('kompatibilitas antarversi dokumen cloud', () => {
  /** Meniru codec versi ≤4.3: hanya field yang dikenalnya yang bertahan saat dokumen disinkronkan. */
  const LEGACY_ITEM_FIELDS = ['order', 'uraian', 'satuan', 'harga', 'hargaDefault', 'code', 'source', 'volume', 'custom', 'sharedWallReduced', 'sharedWallPercent', 'originalVolume'];
  function legacyRoundTrip(doc) {
    const out = JSON.parse(JSON.stringify(doc));
    for (const cat of Object.values(out.cats || {})) {
      for (const [key, item] of Object.entries(cat.items || {})) {
        cat.items[key] = Object.fromEntries(Object.entries(item).filter(([field]) => LEGACY_ITEM_FIELDS.includes(field)));
      }
    }
    return out;
  }

  it('analisa AHSP bertahan melewati perangkat versi lama (≤4.3)', () => {
    const state = ensureOrder(blankState('2026-01-01'));
    const analysis = createAnalysis(findTemplate('beton.k250'));
    const withItem = ensureOrder(actions.addAnalysisItem(state, 'struktur', { key: 'k250', uraian: 'Beton K-250', satuan: 'm3', analysis }));
    const afterLegacy = docToState(legacyRoundTrip(tree(withItem)), withItem);
    const item = afterLegacy.categories.find((c) => c.id === 'struktur').items.find((it) => it.key === 'k250');
    expect(item.ahsp).toEqual(analysis);
    expect(item.source).toBe('Analisa AHSP');
    expect(tree(afterLegacy)).toEqual(tree(withItem)); // tidak ada patch yang akan terkirim
  });

  it('field dari versi yang lebih baru dipertahankan & ditulis kembali apa adanya', () => {
    const base = tree(ensureOrder(blankState('2026-01-01')));
    const future = JSON.parse(JSON.stringify(base));
    future.settings = { kurs: 'IDR' };
    future.project.npwp = '01.234';
    const catKey = Object.keys(future.cats)[0];
    future.cats[catKey].warna = 'biru';
    const itemKey = Object.keys(future.cats[catKey].items)[0];
    future.cats[catKey].items[itemKey].foto = { a: 'x.jpg' };
    future.queue = { q1: { order: 0, category: 'struktur', label: 'Semen', satuan: 'sak', jumlah: 2, harga: 1, source: 'Kalkulator', catatan: 'cek' } };

    const state = docToState(future);
    expect(tree(state)).toEqual(future);
    // Bertahan juga saat disimpan ke perangkat (localStorage) lalu dimuat & dinormalisasi ulang.
    const reloaded = normalizeState(JSON.parse(JSON.stringify(state)), { allowEmptyCategories: true });
    expect(tree(reloaded)).toEqual(future);
    // Edit biasa tidak menyentuh field asing.
    const edited = actions.setItemVolume(state, state.categories[0].id, state.categories[0].items[0].key, '3');
    expect(diffTree(future, tree(edited))).toEqual({ [`cats/${catKey}/items/${itemKey}/volume`]: 3 });
  });
});


describe('pustaka AHSP: rujukan resmi & kesesuaian analisa', () => {
  const previous = (id, extra = {}) => createAnalysis({ ...findTemplate(id), ...extra, components: AHSP_PREVIOUS[id] });

  it('rujukan & lencana: tabel resmi, tabel lama, estimasi', () => {
    expect(templateReference(findTemplate('plester.1-4'))).toMatchObject({ doc: 'se47', code: '3.7.4', label: 'SE 47/2026 · 3.7.4' });
    expect(templateReference(findTemplate('tanah.galian-1m')).label).toBe('Permen PUPR 8/2023 · U.3.4.1.a.1');
    expect(templateBadge(findTemplate('plester.1-4'))).toMatchObject({ tone: 'official', label: 'SE 47/2026' });
    expect(templateBadge(findTemplate('beton.k250'))).toMatchObject({ tone: 'legacy', label: 'SNI 2008 · lama' });
    expect(templateBadge(findTemplate('lain.paving-6'))).toMatchObject({ tone: 'estimate', label: 'Estimasi' });
    expect(templateReference(findTemplate('lain.paving-6'))).toBeNull();
  });

  it('pencarian juga lewat kode tabel resmi', () => {
    expect(searchTemplates('3.7.4').map((t) => t.id)).toEqual(['plester.1-4']);
    expect(searchTemplates('U.3.4.1').map((t) => t.id)).toEqual(['tanah.galian-1m', 'tanah.galian-2m']);
  });

  it('status kesesuaian: resmi, estimasi, tabel lama, pustaka lama, disunting, kustom', () => {
    const status = (analysis) => analysisLibraryStatus(analysis).status;
    expect(status(createAnalysis(findTemplate('plester.1-4')))).toBe('official');
    expect(status(createAnalysis(findTemplate('lain.paving-6')))).toBe('estimate');
    expect(status(createAnalysis(findTemplate('beton.k250')))).toBe('legacy');
    expect(status(previous('tanah.galian-1m'))).toBe('previous');
    expect(status(createAnalysis(null))).toBe('custom');
    // Harga & biaya umum tidak memengaruhi status; koefisien yang disunting memengaruhi.
    const priced = createAnalysis(findTemplate('plester.1-4'), { overhead: 12 });
    priced.comps[0].harga = 1;
    expect(status(priced)).toBe('official');
    const edited = createAnalysis(findTemplate('plester.1-4'));
    edited.comps[0].koef = 7;
    expect(status(edited)).toBe('edited');
    const oldEdited = previous('tanah.galian-1m');
    oldEdited.comps[0].koef = 0.8;
    expect(status(oldEdited)).toBe('edited');
  });

  it('perbarui ke koefisien resmi: harga & id komponen lama dipertahankan, komponen baru dari katalog', () => {
    const old = previous('plafon.gypsum-hollow', { source: 'estimasi' });
    old.overhead = 12;
    const gypsum = old.comps.find((c) => c.code === 'M.539');
    gypsum.harga = 90000; // harga dari daftar harga proyek
    const upgraded = upgradeAnalysis(old);
    expect(analysisLibraryStatus(upgraded).status).toBe('official');
    expect(upgraded).toMatchObject({ src: 'sni', tpl: 'plafon.gypsum-hollow', overhead: 12 });
    expect(upgraded.comps.find((c) => c.code === 'M.539')).toMatchObject({ id: gypsum.id, harga: 90000, koef: 0.364 });
    expect(upgraded.comps.find((c) => c.code === 'M.133')).toMatchObject({ koef: 4, harga: 11100 });
    expect(upgraded.comps.some((c) => c.code === 'M.132' || /Compound/.test(c.uraian))).toBe(false);
    expect(new Set(upgraded.comps.map((c) => c.id)).size).toBe(upgraded.comps.length);
    expect(describeAnalysisChange(old, upgraded)).toContain('Koef. Mandor: 0,01 → 0,0134');
    expect(upgradeAnalysis(createAnalysis(null))).toBeNull();
  });

  it('catatan konversi beton resmi ikut ke analisa dan bertahan di dokumen', () => {
    const analysis = createAnalysis(findTemplate('beton.fc20'));
    const pasir = analysis.comps.find((c) => c.code === 'M.42');
    expect(pasir).toMatchObject({ koef: 0.6771, satuan: 'm3', note: '790 kg ÷ 1.400 × 1,2' });
    expect(normalizeAnalysis(encodeAnalysis(analysis))).toEqual(analysis);
    expect(analysis.src).toBe('sni');
  });
});
