/**
 * Daftar Harga Satuan Dasar (HSD) — fungsi murni.
 *
 * Bentuk daftar harga di aplikasi:
 *   { id, name, region, year, source, builtin?, cats: [{ id, name, order }],
 *     items: [{ key, cat, code, uraian, satuan, harga, flag, order }] }
 *
 * Daftar bawaan (Kota Semarang TA 2026) dibangun dari `ITEM_DATABASE` dengan key item yang SAMA
 * dengan item standar di RAB (`<kategori>-<indeks>`), sehingga daftar turunan (duplikat) bisa
 * diterapkan ke RAB dengan pencocokan key yang tepat.
 */

import { ITEM_DATABASE } from '../data/itemDatabase.js';
import { buildCatalog, computeAnalysis, kindOfCode, refreshAnalysisPrices } from './ahsp.js';

export const BUILTIN_PRICE_LIST_ID = 'builtin-semarang-2026';
export const BUILTIN_PRICE_LIST_NAME = 'Kota Semarang TA 2026';
export const BUILTIN_PRICE_LIST_SOURCE =
  'Perwali Kota Semarang No. 30 Tahun 2025 tentang Standarisasi Harga Satuan Bahan Bangunan, Upah dan Analisa Pekerjaan (TA 2026)';

const text = (value) => (typeof value === 'string' ? value.trim() : value === null || value === undefined ? '' : String(value).trim());
const finite = (value, fallback = 0) => {
  const parsed = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const money = (value) => Math.max(0, Math.round(finite(value) * 100) / 100);

let builtinCache = null;
export function builtinPriceList() {
  if (!builtinCache) {
    builtinCache = Object.freeze({
      id: BUILTIN_PRICE_LIST_ID,
      name: BUILTIN_PRICE_LIST_NAME,
      region: 'Kota Semarang',
      year: 2026,
      source: BUILTIN_PRICE_LIST_SOURCE,
      builtin: true,
      cats: ITEM_DATABASE.categories.map((cat, order) => ({ id: cat.id, name: cat.name, order })),
      items: ITEM_DATABASE.categories.flatMap((cat) =>
        cat.items.map(([code, uraian, satuan, harga, flag], index) => ({
          key: `${cat.id}-${index}`,
          cat: cat.id,
          code,
          uraian,
          satuan,
          harga,
          flag: flag || '',
          order: index,
        }))
      ),
    });
  }
  return builtinCache;
}

export function normalizePriceList(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cats = (Array.isArray(raw.cats) ? raw.cats : [])
    .filter((cat) => cat && text(cat.id))
    .map((cat, order) => ({ id: text(cat.id), name: text(cat.name) || text(cat.id), order: finite(cat.order, order) }))
    .sort((a, b) => a.order - b.order);
  const seen = new Set();
  const items = [];
  (Array.isArray(raw.items) ? raw.items : []).forEach((item, index) => {
    if (!item || !text(item.uraian)) return;
    let key = text(item.key) || `item-${index}`;
    while (seen.has(key)) key = `${key}_`;
    seen.add(key);
    items.push({
      key,
      cat: text(item.cat) || cats[0]?.id || 'lain_lain',
      code: text(item.code),
      uraian: text(item.uraian),
      satuan: text(item.satuan),
      harga: money(item.harga),
      flag: text(item.flag),
      order: finite(item.order, index),
    });
  });
  // Kategori yang dirujuk item tetapi belum terdaftar ditambahkan (mis. hasil impor).
  for (const item of items) {
    if (!cats.some((cat) => cat.id === item.cat)) cats.push({ id: item.cat, name: item.cat, order: cats.length });
  }
  return {
    id: text(raw.id),
    name: text(raw.name) || 'Daftar harga tanpa nama',
    region: text(raw.region),
    year: Math.round(finite(raw.year, 0)) || null,
    source: text(raw.source),
    builtin: Boolean(raw.builtin),
    cats,
    items,
  };
}

/** Bentuk kategori seperti `ITEM_DATABASE` — dipakai katalog harga dasar AHSP. */
export function priceListCatalogCategories(list) {
  const clean = normalizePriceList(list) || builtinPriceList();
  return clean.cats.map((cat) => ({
    id: cat.id,
    name: cat.name,
    items: clean.items.filter((item) => item.cat === cat.id).map((item) => [item.code, item.uraian, item.satuan, item.harga, item.flag]),
  }));
}

export const itemKind = (item) => kindOfCode(item?.code);

/* ------------------------------------------------------------------ Penyesuaian massal */

/**
 * Menyesuaikan harga secara massal.
 * @param {object} list
 * @param {{ percent: number, kinds?: string[]|null, cats?: string[]|null, keys?: Set<string>|null, rounding?: number }} options
 *   `rounding`: kelipatan pembulatan hasil (1, 100, 500, 1000 …). `keys`: batasi ke item tertentu (mis. hasil pencarian).
 * @returns {{ list: object, changed: number }}
 */
export function adjustPrices(list, { percent, kinds = null, cats = null, keys = null, rounding = 1 }) {
  const clean = normalizePriceList(list);
  const factor = 1 + finite(percent) / 100;
  const step = Math.max(0.01, finite(rounding, 1));
  let changed = 0;
  const items = clean.items.map((item) => {
    if (kinds && kinds.length && !kinds.includes(itemKind(item))) return item;
    if (cats && cats.length && !cats.includes(item.cat)) return item;
    if (keys && !keys.has(item.key)) return item;
    const next = Math.max(0, Math.round((item.harga * factor) / step) * step);
    const harga = Math.round(next * 100) / 100;
    if (harga === item.harga) return item;
    changed += 1;
    return { ...item, harga };
  });
  return { list: { ...clean, items }, changed };
}

/* ------------------------------------------------------------------ Impor dari Excel / CSV */

// Judul kolom daftar harga resmi bervariasi ("Uraian Barang", "Harga Satuan (Rp)", "Sat.") → cocokkan awalannya.
const HEADER_PATTERNS = {
  code: /^(kode|code)\b/i,
  uraian: /^(uraian|nama|deskripsi|jenis|barang|item)\b/i,
  satuan: /^(satuan|sat\b|sat\.|unit)/i,
  harga: /^(harga|hsd|rp)\b/i,
  cat: /^(kategori|kelompok|category|bagian|divisi)\b/i,
};

/** Mengurai angka harga gaya Indonesia: "Rp 1.234.567,50", "145000", "145.000" → angka. */
export function parsePrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let raw = text(value).replace(/rp\.?/i, '').replace(/\s/g, '');
  if (!raw) return null;
  if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(raw)) raw = raw.replace(/\./g, '');
  if (!/^\d*\.?\d+$/.test(raw)) return null;
  const number = parseFloat(raw);
  return Number.isFinite(number) ? number : null;
}

