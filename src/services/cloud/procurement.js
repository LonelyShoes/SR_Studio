/**
 * Catatan pengadaan material per proyek (lihat utils/procurement.js untuk bentuk data & perhitungan).
 *
 *   procurement/<proyek>/<material>/{info, quotes/<id>, chosen, orders/<id>, receipts/<id>}
 *
 * Setiap penawaran/pesanan/penerimaan adalah anak tersendiri, jadi beberapa orang bisa mencatat
 * bersamaan tanpa saling menimpa. Editor/Master mengelola semuanya; Tim Lapangan mencatat penerimaan.
 */

import { createId, decodeKey, paths } from './keys.js';
import { isPlainObject, sanitizeTree } from './tree.js';

const clean = (value, max = 200) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const amount = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 1e6) / 1e6 : 0;
};
const isoDate = (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);

export class ProcurementClient {
  /** @param {{ workspace: import('./workspace.js').WorkspaceClient }} options */
  constructor({ workspace }) {
    this.workspace = workspace;
    this.driver = workspace.driver;
  }

  #base(docId, mat) {
    return this.workspace.abs(paths.procurementOf(docId, mat));
  }

  #who() {
    const who = this.workspace.who();
    return { uid: who.uid, name: who.name || 'Anggota' };
  }

  /** Identitas material ditulis per-field agar satuan beli yang sudah diatur tidak tertimpa. */
  #info(docId, mat, info) {
    const base = this.#base(docId, mat);
    return { [`${base}/info/name`]: clean(info?.name, 160) || 'Material', [`${base}/info/unit`]: clean(info?.unit, 20) || '-' };
  }

  /** { [kunciMaterial]: catatan mentah } seluruh proyek. */
  watch(docId, callback, onError) {
    return this.driver.listen(
      this.workspace.abs(paths.procurementAll(docId)),
      (value) => {
        const out = {};
        if (isPlainObject(value)) for (const key of Object.keys(value)) out[decodeKey(key)] = value[key];
        callback(out);
      },
      onError
    );
  }

  async addQuote(docId, mat, info, quote) {
    const id = createId('pn');
    const entry = sanitizeTree({
      supplier: clean(quote.supplier, 80),
      price: Math.max(0, amount(quote.price)),
      date: isoDate(quote.date),
      note: clean(quote.note) || undefined,
      by: this.#who(),
      at: this.driver.timestamp,
    });
    if (!entry?.supplier) throw new Error('Isi nama pemasok.');
    await this.driver.write({ ...this.#info(docId, mat, info), [`${this.#base(docId, mat)}/quotes/${id}`]: entry });
    return id;
  }

  removeQuote(docId, mat, quoteId, { wasChosen = false } = {}) {
    const base = this.#base(docId, mat);
    return this.driver.write({ [`${base}/quotes/${quoteId}`]: null, ...(wasChosen ? { [`${base}/chosen`]: null } : {}) });
  }

  choose(docId, mat, info, quoteId) {
    return this.driver.write({ ...this.#info(docId, mat, info), [`${this.#base(docId, mat)}/chosen`]: quoteId || null });
  }

  setBuyUnit(docId, mat, info, buy) {
    const value = buy && clean(buy.unit, 20) && amount(buy.factor) > 0 ? { unit: clean(buy.unit, 20), factor: amount(buy.factor) } : null;
    return this.driver.write({ ...this.#info(docId, mat, info), [`${this.#base(docId, mat)}/info/buy`]: value });
  }

  async addOrder(docId, mat, info, order) {
    const id = createId('po');
    const entry = sanitizeTree({
      supplier: clean(order.supplier, 80) || undefined,
      qty: amount(order.qty),
      price: Math.max(0, amount(order.price)),
      date: isoDate(order.date),
      eta: isoDate(order.eta),
      ref: clean(order.ref, 60) || undefined,
      note: clean(order.note) || undefined,
      by: this.#who(),
      at: this.driver.timestamp,
    });
    if (!(entry.qty > 0)) throw new Error('Jumlah pesanan harus lebih dari 0.');
    if (!entry.date) throw new Error('Isi tanggal pesanan.');
    await this.driver.write({ ...this.#info(docId, mat, info), [`${this.#base(docId, mat)}/orders/${id}`]: entry });
    return id;
  }

  removeOrder(docId, mat, orderId) {
    return this.driver.write({ [`${this.#base(docId, mat)}/orders/${orderId}`]: null });
  }

  async addReceipt(docId, mat, info, receipt) {
    const id = createId('tr');
    const entry = sanitizeTree({
      qty: amount(receipt.qty),
      date: isoDate(receipt.date),
      ref: clean(receipt.ref, 60) || undefined,
      note: clean(receipt.note) || undefined,
      by: this.#who(),
      at: this.driver.timestamp,
    });
    if (!(entry.qty > 0)) throw new Error('Jumlah diterima harus lebih dari 0.');
    if (!entry.date) throw new Error('Isi tanggal penerimaan.');
    await this.driver.write({ ...this.#info(docId, mat, info), [`${this.#base(docId, mat)}/receipts/${id}`]: entry });
    return id;
  }

  removeReceipt(docId, mat, receiptId) {
    return this.driver.write({ [`${this.#base(docId, mat)}/receipts/${receiptId}`]: null });
  }
}
