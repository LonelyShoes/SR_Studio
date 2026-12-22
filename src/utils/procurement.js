/**
 * Pengadaan material dari BOM (murni, tanpa React/Firebase).
 *
 * Kebutuhan & harga anggaran berasal dari BOM (utils/materialTakeoff). Catatan pengadaan per material:
 *   info     { name, unit, buy?: { unit, factor } }   identitas + satuan beli (1 satuan beli = factor satuan BOM)
 *   quotes   { [id]: { supplier, price, date, note, by, at } }   penawaran pemasok (harga per satuan BOM)
 *   chosen   id penawaran terpilih
 *   orders   { [id]: { supplier, qty, price, date, eta, ref, note, by, at } }   pesanan (qty & harga per satuan BOM)
 *   receipts { [id]: { qty, date, ref, note, by, at } }   penerimaan di lokasi
 * Semua kuantitas & harga disimpan dalam satuan BOM; satuan beli hanya untuk input/tampilan.
 */

export const PROCUREMENT_STATUS = Object.freeze({
  belum: { label: 'Belum dipesan', className: 'bg-slate-100 text-slate-700 border-slate-300' },
  dipesan: { label: 'Dipesan', className: 'bg-sky-50 text-sky-800 border-sky-300' },
  sebagian: { label: 'Diterima sebagian', className: 'bg-amber-50 text-amber-800 border-amber-300' },
  lengkap: { label: 'Lengkap', className: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
});

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max = 200) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const num = (value) => {
  const parsed = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};
