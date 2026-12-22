/**
 * Daftar harga satuan dasar di cloud (dikelola Master, dibaca semua anggota).
 *
 *   priceLists/<id>     indeks ringan: { name, region, year, source, itemCount, createdAt, updatedAt, updatedBy }
 *   priceListData/<id>  isi: { cats: { <cat>: { order, name } }, items: { <key>: { order, cat, code, uraian, satuan, harga, flag } } }
 *
 * Daftar bawaan (Kota Semarang TA 2026) tidak disimpan di cloud — selalu tersedia dari kode.
 * Penyimpanan memakai patch per field (diff), sehingga dua Master yang menyunting harga berbeda
 * pada daftar yang sama tidak saling menimpa.
 */

import { createId, decodeKey, encodeKey } from './keys.js';
import { diffTree, isEmptyPatch, isPlainObject, prefixPatch, sanitizeTree } from './tree.js';
import { BUILTIN_PRICE_LIST_ID, builtinPriceList, normalizePriceList } from '../../utils/priceList.js';

export const priceListPaths = Object.freeze({
  index: 'priceLists',
  meta: (id) => `priceLists/${encodeKey(id)}`,
  data: (id) => `priceListData/${encodeKey(id)}`,
});

const clip = (value, max) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return text.length > max ? text.slice(0, max) : text;
};

/** Daftar harga → isi cloud (map berkunci, field kosong dihilangkan). */
export function encodePriceListData(list) {
  const clean = normalizePriceList(list);
  const cats = {};
  for (const cat of clean.cats) cats[encodeKey(cat.id)] = { order: cat.order, name: cat.name };
  const items = {};
  for (const item of clean.items) {
    items[encodeKey(item.key)] = sanitizeTree({
      order: item.order,
      cat: item.cat,
      code: item.code || undefined,
      uraian: item.uraian,
      satuan: item.satuan || undefined,
      harga: item.harga,
      flag: item.flag || undefined,
    });
  }
  return sanitizeTree({ cats, items }) || {};
}

export function decodePriceList(id, meta, data) {
  const cats = isPlainObject(data?.cats)
    ? Object.keys(data.cats).map((key) => ({ id: decodeKey(key), name: data.cats[key]?.name, order: data.cats[key]?.order }))
    : [];
  const items = isPlainObject(data?.items)
    ? Object.keys(data.items)
        .map((key) => ({ key: decodeKey(key), ...data.items[key] }))
        .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
    : [];
  return normalizePriceList({
    id,
    name: meta?.name,
    region: meta?.region,
    year: meta?.year,
    source: meta?.source,
    cats,
    items,
  });
}

function decodeIndex(value) {
  const list = [];
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      const meta = value[key];
      if (!isPlainObject(meta) || !meta.name) continue;
      list.push({
        id: decodeKey(key),
        name: String(meta.name),
        region: String(meta.region || ''),
        year: Number(meta.year) || null,
        source: String(meta.source || ''),
        itemCount: Number(meta.itemCount) || 0,
        updatedAt: Number(meta.updatedAt) || 0,
        updatedBy: String(meta.updatedBy?.name || ''),
      });
    }
  }
  list.sort((a, b) => (b.year || 0) - (a.year || 0) || a.name.localeCompare(b.name, 'id'));
  return list;
}

export class PriceListClient {
  /** @param {{ workspace: import('./workspace.js').WorkspaceClient }} options */
  constructor({ workspace }) {
    this.workspace = workspace;
    this.driver = workspace.driver;
    this.cache = new Map(); // id → { updatedAt, list }
  }

  abs(relative) {
    return this.workspace.abs(relative);
  }

  /** Indeks daftar harga cloud (tanpa isi). Daftar bawaan tidak termasuk. */
  watchIndex(callback, onError) {
    return this.driver.listen(this.abs(priceListPaths.index), (value) => callback(decodeIndex(value)), onError);
  }

  /**
   * Isi lengkap sebuah daftar harga. `updatedAt` (dari indeks) dipakai untuk cache: daftar yang
   * belum berubah sejak dimuat tidak diunduh ulang.
   */
  async load(id, { updatedAt } = {}) {
    if (!id || id === BUILTIN_PRICE_LIST_ID) return builtinPriceList();
    const cached = this.cache.get(id);
    if (cached && updatedAt !== undefined && cached.updatedAt === updatedAt) return cached.list;
    const [meta, data] = await Promise.all([this.workspace.read(priceListPaths.meta(id)), this.workspace.read(priceListPaths.data(id))]);
    if (!isPlainObject(meta)) throw new Error('Daftar harga tidak ditemukan (mungkin sudah dihapus).');
    const list = decodePriceList(id, meta, data);
    this.cache.set(id, { updatedAt: Number(meta.updatedAt) || 0, list });
    return list;
  }

  #meta(list) {
    const who = this.workspace.who();
    return sanitizeTree({
      name: clip(list.name, 120) || 'Daftar harga',
      region: clip(list.region, 120) || undefined,
      year: list.year || undefined,
      source: clip(list.source, 500) || undefined,
      itemCount: list.items.length,
      updatedAt: this.driver.timestamp,
      updatedBy: { uid: who.uid, name: who.name },
    });
  }

  /** Membuat daftar baru (mis. duplikat bawaan atau hasil impor). @returns {Promise<string>} id */
  async create(list) {
    const clean = normalizePriceList(list);
    const id = createId('pl');
    await this.driver.write({
      [this.abs(priceListPaths.meta(id))]: { ...this.#meta(clean), createdAt: this.driver.timestamp },
      [this.abs(priceListPaths.data(id))]: encodePriceListData(clean),
    });
    return id;
  }

  /**
   * Menyimpan perubahan daftar sebagai patch per field terhadap `base` (isi saat dimuat).
   * @returns {Promise<number>} jumlah path yang ditulis
   */
  async save(id, list, base) {
    if (!id || id === BUILTIN_PRICE_LIST_ID) throw new Error('Daftar harga bawaan tidak dapat diubah — duplikat dulu.');
    const clean = normalizePriceList(list);
    const patch = prefixPatch(diffTree(encodePriceListData(base), encodePriceListData(clean)), this.abs(priceListPaths.data(id)));
    const meta = this.#meta(clean);
    for (const key of Object.keys(meta)) patch[`${this.abs(priceListPaths.meta(id))}/${key}`] = meta[key];
    // Field meta yang dikosongkan ikut dihapus.
    for (const key of ['region', 'year', 'source']) if (!(key in meta)) patch[`${this.abs(priceListPaths.meta(id))}/${key}`] = null;
    if (isEmptyPatch(patch)) return 0;
    await this.driver.write(patch);
    this.cache.delete(id);
    return Object.keys(patch).length;
  }

  async remove(id) {
    if (!id || id === BUILTIN_PRICE_LIST_ID) throw new Error('Daftar harga bawaan tidak dapat dihapus.');
    await this.driver.write({ [this.abs(priceListPaths.meta(id))]: null, [this.abs(priceListPaths.data(id))]: null });
    this.cache.delete(id);
  }
}
