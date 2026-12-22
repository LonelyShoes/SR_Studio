/**
 * Deteksi & deskripsi perubahan dokumen BoQ (fungsi murni, tanpa React/driver).
 *
 * Masukan: pohon dokumen SEBELUM perubahan (`stateToDoc`) dan patch hasil `diffTree(before, after)`.
 * Keluaran: daftar catatan per item / kategori / data proyek yang dipakai oleh
 *   - undo/redo (label langkah, mis. `Volume "Galian Tanah"`), dan
 *   - riwayat perubahan per item di cloud (siapa mengubah apa, dari berapa ke berapa).
 */

import { decodeKey, encodeKey } from './keys.js';
import { AHSP_SOURCE_PREFIX, isAnalysisSource } from '../../utils/ahsp.js';
import { DEFAULT_COSTS, encodeCosts, normalizeCosts } from '../../utils/costs.js';
import { isPlainObject } from './tree.js';

export const FIELD_LABELS = Object.freeze({
  volume: 'Volume',
  harga: 'Harga satuan',
  hargaDefault: 'Harga dasar',
  uraian: 'Uraian',
  satuan: 'Satuan',
  code: 'Kode',
  source: 'Sumber',
  custom: 'Item kustom',
  sharedWallReduced: 'Reduksi dinding bersama',
  sharedWallPercent: 'Persen reduksi',
  originalVolume: 'Volume asli',
  name: 'Nama',
  location: 'Lokasi',
  date: 'Tanggal',
  client: 'Klien',
  clusterUnits: 'Jumlah unit',
  clusterTypology: 'Tipologi cluster',
  clusterRowUnits: 'Unit per baris',
  buildingAreaPerUnit: 'Luas bangunan per unit',
  ppn: 'PPN',
  ahsp: 'Analisa harga (AHSP)',
  'costs.overhead': 'Biaya umum & keuntungan (%)',
  'costs.contingency': 'Kontingensi (%)',
  'costs.discount': 'Diskon',
  'costs.discountType': 'Jenis diskon',
  'costs.ppnRate': 'Tarif PPN (%)',
  'costs.rounding': 'Pembulatan total (Rp)',
});

/** Field angka (nilai kosong = 0) dan boolean (kosong = false); selain itu teks (kosong = ''). */
const NUMERIC_FIELDS = new Set([
  'volume',
  'harga',
  'hargaDefault',
  'sharedWallPercent',
  'originalVolume',
  'clusterUnits',
  'clusterRowUnits',
  'buildingAreaPerUnit',
  'order',
  'costs.overhead',
  'costs.contingency',
  'costs.discount',
  'costs.ppnRate',
  'costs.rounding',
]);
const BOOLEAN_FIELDS = new Set(['custom', 'sharedWallReduced', 'ppn']);
/** Field teknis yang tidak ditampilkan di riwayat. */
const HIDDEN_FIELDS = new Set(['order']);

export const MONEY_FIELDS = new Set(['harga', 'hargaDefault']);