/** Menemukan baris judul & indeks kolom (kode, uraian, satuan, harga, kategori) dari baris-baris tabel. */
export function detectColumns(rows) {
  const limit = Math.min(rows.length, 20);
  for (let r = 0; r < limit; r++) {
    const row = rows[r] || [];
    const map = {};
    row.forEach((cell, c) => {
      const label = text(cell).replace(/\s+/g, ' ');
      for (const [field, pattern] of Object.entries(HEADER_PATTERNS)) {
        if (map[field] === undefined && pattern.test(label)) map[field] = c;
      }
    });
    if (map.uraian !== undefined && map.harga !== undefined) return { headerRow: r, columns: map };
  }
  return null;
}

const slug = (value) =>
  text(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'lain_lain';

/**
 * Mengubah baris tabel (array of array, hasil sheet_to_json header:1 atau CSV) menjadi item daftar harga.
 * @param {Array<Array>} rows
 * @param {{ categories?: Array<{id,name}>, fallbackCategory?: string }} [options] kategori yang dikenal
 *   untuk mencocokkan kolom "Kategori" berdasarkan id atau nama.
 * @returns {{ items: Array, errors: string[], headerRow: number|null }}
 */
export function parseImportRows(rows, { categories = builtinPriceList().cats, fallbackCategory = 'lain_lain' } = {}) {
  const detected = detectColumns(rows || []);
  if (!detected) return { items: [], errors: ['Kolom "Uraian" dan "Harga" tidak ditemukan di 20 baris pertama.'], headerRow: null };
  const { headerRow, columns } = detected;
  const byName = new Map(categories.map((cat) => [cat.name.toLowerCase(), cat.id]));
  const byId = new Set(categories.map((cat) => cat.id));
  const items = [];
  const errors = [];
  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const uraian = text(row[columns.uraian]);
    if (!uraian) continue;
    const harga = parsePrice(row[columns.harga]);
    if (harga === null) {
      errors.push(`Baris ${r + 1}: harga "${text(row[columns.harga])}" tidak terbaca (${uraian}).`);
      continue;
    }
    const rawCat = columns.cat !== undefined ? text(row[columns.cat]) : '';
    const cat = rawCat ? (byId.has(rawCat) ? rawCat : byName.get(rawCat.toLowerCase()) || slug(rawCat)) : fallbackCategory;
    items.push({
      code: columns.code !== undefined ? text(row[columns.code]) : '',
      uraian,
      satuan: columns.satuan !== undefined ? text(row[columns.satuan]) : '',
      harga: money(harga),
      cat,
      catName: rawCat || undefined,
    });
  }
  return { items, errors, headerRow };
}

