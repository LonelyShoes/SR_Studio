/**
 * Harga isian kalkulator dari daftar harga proyek (murni).
 * resource: [kode HSD, satuan yang diharapkan, faktor ke satuan isian] — mis. pasir per rit = ['M.47', 'm3', 6].
 */
const unitKey = (unit) => String(unit || '').trim().toLowerCase().replace('²', '2').replace('³', '3').replace(/['’]/g, '').replace(/^batang$/, 'btg').replace(/^zak$/, 'sak').replace(/^lembar$/, 'lbr');

/** Harga sebagai teks isian; '' bila kode tidak ada, harga kosong, atau satuannya berbeda dari yang diharapkan. */
export function listPrice(catalog, resource) {
  if (!resource) return '';
  const [code, unit, factor = 1] = resource;
  const entry = catalog?.byCode.get(code);
  if (!entry || !(entry.harga > 0) || unitKey(entry.satuan) !== unitKey(unit)) return '';
  return String(Math.round(entry.harga * factor));
}

/** Kunci isian harga (sr_calc_<kalkulator>_harga_* atau _h_*). */
export const isPriceKey = (key) => /^sr_calc_[a-z]+_(?:(?:bk|fp|bp)_)?(?:harga|h)_/.test(key);