/** Nilai field dengan bawaan bila kosong (dokumen cloud menghilangkan 0/false/kosong). */
export function fieldValue(field, value) {
  if (NUMERIC_FIELDS.has(field)) {
    const number = typeof value === 'number' ? value : parseFloat(value);
    return Number.isFinite(number) ? number : 0;
  }
  if (BOOLEAN_FIELDS.has(field)) return value === true;
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

export function valueAtPath(tree, path) {
  let node = tree;
  for (const segment of String(path).split('/')) {
    if (!isPlainObject(node)) return undefined;
    node = node[segment];
    if (node === undefined) return undefined;
  }
  return node;
}

export const itemRef = (itemKey) => `item:${itemKey}`;
export const categoryRef = (catId) => `cat:${catId}`;

const text = (value, fallback) => (typeof value === 'string' && value.trim() ? value.trim() : fallback);

/**
 * @typedef {object} ChangeRecord
 * @property {string} ref        'item:<key>' | 'cat:<id>' | 'project' | 'doc' | 'queue'
 * @property {'item'|'category'|'project'|'doc'|'queue'} kind
 * @property {'add'|'remove'|'update'} op
 * @property {string} label      uraian item / nama kategori
 * @property {string} [catId]
 * @property {string} [catName]
 * @property {string} [itemKey]
 * @property {Record<string, { from: any, to: any }>} [changes]  (op 'update')
 * @property {object} [snapshot] record utuh (op 'add' / 'remove' item & kategori)
 */

/**
 * @param {object|undefined} before pohon dokumen sebelum perubahan
 * @param {Record<string, any>} patch `diffTree(before, after)`
 * @returns {ChangeRecord[]}
 */
export function summarizePatch(before, patch) {
  const records = new Map();
  const touch = (ref, init) => {
    let record = records.get(ref);
    if (!record) {
      record = init();
      records.set(ref, record);
    }
    return record;
  };
  const setField = (record, field, from, to) => {
    if (HIDDEN_FIELDS.has(field)) return;
    // Analisa AHSP tersimpan di `source` berawalan "AHSP:" → dicatat sebagai field 'ahsp' (JSON tanpa awalan).
    if (field === 'source' && (isAnalysisSource(from) || isAnalysisSource(to))) {
      field = 'ahsp';
      from = isAnalysisSource(from) ? from.slice(AHSP_SOURCE_PREFIX.length) : '';
      to = isAnalysisSource(to) ? to.slice(AHSP_SOURCE_PREFIX.length) : '';
    }
    const a = fieldValue(field, from);
    const b = fieldValue(field, to);
    if (a === b) return;
    record.changes = record.changes || {};
    if (record.changes[field]) record.changes[field].to = b;
    else record.changes[field] = { from: a, to: b };
  };
  const catNameOf = (catKey, fallbackTree) =>
    text(valueAtPath(before, `cats/${catKey}/name`), text(fallbackTree?.name, decodeKey(catKey)));

  const itemRecord = (catKey, itemKey, op, snapshot) => {
    const key = decodeKey(itemKey);
    const existing = valueAtPath(before, `cats/${catKey}/items/${itemKey}`);
    return touch(itemRef(key), () => ({
      ref: itemRef(key),
      kind: 'item',
      op,
      itemKey: key,
      catId: decodeKey(catKey),
      catName: catNameOf(catKey),
      label: text(existing?.uraian, text(snapshot?.uraian, 'Item tanpa nama')),
      ...(snapshot ? { snapshot } : {}),
    }));
  };

  for (const path of Object.keys(patch || {})) {
    const value = patch[path];
    const seg = path.split('/');
    const [root] = seg;

    if (root === 'cats') {
      const catKey = seg[1];
      if (!catKey) continue;
      const catBefore = valueAtPath(before, `cats/${catKey}`);
      if (seg.length === 2) {
        const removed = value === null || value === undefined;
        const snapshot = removed ? catBefore : value;
        if (!isPlainObject(snapshot)) continue;
        touch(categoryRef(decodeKey(catKey)), () => ({
          ref: categoryRef(decodeKey(catKey)),
          kind: 'category',
          op: removed ? 'remove' : catBefore ? 'update' : 'add',
          catId: decodeKey(catKey),
          label: text(snapshot.name, decodeKey(catKey)),
          snapshot,
          itemCount: isPlainObject(snapshot.items) ? Object.keys(snapshot.items).length : 0,
        }));
        continue;
      }
      if (seg[2] === 'items') {
        if (seg.length === 3) {
          // Seluruh daftar item kategori ditambah (kategori sebelumnya kosong) atau dikosongkan.
          const itemsBefore = isPlainObject(catBefore?.items) ? catBefore.items : {};
          const itemsAfter = isPlainObject(value) ? value : {};
          for (const key of Object.keys(itemsBefore)) {
            if (!(key in itemsAfter)) itemRecord(catKey, key, 'remove', itemsBefore[key]);
          }
          for (const key of Object.keys(itemsAfter)) {
            if (!(key in itemsBefore)) itemRecord(catKey, key, 'add', itemsAfter[key]);
          }
          continue;
        }
        const itemKey = seg[3];
        if (seg.length === 4) {
          const removed = value === null || value === undefined;
          const itemBefore = valueAtPath(before, `cats/${catKey}/items/${itemKey}`);
          itemRecord(catKey, itemKey, removed ? 'remove' : 'add', removed ? itemBefore : value);
          continue;
        }
        const field = seg[4];
        const record = itemRecord(catKey, itemKey, 'update');
        setField(record, field, valueAtPath(before, path), value);
        continue;
      }
      // Field kategori (nama, dsb).
      const catId = decodeKey(catKey);
      const record = touch(categoryRef(catId), () => ({
        ref: categoryRef(catId),
        kind: 'category',
        op: 'update',
        catId,
        label: catNameOf(catKey),
      }));
      setField(record, seg[2], valueAtPath(before, path), value);
      continue;
    }

    if (root === 'project') {
      const record = touch('project', () => ({ ref: 'project', kind: 'project', op: 'update', label: 'Data proyek' }));
      if (seg.length === 1) {
        const prev = isPlainObject(valueAtPath(before, 'project')) ? valueAtPath(before, 'project') : {};
        const next = isPlainObject(value) ? value : {};
        for (const field of new Set([...Object.keys(prev), ...Object.keys(next)])) setField(record, field, prev[field], next[field]);
      } else {
        setField(record, seg[1], valueAtPath(before, path), value);
      }
      continue;
    }

    if (root === 'ppn') {
      const record = touch('doc', () => ({ ref: 'doc', kind: 'doc', op: 'update', label: 'Pengaturan RAB' }));
      setField(record, 'ppn', valueAtPath(before, 'ppn'), value);
      continue;
    }

    if (root === 'costs') {
      const record = touch('doc', () => ({ ref: 'doc', kind: 'doc', op: 'update', label: 'Pengaturan RAB' }));
      const prev = normalizeCosts(valueAtPath(before, 'costs'));
      if (seg.length === 1) {
        const next = normalizeCosts(value);
        for (const field of Object.keys(DEFAULT_COSTS)) setField(record, `costs.${field}`, prev[field], next[field]);
      } else {
        setField(record, `costs.${seg[1]}`, prev[seg[1]], value ?? DEFAULT_COSTS[seg[1]]);
      }
      continue;
    }

    if (root === 'queue') {
      touch('queue', () => ({ ref: 'queue', kind: 'queue', op: 'update', label: 'Antrian material kalkulator' }));
    }
  }

  // Pembaruan yang ternyata tidak mengubah nilai apa pun (mis. hanya field teknis) dibuang.
  return [...records.values()].filter((record) => record.op !== 'update' || record.kind === 'queue' || record.changes);
}

const quote = (label) => `"${label.length > 40 ? `${label.slice(0, 39)}…` : label}"`;

/** Label singkat satu langkah perubahan, mis. `Volume "Galian Tanah"` atau `Volume 4 item`. */
export function describeRecords(records) {
  if (!records || records.length === 0) return 'Perubahan';
  if (records.length === 1) {
    const [record] = records;
    const fields = Object.keys(record.changes || {});
    switch (record.kind) {
      case 'item':
        if (record.op === 'add') return `Tambah item ${quote(record.label)}`;
        if (record.op === 'remove') return `Hapus item ${quote(record.label)}`;
        if (fields.includes('ahsp')) return `Analisa ${quote(record.label)}`;
        return fields.length === 1 ? `${FIELD_LABELS[fields[0]] || fields[0]} ${quote(record.label)}` : `Ubah item ${quote(record.label)}`;
      case 'category':
        if (record.op === 'add') return `Tambah kategori ${quote(record.label)}`;
        if (record.op === 'remove') return `Hapus kategori ${quote(record.label)}`;
        return fields.length === 1 && fields[0] === 'name' ? `Nama kategori ${quote(record.label)}` : `Ubah kategori ${quote(record.label)}`;
      case 'project':
        return fields.length === 1 ? `${FIELD_LABELS[fields[0]] || fields[0]} proyek` : 'Data proyek';
      case 'doc':
        if (fields.includes('ppn')) return 'PPN';
        return fields.some((field) => field.startsWith('costs.')) ? 'Komponen biaya' : 'Pengaturan RAB';
      default:
        return 'Antrian material';
    }
  }
  const items = records.filter((record) => record.kind === 'item');
  if (items.length === records.length) {
    const fields = new Set(items.flatMap((record) => (record.op === 'update' ? Object.keys(record.changes || {}) : [record.op])));
    if (fields.size === 1) {
      const [only] = fields;
      if (only === 'add') return `Tambah ${items.length} item`;
      if (only === 'remove') return `Hapus ${items.length} item`;
      return `${FIELD_LABELS[only] || only} ${items.length} item`;
    }
    return `Ubah ${items.length} item`;
  }
  if (records.some((record) => record.kind === 'queue') && records.some((record) => record.kind === 'item')) {
    return `Terapkan antrian ke ${items.length} item`;
  }
  return `${records.length} perubahan`;
}

/* ------------------------------------------------------------------ Membalik perubahan */

/**
 * Patch dokumen yang MEMBALIK satu catatan riwayat (dipakai tombol "Kembalikan").
 * Hanya menyentuh record yang bersangkutan; mengembalikan null bila tidak ada yang bisa dibalik.
 *
 * @param {ChangeRecord} record
 * @param {object} current pohon dokumen saat ini
 * @returns {null | { patch: Record<string, any>, reason?: string }}
 */
export function revertPatch(record, current) {
  const catPath = record.catId !== undefined ? `cats/${encodeKey(record.catId)}` : null;
  switch (record.kind) {
    case 'item': {
      const itemPath = `${catPath}/items/${encodeKey(record.itemKey)}`;
      const exists = isPlainObject(valueAtPath(current, itemPath));
      if (record.op === 'update') {
        if (!exists) return { patch: null, reason: 'Item sudah tidak ada di RAB.' };
        const patch = {};
        for (const field of Object.keys(record.changes || {})) {
          if (field === 'ahsp') {
            const from = record.changes.ahsp.from;
            patch[`${itemPath}/source`] = from ? AHSP_SOURCE_PREFIX + from : null;
          } else {
            patch[`${itemPath}/${field}`] = record.changes[field].from;
          }
        }
        return { patch };
      }
      if (record.op === 'add') {
        if (!exists) return { patch: null, reason: 'Item sudah tidak ada di RAB.' };
        return { patch: { [itemPath]: null } };
      }
      if (exists) return { patch: null, reason: 'Item ini sudah ada lagi di RAB.' };
      if (!isPlainObject(valueAtPath(current, catPath))) return { patch: null, reason: `Kategori "${record.catName || record.catId}" sudah tidak ada.` };
      if (!isPlainObject(record.snapshot)) return { patch: null, reason: 'Isi item tidak tersimpan di riwayat.' };
      return { patch: { [itemPath]: record.snapshot } };
    }
    case 'category': {
      const exists = isPlainObject(valueAtPath(current, catPath));
      if (record.op === 'update') {
        if (!exists) return { patch: null, reason: 'Kategori sudah tidak ada.' };
        const patch = {};
        for (const field of Object.keys(record.changes || {})) patch[`${catPath}/${field}`] = record.changes[field].from;
        return { patch };
      }
      if (record.op === 'add') {
        if (!exists) return { patch: null, reason: 'Kategori sudah tidak ada.' };
        return { patch: { [catPath]: null } };
      }
      if (exists) return { patch: null, reason: 'Kategori ini sudah ada lagi.' };
      if (!isPlainObject(record.snapshot)) return { patch: null, reason: 'Isi kategori tidak tersimpan di riwayat.' };
      return { patch: { [catPath]: record.snapshot } };
    }
    case 'project': {
      const patch = {};
      for (const field of Object.keys(record.changes || {})) patch[`project/${field}`] = record.changes[field].from;
      return { patch };
    }
    case 'doc': {
      const patch = {};
      if (record.changes?.ppn) patch.ppn = record.changes.ppn.from;
      const costFields = Object.keys(record.changes || {}).filter((field) => field.startsWith('costs.'));
      if (costFields.length) {
        // Ditulis utuh: objek `costs` bisa saja sudah tidak ada (kembali ke bawaan).
        const costs = normalizeCosts(valueAtPath(current, 'costs'));
        for (const field of costFields) costs[field.slice(6)] = record.changes[field].from;
        patch.costs = encodeCosts(costs) ?? null;
      }
      return Object.keys(patch).length ? { patch } : null;
    }
    default:
      return null;
  }
}