const norm = (value) => text(value).toLowerCase().replace(/\s+/g, ' ');

/** Kunci pencocokan: kode + uraian (paling tepat), lalu kode saja bila unik, lalu uraian. */
function indexItems(items) {
  const byCodeName = new Map();
  const byCode = new Map();
  const byName = new Map();
  for (const item of items) {
    if (item.code) byCodeName.set(`${norm(item.code)}|${norm(item.uraian)}`, item);
    if (item.code) byCode.set(norm(item.code), byCode.has(norm(item.code)) ? null : item);
    byName.set(norm(item.uraian), byName.has(norm(item.uraian)) ? null : item);
  }
  return (candidate) =>
    (candidate.code && byCodeName.get(`${norm(candidate.code)}|${norm(candidate.uraian)}`)) ||
    byName.get(norm(candidate.uraian)) ||
    (candidate.code && byCode.get(norm(candidate.code))) ||
    null;
}

/**
 * Menggabungkan hasil impor ke daftar harga: item yang cocok diperbarui harganya (dan satuannya bila
 * diisi), item baru ditambahkan ke kategorinya.
 * @returns {{ list: object, updated: number, added: number, unchanged: number }}
 */
export function mergeImport(list, imported) {
  const clean = normalizePriceList(list);
  const items = clean.items.map((item) => ({ ...item }));
  // Sumber daya yang sama (mis. "Mandor") bisa tercantum di banyak kategori → semua barisnya diperbarui.
  const groups = new Map();
  const groupKey = (entry) => (entry.code ? `${norm(entry.code)}|${norm(entry.uraian)}` : `|${norm(entry.uraian)}`);
  for (const item of items) {
    for (const key of new Set([groupKey(item), `|${norm(item.uraian)}`])) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
  }
  const cats = [...clean.cats];
  let updated = 0;
  let added = 0;
  let unchanged = 0;
  let serial = 0;
  // Item baru dari berkas yang sama dikelompokkan per kategori (struktur berkas dipertahankan).
  const addedGroups = new Map();
  for (const entry of imported) {
    const matches = groups.get(groupKey(entry)) || groups.get(`|${norm(entry.uraian)}`) || addedGroups.get(`${entry.cat}::${groupKey(entry)}`) || [];
    if (matches.length) {
      let changedAny = false;
      for (const target of matches) {
        const satuan = entry.satuan || target.satuan;
        if (target.harga === entry.harga && target.satuan === satuan) continue;
        target.harga = entry.harga;
        target.satuan = satuan;
        changedAny = true;
      }
      if (changedAny) updated += 1;
      else unchanged += 1;
      continue;
    }
    if (!cats.some((cat) => cat.id === entry.cat)) cats.push({ id: entry.cat, name: entry.catName || entry.cat, order: cats.length });
    const order = items.filter((item) => item.cat === entry.cat).length;
    const item = {
      key: `imp-${Date.now().toString(36)}-${(serial++).toString(36)}`,
      cat: entry.cat,
      code: entry.code,
      uraian: entry.uraian,
      satuan: entry.satuan,
      harga: entry.harga,
      flag: '',
      order,
    };
    items.push(item);
    addedGroups.set(`${item.cat}::${groupKey(item)}`, [item]);
    added += 1;
  }
  return { list: { ...clean, cats, items }, updated, added, unchanged };
}

/** Baris tabel untuk ekspor (judul + isi) — dibaca ulang oleh `parseImportRows`. */
export function exportRows(list) {
  const clean = normalizePriceList(list);
  const catName = new Map(clean.cats.map((cat) => [cat.id, cat.name]));
  return [
    ['Kategori', 'Kode', 'Uraian', 'Satuan', 'Harga'],
    ...clean.cats.flatMap((cat) =>
      clean.items.filter((item) => item.cat === cat.id).map((item) => [catName.get(item.cat), item.code, item.uraian, item.satuan, item.harga])
    ),
  ];
}

/* ------------------------------------------------------------------ Menerapkan ke RAB */

