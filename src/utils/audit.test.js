import { describe, expect, it } from 'vitest';
import * as actions from '../context/boqActions.js';
import { analysisLibraryStatus, createAnalysis, computeAnalysis, findTemplate, hsdCatalog } from './ahsp.js';
import { AHSP_PREVIOUS } from '../data/ahspPrevious.js';
import { auditBoq, auditSummary } from './audit.js';
import { builtinPriceList } from './priceList.js';

const item = (key, fields) => ({ key, code: '', uraian: key, satuan: 'm2', harga: 100000, hargaDefault: 100000, volume: 1, custom: true, ...fields });
const find = (result, rule, key) => result.findings.find((f) => f.rule === rule && (key === undefined || f.itemKey === key));

describe('Pemeriksa RAB: item & kategori', () => {
  const state = {
    project: { buildingAreaPerUnit: 36, clusterUnits: 1 },
    categories: [
      {
        id: 'tanah',
        name: 'Pekerjaan Tanah',
        items: [
          item('a', { uraian: 'Galian tanah', satuan: 'm3', harga: 90000, hargaDefault: 90000, volume: 10, custom: false }),
          item('b', { uraian: 'Galian  Tanah', satuan: 'm³', harga: 90000, hargaDefault: 90000, volume: 5 }),
          item('c', { uraian: 'Urugan pasir', satuan: 'm3', harga: 0, hargaDefault: 0, volume: 2 }),
          item('d', { uraian: 'Item lama', volume: 0 }),
          item('e', { uraian: 'Keramik lantai', volume: 500 }),
          item('f', { uraian: 'Salah ketik', volume: -1 }),
          item('g', { uraian: 'Tanpa satuan', satuan: '', volume: 3 }),
          item('h', { uraian: 'Galian tanah', satuan: 'm3', harga: 95000, hargaDefault: 95000, volume: 1 }),
        ],
      },
      { id: 'kosong', name: 'Kategori Saya', custom: true, items: [] },
    ],
    pendingQueue: [{ id: 'q1' }, { id: 'q2' }],
  };
  const result = auditBoq(state);

  it('harga 0 bervolume & angka negatif = galat; galat diurutkan paling atas', () => {
    expect(find(result, 'price-zero', 'c').severity).toBe('error');
    expect(find(result, 'invalid-number', 'f').severity).toBe('error');
    expect(result.findings.slice(0, 2).every((f) => f.severity === 'error')).toBe(true);
  });

  it('terhitung ganda (huruf, spasi & m3/m³ diseragamkan): gabung bila harga sama, tanpa perbaikan bila beda', () => {
    const dup = find(result, 'duplicate', 'b');
    expect(dup.fix).toMatchObject({ type: 'merge', intoCatId: 'tanah', intoKey: 'a' });
    expect(dup.exposure).toBe(5 * 90000);
    expect(dup.impact).toBe(0);
    expect(find(result, 'duplicate', 'h').fix).toBeNull();
  });

  it('satuan kosong, volume m² > 10× luas bangunan, item kustom tanpa volume, kategori kosong, antrean', () => {
    expect(find(result, 'unit-empty', 'g').severity).toBe('warning');
    expect(find(result, 'area-outlier', 'e').severity).toBe('warning');
    expect(find(result, 'custom-zero', 'd').fix.type).toBe('delete');
    expect(find(result, 'category-empty').fix.type).toBe('delete-category');
    expect(find(result, 'queue-pending').title).toBe('2 usulan kalkulator belum diterapkan');
    expect(result.counts).toEqual({ error: 2, warning: 4, info: 3 });
    expect(auditSummary(result.counts)).toEqual({ tone: 'error', text: '2 galat' });
  });

  it('RAB bersih → tanpa temuan', () => {
    const clean = auditBoq({ categories: [{ id: 'x', name: 'X', items: [item('ok', { volume: 2 })] }] });
    expect(clean.findings).toEqual([]);
    expect(auditSummary(clean.counts).tone).toBe('ok');
  });
});

