import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PRICE_LIST_ID,
  adjustPrices,
  applyPriceListPlan,
  builtinPriceList,
  detectColumns,
  exportRows,
  mergeImport,
  parseImportRows,
  parsePrice,
  planPriceListApply,
  priceListCatalog,
  refreshAnalysesFromList,
} from './priceList.js';
import { createAnalysis, findTemplate } from './ahsp.js';
import * as actions from '../context/boqActions.js';
import { blankState, ensureOrder, normalizeState } from './normalize.js';
import { docToState, stateToDoc } from '../services/cloud/codec.js';
import { sanitizeTree } from '../services/cloud/tree.js';
import { MemoryServer } from '../services/cloud/drivers/memoryDriver.js';
import { createRulesEngine } from '../services/cloud/testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from '../services/cloud/rulesSpec.js';
import { Outbox } from '../services/cloud/outbox.js';
import { WorkspaceClient } from '../services/cloud/workspace.js';
import { PriceListClient, priceListPaths } from '../services/cloud/priceLists.js';
import { WORKSPACE_ROOT } from '../services/cloud/config.js';

const fresh = () => ensureOrder(blankState('2026-01-01'));
const cloneList = (list, patch = {}) => ({ ...JSON.parse(JSON.stringify(list)), builtin: false, id: 'pl_x', ...patch });

describe('daftar harga bawaan', () => {
  it('berisi semua item database dengan key yang sama dengan item standar RAB', () => {
    const list = builtinPriceList();
    const state = fresh();
    const stateKeys = state.categories.flatMap((cat) => cat.items.map((item) => item.key));
    expect(list.items.map((item) => item.key)).toEqual(stateKeys);
    expect(list.id).toBe(BUILTIN_PRICE_LIST_ID);
    expect(priceListCatalog(list).byCode.get('L.01.01')).toMatchObject({ uraian: 'Pekerja', harga: 145000 });
  });
});

describe('penyesuaian massal', () => {
  it('menaikkan harga per jenis dengan pembulatan', () => {
    const { list, changed } = adjustPrices(builtinPriceList(), { percent: 5, kinds: ['upah'], rounding: 1000 });
    const pekerja = list.items.find((item) => item.code === 'L.01.01');
    expect(pekerja.harga).toBe(152000); // 145.000 × 1,05 = 152.250 → kelipatan 1.000
    expect(list.items.find((item) => item.code === 'M.52').harga).toBe(69950); // bahan tidak tersentuh
    expect(changed).toBeGreaterThan(10);
  });

  it('hanya item terpilih (hasil saringan) & penurunan harga', () => {
    const base = builtinPriceList();
    const target = base.items.find((item) => item.code === 'M.47');
    const { list, changed } = adjustPrices(base, { percent: -10, keys: new Set([target.key]), rounding: 1 });
    expect(changed).toBe(1);
    expect(list.items.find((item) => item.key === target.key).harga).toBe(346320);
  });
});

