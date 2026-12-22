/**
 * Komponen biaya di atas biaya langsung RAB (fungsi murni).
 *
 *   A. Biaya langsung              Σ harga satuan × volume
 *   B. Biaya umum & keuntungan     A × overhead %
 *   C. Kontingensi                 (A + B) × kontingensi %
 *   D. Diskon                      (A + B + C) × diskon %   atau nominal Rp
 *   E. Dasar pengenaan pajak (DPP) A + B + C − D
 *   F. PPN                         E × tarif PPN %   (bila PPN disertakan)
 *   G. Pembulatan                  ke kelipatan terdekat (opsional)
 *   H. Total                       E + F + G
 *
 * Tanpa pengaturan (`costs` kosong) hasilnya identik dengan perhitungan lama: subtotal + PPN 11%.
 */

export const DEFAULT_PPN_RATE = 11;
export const ROUNDING_OPTIONS = Object.freeze([0, 1000, 10000, 100000, 1000000]);

export const DEFAULT_COSTS = Object.freeze({
  overhead: 0,
  contingency: 0,
  discount: 0,
  discountType: 'percent',
  ppnRate: DEFAULT_PPN_RATE,
  rounding: 0,
});

const finite = (value, fallback = 0) => {
  const parsed = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;

/** Pengaturan yang valid (selalu objek lengkap). */
export function normalizeCosts(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const discountType = source.discountType === 'amount' ? 'amount' : 'percent';
  return {
    overhead: round2(clamp(finite(source.overhead), 0, 100)),
    contingency: round2(clamp(finite(source.contingency), 0, 100)),
    discount: round2(Math.max(0, discountType === 'percent' ? Math.min(100, finite(source.discount)) : finite(source.discount))),
    discountType,
    ppnRate: round2(clamp(finite(source.ppnRate, DEFAULT_PPN_RATE), 0, 100)),
    rounding: ROUNDING_OPTIONS.includes(finite(source.rounding)) ? finite(source.rounding) : 0,
  };
}

export function isDefaultCosts(costs) {
  const clean = normalizeCosts(costs);
  return Object.keys(DEFAULT_COSTS).every((key) => clean[key] === DEFAULT_COSTS[key]);
}

/** Bentuk dokumen cloud: hanya field yang berbeda dari bawaan; undefined bila semuanya bawaan. */
export function encodeCosts(costs) {
  const clean = normalizeCosts(costs);
  const out = {};
  for (const key of Object.keys(DEFAULT_COSTS)) if (clean[key] !== DEFAULT_COSTS[key]) out[key] = clean[key];
  if (out.discount === undefined) delete out.discountType;
  return Object.keys(out).length ? out : undefined;
}

/**
 * @param {number} subtotal biaya langsung
 * @param {boolean} ppn PPN disertakan
 * @param {object} [costs]
 */
export function computeCostTotals(subtotal, ppn, costs) {
  const c = normalizeCosts(costs);
  const direct = finite(subtotal);
  const overheadAmount = (direct * c.overhead) / 100;
  const contingencyAmount = ((direct + overheadAmount) * c.contingency) / 100;
  const beforeDiscount = direct + overheadAmount + contingencyAmount;
  const discountAmount = Math.min(beforeDiscount, c.discountType === 'percent' ? (beforeDiscount * c.discount) / 100 : c.discount);
  const taxBase = beforeDiscount - discountAmount;
  const ppnRate = ppn ? c.ppnRate : 0;
  const ppnAmount = (taxBase * ppnRate) / 100;
  const totalBeforeRounding = taxBase + ppnAmount;
  const rounded = c.rounding > 0 ? Math.round(totalBeforeRounding / c.rounding) * c.rounding : totalBeforeRounding;
  return {
    subtotal: direct,
    overheadAmount,
    contingencyAmount,
    discountAmount,
    taxBase,
    ppnRate: c.ppnRate,
    ppnAmount,
    totalBeforeRounding,
    roundingAmount: rounded - totalBeforeRounding,
    grandTotal: rounded,
    costs: c,
    hasAdjustments: overheadAmount !== 0 || contingencyAmount !== 0 || discountAmount !== 0 || c.rounding > 0,
  };
}

const pct = (value) => `${String(value).replace('.', ',')}%`;

/** Baris rincian untuk tampilan & dokumen (hanya komponen yang berlaku). */
export function costLines(totals, { includeZeroPpn = false } = {}) {
  const c = totals.costs;
  const lines = [{ key: 'subtotal', label: 'Jumlah biaya langsung', amount: totals.subtotal }];
  if (totals.overheadAmount) lines.push({ key: 'overhead', label: `Biaya umum & keuntungan ${pct(c.overhead)}`, amount: totals.overheadAmount });
  if (totals.contingencyAmount) lines.push({ key: 'contingency', label: `Kontingensi ${pct(c.contingency)}`, amount: totals.contingencyAmount });
  if (totals.discountAmount)
    lines.push({ key: 'discount', label: c.discountType === 'percent' ? `Diskon ${pct(c.discount)}` : 'Diskon', amount: -totals.discountAmount });
  if (lines.length > 1) lines.push({ key: 'taxBase', label: 'Dasar pengenaan pajak (DPP)', amount: totals.taxBase, subtotal: true });
  if (totals.ppnAmount || includeZeroPpn) lines.push({ key: 'ppn', label: `PPN ${pct(totals.ppnRate)}`, amount: totals.ppnAmount });
  if (totals.roundingAmount) lines.push({ key: 'rounding', label: 'Pembulatan', amount: totals.roundingAmount });
  return lines;
}

export const ppnLabel = (costs) => `PPN ${pct(normalizeCosts(costs).ppnRate)}`;