describe('Pemeriksa RAB: daftar harga aktif', () => {
  const list = builtinPriceList();
  const base = list.items.find((entry) => entry.code === 'L.01.01');

  it('harga belum diperbarui → peringatan + dampak; harga manual menyimpang ≥ 25% → info', () => {
    const state = {
      categories: [
        {
          id: base.cat,
          name: 'Persiapan',
          items: [
            item(base.key, { code: base.code, uraian: base.uraian, satuan: base.satuan, harga: 100000, hargaDefault: 100000, volume: 4, custom: false }),
            item('manual', { code: base.code, uraian: base.uraian, satuan: base.satuan, harga: 200000, hargaDefault: 100000, volume: 1, custom: false }),
          ],
        },
      ],
    };
    const result = auditBoq(state, { list });
    const outdated = find(result, 'price-outdated', base.key);
    expect(outdated.fix).toEqual({ type: 'price', label: 'Pakai harga daftar', harga: base.harga });
    expect(outdated.impact).toBe((base.harga - 100000) * 4);
    expect(find(result, 'price-deviation', 'manual').title).toMatch(/^Harga manual \+\d+% dari daftar harga$/);
  });
});

describe('Pemeriksa RAB: analisa AHSP', () => {
  const catalog = hsdCatalog();
  const analysis = createAnalysis(findTemplate('beton.k225'), { catalog });
  const { unitPrice } = computeAnalysis(analysis);
  const ahspItem = (key, fields) => item(key, { uraian: `Beton ${key}`, satuan: 'm3', harga: unitPrice, hargaDefault: unitPrice, volume: 2, ahsp: analysis, ...fields });

  it('harga dasar usang, harga ditimpa manual, biaya umum > 15%, satuan beda', () => {
    const stale = { ...analysis, comps: analysis.comps.map((c, i) => (i === 0 ? { ...c, harga: c.harga + 1000 } : c)) };
    const state = {
      categories: [
        {
          id: 'struktur',
          name: 'Struktur',
          items: [
            ahspItem('usang', { ahsp: stale, harga: computeAnalysis(stale).unitPrice }),
            ahspItem('manual', { harga: unitPrice + 5000 }),
            ahspItem('mahal', { ahsp: { ...analysis, overhead: 20 }, harga: computeAnalysis({ ...analysis, overhead: 20 }).unitPrice }),
            ahspItem('satuan', { satuan: 'm2' }),
          ],
        },
      ],
    };
    const result = auditBoq(state, { catalog });
    expect(find(result, 'ahsp-outdated', 'usang').fix.analysis.comps[0].harga).toBe(analysis.comps[0].harga);
    expect(find(result, 'ahsp-override', 'manual').fix.type).toBe('analysis');
    expect(find(result, 'ahsp-overhead', 'mahal').fix.analysis.overhead).toBe(15);
    expect(find(result, 'ahsp-unit', 'satuan').severity).toBe('warning');
    expect(find(result, 'ahsp-outdated', 'manual')).toBeUndefined();
  });

  it('analisa estimasi & harga komponen perkiraan → info', () => {
    const estimate = createAnalysis(findTemplate('lain.paving-6'), { catalog });
    const state = { categories: [{ id: 'lain', name: 'Lain', items: [item('paving', { satuan: 'm2', ahsp: estimate, harga: computeAnalysis(estimate).unitPrice, volume: 10 })] }] };
    const result = auditBoq(state, { catalog });
    expect(find(result, 'ahsp-estimate', 'paving').severity).toBe('info');
    expect(find(result, 'ahsp-estimated-price', 'paving').detail).toMatch(/Paving block/i);
  });

  it('koefisien pustaka lama → peringatan + perbarui ke tabel resmi; seri K → info padanan resmi', () => {
    const previous = (id, extra = {}) => createAnalysis({ ...findTemplate(id), ...extra, components: AHSP_PREVIOUS[id] }, { catalog });
    const galian = previous('tanah.galian-1m');
    const genteng = previous('atap.genteng-beton', { source: 'estimasi' });
    const disunting = previous('tanah.galian-1m');
    disunting.comps[0].koef = 0.8;
    const k225 = createAnalysis(findTemplate('beton.k225'), { catalog });
    const priced = (analysis) => computeAnalysis(analysis).unitPrice;
    const state = {
      categories: [
        {
          id: 'tanah',
          name: 'Tanah',
          items: [
            item('galian', { satuan: 'm3', ahsp: galian, harga: priced(galian), volume: 10 }),
            item('genteng', { satuan: 'm2', ahsp: genteng, harga: priced(genteng), volume: 20 }),
            item('disunting', { uraian: 'galian lain', satuan: 'm3', ahsp: disunting, harga: priced(disunting), volume: 1 }),
            item('k225', { satuan: 'm3', ahsp: k225, harga: priced(k225), volume: 1 }),
          ],
        },
      ],
    };
    const result = auditBoq(state, { catalog });
    const lib = find(result, 'ahsp-library', 'galian');
    expect(lib).toMatchObject({ severity: 'warning', fix: { type: 'analysis', label: 'Perbarui ke koefisien resmi' } });
    expect(lib.title).toMatch(/Permen PUPR 8\/2023 · U\.3\.4\.1\.a\.1/);
    expect(lib.detail).toMatch(/Koef\. Mandor: 0,025 → 0,038/);
    expect(lib.impact).toBe((126731 - 124300) * 10);
    expect(analysisLibraryStatus(lib.fix.analysis).status).toBe('official');
    // Estimasi lama yang kini punya tabel resmi: satu temuan saja, dan analisanya menjadi resmi.
    expect(find(result, 'ahsp-library', 'genteng').fix.analysis.src).toBe('sni');
    expect(find(result, 'ahsp-estimate', 'genteng')).toBeUndefined();
    // Koefisien yang sudah disunting pengguna tidak disentuh.
    expect(find(result, 'ahsp-library', 'disunting')).toBeUndefined();
    expect(find(result, 'ahsp-legacy', 'k225')).toMatchObject({ severity: 'info', fix: null });
    expect(find(result, 'ahsp-legacy', 'k225').detail).toMatch(/f'c 20 MPa.*SE 47\/2026 · 2\.2\.1\.4\.5/);
    // Perbaikan lewat aksi RAB biasa → temuan hilang, harga mengikuti analisa baru.
    const fixed = actions.setItemAnalysis(state, 'tanah', 'galian', lib.fix.analysis);
    expect(fixed.categories[0].items[0].harga).toBe(126731);
    expect(find(auditBoq(fixed, { catalog }), 'ahsp-library', 'galian')).toBeUndefined();
  });

  it('jejak kalkulator: volume diubah setelah dikirim → info', () => {
    const state = { categories: [{ id: 'x', name: 'X', items: [item('t', { volume: 12, trace: { t1: 10 } }), item('ok', { uraian: 'lain', volume: 4, trace: { t1: 1.5, t2: 2.5 } })] }] };
    const result = auditBoq(state);
    expect(find(result, 'trace-modified', 't').detail).toMatch(/Kalkulator: 10 m2; sekarang 12 m2/);
    expect(find(result, 'trace-modified', 'ok')).toBeUndefined();
  });
});

describe('aksi perbaikan', () => {
  const state = {
    categories: [
      { id: 'a', name: 'A', items: [item('x', { volume: 2, trace: { t1: 2 } }), item('std', { volume: 3, custom: false, harga: 5, hargaDefault: 4 })] },
      { id: 'b', name: 'B', items: [item('y', { volume: 5, trace: { t1: 1, t2: 4 } })] },
    ],
  };

  it('gabung: volume & jejak dijumlahkan; item kustom sumber dihapus, item standar dikembalikan ke 0', () => {
    const merged = actions.mergeItems(state, { catId: 'b', itemKey: 'y' }, { catId: 'a', itemKey: 'x' });
    expect(merged.categories[0].items[0]).toMatchObject({ volume: 7, trace: { t1: 3, t2: 4 } });
    expect(merged.categories[1].items).toHaveLength(0);
    const reset = actions.mergeItems(state, { catId: 'a', itemKey: 'std' }, { catId: 'a', itemKey: 'x' });
    expect(reset.categories[0].items.find((i) => i.key === 'std')).toMatchObject({ volume: 0, harga: 4 });
    expect(actions.mergeItems(state, { catId: 'a', itemKey: 'x' }, { catId: 'a', itemKey: 'x' })).toBe(state);
  });

  it('patchItem menimpa field tanpa menyentuh item lain', () => {
    const next = actions.patchItem(state, 'a', 'std', { harga: 9, hargaDefault: 9 });
    expect(next.categories[0].items[1]).toMatchObject({ harga: 9, hargaDefault: 9, volume: 3 });
    expect(next.categories[0].items[0]).toBe(state.categories[0].items[0]);
  });
});