describe('impor Excel/CSV', () => {
  it('mengurai harga gaya Indonesia', () => {
    expect(parsePrice('Rp 1.234.567,50')).toBe(1234567.5);
    expect(parsePrice('145.000')).toBe(145000);
    expect(parsePrice(170000)).toBe(170000);
    expect(parsePrice('12,5')).toBe(12.5);
    expect(parsePrice('-')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
  });

  it('mendeteksi baris judul di bawah kop & memetakan kategori', () => {
    const rows = [
      ['DAFTAR HARGA SATUAN DASAR'],
      ['Kabupaten Contoh 2027'],
      [],
      ['No', 'Kode', 'Uraian Barang', 'Satuan', 'Harga Satuan (Rp)', 'Kategori'],
      [1, 'L.01.01', 'Pekerja', 'OH', '150.000', 'Pekerjaan Persiapan'],
      [2, 'M.52', 'Semen Portland', 'Sak', 'Rp 72.500', 'struktur'],
      [3, 'X.1', 'Barang Baru', 'Buah', '9.999', 'Kelompok Khusus'],
      [4, '', 'Tanpa harga', 'm', '', ''],
      [5, '', '', '', '', ''],
    ];
    expect(detectColumns(rows)).toEqual({ headerRow: 3, columns: { code: 1, uraian: 2, satuan: 3, harga: 4, cat: 5 } });
    const result = parseImportRows(rows);
    expect(result.items).toEqual([
      { code: 'L.01.01', uraian: 'Pekerja', satuan: 'OH', harga: 150000, cat: 'persiapan', catName: 'Pekerjaan Persiapan' },
      { code: 'M.52', uraian: 'Semen Portland', satuan: 'Sak', harga: 72500, cat: 'struktur', catName: 'struktur' },
      { code: 'X.1', uraian: 'Barang Baru', satuan: 'Buah', harga: 9999, cat: 'kelompok_khusus', catName: 'Kelompok Khusus' },
    ]);
    expect(result.errors).toEqual(['Baris 8: harga "" tidak terbaca (Tanpa harga).']);
    expect(parseImportRows([['a', 'b'], [1, 2]]).errors[0]).toMatch(/tidak ditemukan/);
  });

  it('menggabungkan: perbarui yang cocok, tambah yang baru; ekspor ⇄ impor bolak-balik', () => {
    const base = cloneList(builtinPriceList());
    const imported = parseImportRows([
      ['Kode', 'Uraian', 'Satuan', 'Harga'],
      ['L.01.01', 'Pekerja', 'OH', 150000],
      ['L.04.01', 'Mandor', 'OH', 170000],
      ['', 'Barang Baru', 'Buah', 1000],
    ]).items;
    const { list, updated, added, unchanged } = mergeImport(base, imported);
    expect({ updated, added, unchanged }).toEqual({ updated: 1, added: 1, unchanged: 1 });
    // Pekerja tercantum di banyak kategori → semua barisnya ikut diperbarui.
    const pekerja = list.items.filter((item) => item.code === 'L.01.01');
    expect(pekerja.length).toBeGreaterThan(5);
    expect(pekerja.every((item) => item.harga === 150000)).toBe(true);
    expect(list.items.find((item) => item.uraian === 'Barang Baru')).toMatchObject({ harga: 1000, cat: 'lain_lain' });

    const roundTrip = mergeImport({ name: 'kosong', cats: [], items: [] }, parseImportRows(exportRows(base), { categories: base.cats }).items);
    expect(roundTrip.added).toBe(base.items.length);
  });
});

describe('menerapkan daftar ke RAB', () => {
  const pekerjaKey = (state) => state.categories[0].items[0].key;

  it('memperbarui harga standar, melewati yang diubah manual, mencatat daftar di proyek', () => {
    let state = fresh();
    state = actions.setItemVolume(state, state.categories[0].id, pekerjaKey(state), '10');
    state = actions.setItemPrice(state, state.categories[0].id, state.categories[0].items[1].key, '999'); // diubah manual
    const list = adjustPrices(cloneList(builtinPriceList(), { name: 'Kab. Contoh 2027' }), { percent: 10, rounding: 1 }).list;

    const plan = planPriceListApply(state, list);
    expect(plan.skippedEdited).toBe(1);
    expect(plan.changes.length).toBe(state.categories.flatMap((cat) => cat.items).length - 1);
    expect(plan.delta).toBeCloseTo(10 * 14500, 6);

    const next = applyPriceListPlan(state, plan, list);
    expect(next.categories[0].items[0]).toMatchObject({ harga: 159500, hargaDefault: 159500, volume: 10 });
    expect(next.categories[0].items[1].harga).toBe(999);
    expect(next.project).toMatchObject({ priceList: 'pl_x', priceListName: 'Kab. Contoh 2027' });

    const overwrite = planPriceListApply(state, list, { overwriteEdited: true });
    expect(overwrite.skippedEdited).toBe(0);
  });

  it('menambah item daftar yang belum ada (key unik) & item kustom tidak disentuh', () => {
    const state = actions.addCustomItem(fresh(), 'persiapan', actions.normalizeCustomItemInput('Item Saya', 'ls', 5000, 1));
    const extra = { key: 'imp-1', cat: 'persiapan', code: 'X.9', uraian: 'Pagar Seng Proyek', satuan: 'm', harga: 85000, flag: '', order: 99 };
    const list = cloneList(builtinPriceList(), { items: [...builtinPriceList().items, extra] });
    const plan = planPriceListApply(state, list, { addMissing: true });
    expect(plan.additions.map((item) => item.uraian)).toEqual(['Pagar Seng Proyek']);
    const next = applyPriceListPlan(state, plan, list);
    const added = next.categories[0].items.find((item) => item.uraian === 'Pagar Seng Proyek');
    expect(added).toMatchObject({ harga: 85000, custom: false, key: 'imp-1' });
    expect(next.categories[0].items.find((item) => item.uraian === 'Item Saya').harga).toBe(5000);
  });

  it('memperbarui harga dasar analisa AHSP dari daftar', () => {
    const analysis = createAnalysis(findTemplate('tanah.galian-1m'));
    const state = actions.addAnalysisItem(fresh(), 'tanah_pondasi', { key: 'g1', uraian: 'Galian', satuan: 'm3', analysis });
    const list = cloneList(builtinPriceList(), {
      items: builtinPriceList().items.map((item) => (item.code === 'L.01.01' ? { ...item, harga: 200000 } : item)),
    });
    const { state: next, updated } = refreshAnalysesFromList(state, list);
    expect(updated).toBe(1);
    const item = next.categories.find((cat) => cat.id === 'tanah_pondasi').items.find((it) => it.key === 'g1');
    expect(item.harga).toBe(Math.round((0.75 * 200000 + 0.038 * 170000) * 1.1));
  });

  it('pilihan daftar harga proyek tersimpan di dokumen & bertahan dimuat ulang', () => {
    const state = { ...fresh(), project: { ...fresh().project, priceList: 'pl_x', priceListName: 'Kab. Contoh' } };
    const doc = sanitizeTree(stateToDoc(state));
    expect(doc.project).toMatchObject({ priceList: 'pl_x', priceListName: 'Kab. Contoh' });
    expect(docToState(doc).project).toMatchObject({ priceList: 'pl_x', priceListName: 'Kab. Contoh' });
    expect(normalizeState(JSON.parse(JSON.stringify(state))).project.priceList).toBe('pl_x');
  });
});

describe('PriceListClient & Security Rules', () => {
  const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
  const auth = (uid, email) => ({ uid, token: { email, email_verified: true } });
  const OWNER = auth('u-owner', DEFAULT_OWNER_EMAIL);
  const EDITOR = auth('u-editor', 'edi@contoh.com');

  function setup() {
    const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
    const rules = server.rules;
    server.rules = null;
    server.apply({ [abs('members/u-owner')]: { role: 'master' }, [abs('members/u-editor')]: { role: 'editor' } });
    server.rules = rules;
    const client = (who, role) => {
      const workspace = new WorkspaceClient({
        driver: server.connect({ auth: who }),
        outbox: new Outbox({ prefix: `o-${who.uid}` }),
        getIdentity: () => ({ id: who.uid, uid: who.uid, sessionId: who.uid, name: who.uid, role }),
        readTimeoutMs: 200,
      });
      return { workspace, lists: new PriceListClient({ workspace }) };
    };
    return { server, master: client(OWNER, 'master'), editor: client(EDITOR, 'editor') };
  }

  it('Master membuat, menyimpan (patch per field), dan menghapus; Editor hanya membaca', async () => {
    const { server, master, editor } = setup();
    const id = await master.lists.create({ ...builtinPriceList(), builtin: false, name: 'Kab. Contoh 2027', region: 'Kab. Contoh', year: 2027 });
    const loaded = await editor.lists.load(id);
    expect(loaded.items).toHaveLength(builtinPriceList().items.length);
    expect(loaded).toMatchObject({ name: 'Kab. Contoh 2027', region: 'Kab. Contoh', year: 2027 });

    const edited = { ...loaded, items: loaded.items.map((item) => (item.code === 'L.01.01' ? { ...item, harga: 151000 } : item)) };
    await master.lists.save(id, edited, loaded);
    // Isi daftar ditulis sebagai patch per field: hanya harga item Pekerja yang berubah.
    const dataPaths = Object.keys(master.workspace.driver.writes.at(-1)).filter((path) => path.includes('/priceListData/'));
    expect(dataPaths).toHaveLength(loaded.items.filter((item) => item.code === 'L.01.01').length);
    expect(dataPaths.every((path) => path.endsWith('/harga'))).toBe(true);
    void server;
    expect((await master.lists.load(id)).items.find((item) => item.code === 'L.01.01').harga).toBe(151000);

    await expect(editor.lists.save(id, edited, loaded)).rejects.toThrow(/PERMISSION_DENIED/);
    await expect(editor.lists.remove(id)).rejects.toThrow(/PERMISSION_DENIED/);
    await expect(master.lists.save(BUILTIN_PRICE_LIST_ID, edited, loaded)).rejects.toThrow(/bawaan/);

    const seen = [];
    editor.lists.watchIndex((list) => seen.push(list));
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.at(-1)).toMatchObject([{ id, name: 'Kab. Contoh 2027', itemCount: loaded.items.length }]);

    await master.lists.remove(id);
    expect(await master.workspace.read(priceListPaths.meta(id))).toBeNull();
    await expect(master.lists.load(id)).rejects.toThrow(/tidak ditemukan/);
  });
});
