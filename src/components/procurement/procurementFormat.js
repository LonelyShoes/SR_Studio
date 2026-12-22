/** Format tampilan pengadaan (murni). */
import { fromBase, priceFromBase } from '../../utils/procurement';

export const formatNumber = (value, digits = 2) =>
  Number.isFinite(value) ? value.toLocaleString('id-ID', { maximumFractionDigits: digits }) : '—';

export const formatRupiah = (value) => (Number.isFinite(value) ? `Rp ${Math.round(value).toLocaleString('id-ID')}` : '—');

/** "100 sak" (satuan beli) atau "4.000 kg" (satuan BOM). */
export const qtyText = (qty, row) => (row.buy ? `${formatNumber(fromBase(qty, row.buy))} ${row.buy.unit}` : `${formatNumber(qty)} ${row.unit}`);
/** Keterangan satuan BOM bila memakai satuan beli, mis. "4.000 kg". */
export const baseQtyText = (qty, row) => (row.buy ? `${formatNumber(qty)} ${row.unit}` : '');
/** Harga per satuan tampilan (satuan beli bila ada). */
export const priceText = (price, row) => `${formatRupiah(priceFromBase(price, row.buy))}/${row.buy ? row.buy.unit : row.unit}`;
export const deltaText = (delta) => (delta === null || delta === undefined ? '—' : `${delta > 0 ? '+' : ''}${(delta * 100).toFixed(1).replace('.', ',')}%`);
export const deltaTone = (delta) => (delta === null || delta === undefined ? 'text-paper-500' : delta > 0.0005 ? 'text-rose-700' : delta < -0.0005 ? 'text-emerald-700' : 'text-paper-600');

/** "22 Des 2026" dari tanggal ISO. */
export const shortDate = (iso) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