/**
 * Rencana penerapan daftar harga ke RAB (tanpa mengubah state).
 *
 * - Item standar (non-kustom) dicocokkan dengan key yang sama (daftar turunan bawaan), lalu kode+uraian / uraian.
 * - Harga yang sudah diubah manual (harga ≠ hargaDefault) tidak ditimpa kecuali `overwriteEdited`.
 * - `addMissing`: item daftar yang belum ada di RAB ditambahkan ke kategori dengan id yang sama.
 */
export function planPriceListApply(state, list, { overwriteEdited = false, addMissing = false } = {}) {
  const clean = normalizePriceList(list);
  const byKey = new Map(clean.items.map((item) => [item.key, item]));
  const find = indexItems(clean.items);
  const used = new Set();
  const changes = [];
  let skippedEdited = 0;
  let unchanged = 0;
  let notFound = 0;

  for (const cat of state?.categories || []) {
    for (const item of cat.items || []) {
      if (item.custom) continue;
      const match = byKey.get(item.key) || find(item);
      if (!match) {
        notFound += 1;
        continue;
      }
      used.add(match.key);
      const edited = Math.round((Number(item.harga) || 0) * 100) !== Math.round((Number(item.hargaDefault) || 0) * 100);
      if (edited && !overwriteEdited) {
        skippedEdited += 1;
        continue;
      }
      if (item.harga === match.harga && item.hargaDefault === match.harga) {
        unchanged += 1;
        continue;
      }
      changes.push({ catId: cat.id, itemKey: item.key, uraian: item.uraian, satuan: item.satuan, from: Number(item.harga) || 0, to: match.harga, volume: Number(item.volume) || 0 });
    }
  }

  const additions = [];
  if (addMissing) {
    const catIds = new Set((state?.categories || []).map((cat) => cat.id));
    for (const item of clean.items) {
      if (used.has(item.key) || !catIds.has(item.cat)) continue;
      additions.push(item);
    }
  }

  const delta = changes.reduce((sum, change) => sum + (change.to - change.from) * change.volume, 0);
  return { changes, additions, skippedEdited, unchanged, notFound, delta };
}

/** Menerapkan rencana ke state (murni). */
export function applyPriceListPlan(state, plan, list) {
  const clean = normalizePriceList(list);
  const changeMap = new Map(plan.changes.map((change) => [`${change.catId}::${change.itemKey}`, change.to]));
  const additions = new Map();
  for (const item of plan.additions) {
    if (!additions.has(item.cat)) additions.set(item.cat, []);
    additions.get(item.cat).push(item);
  }
  const takenKeys = new Set((state.categories || []).flatMap((cat) => cat.items.map((item) => item.key)));
  const categories = state.categories.map((cat) => {
    const items = cat.items.map((item) => {
      const to = changeMap.get(`${cat.id}::${item.key}`);
      return to === undefined ? item : { ...item, harga: to, hargaDefault: to };
    });
    for (const add of additions.get(cat.id) || []) {
      let key = add.key;
      while (takenKeys.has(key)) key = `${key}_pl`;
      takenKeys.add(key);
      items.push({ code: add.code, uraian: add.uraian, satuan: add.satuan, hargaDefault: add.harga, harga: add.harga, source: add.flag || 'Daftar harga', volume: 0, custom: false, key });
    }
    return items === cat.items ? cat : { ...cat, items };
  });
  return {
    ...state,
    project: { ...state.project, priceList: clean.id || BUILTIN_PRICE_LIST_ID, priceListName: clean.name },
    categories,
  };
}

/** Katalog harga dasar AHSP dari sebuah daftar harga. */
export const priceListCatalog = (list) => buildCatalog(priceListCatalogCategories(list));

/**
 * Memperbarui harga dasar semua analisa AHSP di RAB dari daftar harga (kode yang sama), lalu
 * menghitung ulang harga satuannya. @returns {{ state: object, updated: number }}
 */
export function refreshAnalysesFromList(state, list) {
  const catalog = priceListCatalog(list);
  let updated = 0;
  const categories = (state?.categories || []).map((cat) => {
    let touched = false;
    const items = cat.items.map((item) => {
      if (!item.ahsp) return item;
      const { analysis, changed } = refreshAnalysisPrices(item.ahsp, catalog);
      if (!analysis || changed.length === 0) return item;
      touched = true;
      updated += 1;
      const { unitPrice } = computeAnalysis(analysis);
      return { ...item, ahsp: analysis, harga: unitPrice, hargaDefault: unitPrice };
    });
    return touched ? { ...cat, items } : cat;
  });
  return { state: updated ? { ...state, categories } : state, updated };
}