const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const round = (value, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Kunci material stabil & aman untuk RTDB dari nama + satuan BOM. */
export function materialKey(name, unit) {
  const base = `${String(name || '').trim().toLowerCase().replace(/\s+/g, ' ')}|${String(unit || '').trim().toLowerCase()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < base.length; i++) {
    hash ^= base.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const slug = base
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${slug || 'material'}-${(hash >>> 0).toString(36)}`;
}

/** Satuan beli bawaan: semen dalam kg dibeli per sak 40 kg. */
export function suggestBuyUnit(name, unit) {
  const lower = String(name || '').toLowerCase();
  if (String(unit || '').toLowerCase() === 'kg' && lower.includes('semen')) return { unit: 'sak', factor: 40 };
  return null;
}

export function normalizeBuy(raw) {
  if (!isObject(raw)) return null;
  const unit = text(raw.unit, 20);
  const factor = num(raw.factor);
  return unit && factor > 0 ? { unit, factor: round(factor, 6) } : null;
}

const by = (raw) => (isObject(raw) ? { uid: text(raw.uid, 128), name: text(raw.name, 80) } : { uid: '', name: '' });

function entries(raw, map) {
  if (!isObject(raw)) return [];
  return Object.keys(raw)
    .map((id) => map(id, isObject(raw[id]) ? raw[id] : {}))
    .filter(Boolean);
}

/** Catatan pengadaan satu material (bentuk RTDB → bentuk aplikasi). */
export function normalizeRecord(raw) {
  const source = isObject(raw) ? raw : {};
  const info = isObject(source.info) ? source.info : {};
  const quotes = entries(source.quotes, (id, q) =>
    text(q.supplier, 80) ? { id, supplier: text(q.supplier, 80), price: Math.max(0, num(q.price)), date: isDate(q.date) ? q.date : '', note: text(q.note), by: by(q.by), at: num(q.at) } : null
  ).sort((a, b) => a.price - b.price || a.at - b.at);
  const orders = entries(source.orders, (id, o) =>
    num(o.qty) > 0
      ? { id, supplier: text(o.supplier, 80), qty: num(o.qty), price: Math.max(0, num(o.price)), date: isDate(o.date) ? o.date : '', eta: isDate(o.eta) ? o.eta : '', ref: text(o.ref, 60), note: text(o.note), by: by(o.by), at: num(o.at) }
      : null
  ).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  const receipts = entries(source.receipts, (id, r) =>
    num(r.qty) > 0 ? { id, qty: num(r.qty), date: isDate(r.date) ? r.date : '', ref: text(r.ref, 60), note: text(r.note), by: by(r.by), at: num(r.at) } : null
  ).sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  const chosen = typeof source.chosen === 'string' && quotes.some((q) => q.id === source.chosen) ? source.chosen : null;
  return {
    info: { name: text(info.name, 160), unit: text(info.unit, 20), buy: normalizeBuy(info.buy) },
    quotes,
    chosen,
    orders,
    receipts,
  };
}

const EMPTY_RECORD = Object.freeze(normalizeRecord({}));

/** Status pengadaan dari kebutuhan, jumlah dipesan & diterima (satuan BOM). */
export function procurementStatus(need, ordered, received) {
  const target = need > 0 ? need : ordered;
  if (received > 0 && target > 0 && received >= target - 1e-9) return 'lengkap';
  if (received > 0) return 'sebagian';
  if (ordered > 0) return 'dipesan';
  return 'belum';
}

/**
 * Baris pengadaan: material BOM + material yang hanya ada di catatan (sudah tidak di BOM).
 * @param {Array<{ name, unit, quantity, estimatedCost, group, note }>} materials
 * @param {Record<string, object>} records  { [kunci]: catatan mentah }
 */
export function buildProcurementRows(materials, records = {}) {
  const rows = [];
  const seen = new Set();
  const make = (key, base, raw, orphan) => {
    const record = raw ? normalizeRecord(raw) : EMPTY_RECORD;
    const need = orphan ? 0 : Math.max(0, num(base.quantity));
    const budgetPrice = orphan ? 0 : need > 0 ? num(base.estimatedCost) / need : 0;
    const ordered = record.orders.reduce((sum, o) => sum + o.qty, 0);
    const orderedValue = record.orders.reduce((sum, o) => sum + o.qty * o.price, 0);
    const received = record.receipts.reduce((sum, r) => sum + r.qty, 0);
    const best = record.quotes[0] || null;
    const chosen = record.quotes.find((q) => q.id === record.chosen) || null;
    const reference = chosen || best;
    return {
      key,
      name: base.name || record.info.name || 'Material',
      unit: base.unit || record.info.unit || '',
      group: base.group || '',
      note: base.note || '',
      orphan,
      need,
      budgetPrice,
      budget: orphan ? 0 : num(base.estimatedCost),
      buy: record.info.buy || suggestBuyUnit(base.name || record.info.name, base.unit || record.info.unit),
      buyStored: Boolean(record.info.buy),
      quotes: record.quotes,
      best,
      chosen,
      priceDelta: reference && budgetPrice > 0 ? (reference.price - budgetPrice) / budgetPrice : null,
      orders: record.orders,
      receipts: record.receipts,
      ordered,
      orderedValue,
      received,
      receivedValue: ordered > 0 ? (orderedValue / ordered) * received : received * budgetPrice,
      remaining: Math.max(0, need - ordered),
      status: procurementStatus(need, ordered, received),
      suppliers: [...new Set(record.quotes.map((q) => q.supplier))],
    };
  };
  for (const material of materials || []) {
    const key = materialKey(material.name, material.unit);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(make(key, material, records[key], false));
  }
  for (const key of Object.keys(records || {})) {
    if (seen.has(key)) continue;
    const record = normalizeRecord(records[key]);
    if (!record.quotes.length && !record.orders.length && !record.receipts.length) continue;
    rows.push(make(key, { name: record.info.name, unit: record.info.unit }, records[key], true));
  }
  return rows;
}

/** Ringkasan nilai pengadaan. `savings` > 0 berarti pesanan lebih murah dari harga RAB untuk kuantitas itu. */
export function procurementSummary(rows) {
  const out = { count: 0, budget: 0, orderedValue: 0, orderedBudget: 0, savings: 0, receivedValue: 0, status: { belum: 0, dipesan: 0, sebagian: 0, lengkap: 0 } };
  for (const row of rows) {
    if (!row.orphan) out.count += 1;
    out.budget += row.budget;
    out.orderedValue += row.orderedValue;
    out.orderedBudget += row.ordered * row.budgetPrice;
    out.receivedValue += row.receivedValue;
    out.status[row.status] += row.orphan && row.status === 'belum' ? 0 : 1;
  }
  out.savings = out.orderedBudget - out.orderedValue;
  return out;
}

/**
 * Rekap per pemasok: jumlah material ditawar, berapa kali termurah, nilai penawaran untuk kebutuhan penuh,
 * dan nilai pesanan.
 */
export function supplierRecap(rows) {
  const map = new Map();
  const get = (name) => {
    const key = name.trim().toLowerCase();
    if (!map.has(key)) map.set(key, { supplier: name.trim(), quoted: 0, cheapest: 0, quoteValue: 0, orderedValue: 0, orders: 0 });
    return map.get(key);
  };
  for (const row of rows) {
    const cheapest = row.quotes.length ? row.quotes[0].price : null;
    const counted = new Set();
    for (const quote of row.quotes) {
      const entry = get(quote.supplier);
      if (counted.has(entry)) continue;
      counted.add(entry);
      entry.quoted += 1;
      entry.quoteValue += quote.price * row.need;
      if (cheapest !== null && quote.price <= cheapest) entry.cheapest += 1;
    }
    for (const order of row.orders) {
      if (!order.supplier) continue;
      const entry = get(order.supplier);
      entry.orders += 1;
      entry.orderedValue += order.qty * order.price;
    }
  }
  return [...map.values()].sort((a, b) => b.cheapest - a.cheapest || b.quoted - a.quoted || a.supplier.localeCompare(b.supplier));
}

/** Konversi satuan beli ↔ satuan BOM. */
export const toBase = (qty, buy) => (buy ? qty * buy.factor : qty);
export const fromBase = (qty, buy) => (buy ? qty / buy.factor : qty);
export const priceToBase = (price, buy) => (buy ? price / buy.factor : price);
export const priceFromBase = (price, buy) => (buy ? price * buy.factor : price);

/** Baris lembar Excel status pengadaan. */
export function procurementSheetRows(rows) {
  const header = ['Material', 'Satuan', 'Kebutuhan', 'Harga RAB', 'Anggaran', 'Pemasok terpilih / termurah', 'Harga penawaran', 'Selisih vs RAB (%)', 'Dipesan', 'Nilai pesanan', 'Diterima', 'Sisa dipesan', 'Status'];
  const body = rows.map((row) => {
    const reference = row.chosen || row.best;
    return [
      row.name + (row.orphan ? ' (tidak lagi di BOM)' : ''),
      row.unit,
      round(row.need, 2),
      Math.round(row.budgetPrice),
      Math.round(row.budget),
      reference ? `${reference.supplier}${row.chosen ? '' : ' (termurah)'}` : '',
      reference ? Math.round(reference.price) : '',
      row.priceDelta === null ? '' : round(row.priceDelta * 100, 1),
      round(row.ordered, 2),
      Math.round(row.orderedValue),
      round(row.received, 2),
      round(row.remaining, 2),
      PROCUREMENT_STATUS[row.status].label,
    ];
  });
  return [header, ...body];
}
