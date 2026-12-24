/** Perbandingan dua versi RAB per item (murni). Hanya item bervolume pada salah satu versi yang dibandingkan. */

import { calcTotals } from './normalize.js';

const num = (value) => Number(value) || 0;
const list = (value) => (Array.isArray(value) ? value : []);
const nameOf = (item) => String(typeof item.uraian === 'string' ? item.uraian : item.uraian?.uraian || '').trim();
const label = (item) => nameOf(item).toLowerCase().replace(/\s+/g, ' ');
const differs = (a, b) => Math.abs(a - b) > Math.max(1e-6, Math.abs(b) * 1e-9);

function filled(state) {
  return list(state?.categories).flatMap((cat) =>
    list(cat?.items).filter((item) => item && num(item.volume) > 0).map((item) => ({
      cat: String(cat.id),
      catName: cat.name || 'Kategori',
      key: String(item.key),
      name: nameOf(item) || 'Tanpa nama',
      label: label(item),
      unit: String(item.satuan || '').trim(),
      volume: num(item.volume),
      price: num(item.harga),
      total: num(item.volume) * num(item.harga),
    })));
}

/** Pasangan item kedua versi: kunci yang sama dulu, lalu nama dan satuan yang sama (mis. RAB yang diimpor ulang). */
function pairUp(before, after) {
  const pairs = [];
  let left = before;
  let right = after;
  for (const id of [
    (x) => `${x.cat}/${x.key}`,
    (x) => `${x.cat}|${x.label}|${x.unit.toLowerCase()}`,
    (x) => `${x.label}|${x.unit.toLowerCase()}`,
  ]) {
    const pool = new Map();
    for (const item of left) pool.set(id(item), [...(pool.get(id(item)) || []), item]);
    const matched = new Set();
    right = right.filter((item) => {
      const hit = pool.get(id(item))?.shift();
      if (!hit) return true;
      matched.add(hit);
      pairs.push([hit, item]);
      return false;
    });
    left = left.filter((item) => !matched.has(item));
  }
  return [...pairs, ...left.map((item) => [item, null]), ...right.map((item) => [null, item])];
}

/**
 * @param {object} beforeState RAB lama
 * @param {object} afterState RAB baru
 * @returns rows: item berubah; `kind` tambah | hapus | ubah, `changes` volume | harga | satuan | nama | divisi;
 *   effects: penyebab selisih subtotal (tambah + hapus + volume + harga + satuan = subtotal baru − lama)
 */
export function compareRab(beforeState, afterState) {
  const effects = { tambah: 0, hapus: 0, volume: 0, harga: 0, satuan: 0 };
  const rows = [];
  let same = 0;
  for (const [a, b] of pairUp(filled(beforeState), filled(afterState))) {
    const diff = (b?.total || 0) - (a?.total || 0);
    const kind = !a ? 'tambah' : !b ? 'hapus' : 'ubah';
    const changes = [];
    if (kind !== 'ubah') effects[kind] += diff;
    else {
      const unit = a.unit.toLowerCase() !== b.unit.toLowerCase();
      if (differs(a.volume, b.volume)) changes.push('volume');
      if (differs(a.price, b.price)) changes.push('harga');
      if (unit) changes.push('satuan');
      if (a.label !== b.label) changes.push('nama');
      if (a.cat !== b.cat) changes.push('divisi');
      if (changes.length === 0) {
        same += 1;
        continue;
      }
      // Volume lama dan baru tidak sebanding bila satuannya berganti.
      if (unit) effects.satuan += diff;
      else {
        effects.volume += (b.volume - a.volume) * a.price;
        effects.harga += (b.price - a.price) * b.volume;
      }
    }
    rows.push({ id: `${(b || a).cat}/${(b || a).key}/${kind}`, kind, changes, before: a, after: b, diff, name: (b || a).name, unit: (b || a).unit, cat: (b || a).cat, catName: (b || a).catName });
  }

  const order = new Map([...list(afterState?.categories), ...list(beforeState?.categories)].map((cat, i) => [String(cat?.id), i]).reverse());
  const groups = [...new Set(rows.map((row) => row.cat))]
    .sort((x, y) => (order.get(x) ?? 0) - (order.get(y) ?? 0))
    .map((cat) => {
      const own = rows.filter((row) => row.cat === cat).sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
      return { cat, name: own[0].catName, rows: own, diff: own.reduce((sum, row) => sum + row.diff, 0) };
    });
  const before = calcTotals(beforeState);
  const after = calcTotals(afterState);
  const subtotal = after.subtotal - before.subtotal;
  const total = after.grandTotal - before.grandTotal;
  return {
    groups,
    rows: groups.flatMap((group) => group.rows),
    same,
    count: { tambah: rows.filter((r) => r.kind === 'tambah').length, hapus: rows.filter((r) => r.kind === 'hapus').length, ubah: rows.filter((r) => r.kind === 'ubah').length },
    effects,
    before,
    after,
    diff: { subtotal, costs: total - subtotal, total, percent: before.grandTotal > 0 ? (total / before.grandTotal) * 100 : null },
  };
}

export const CHANGE_NAMES = { volume: 'Volume', harga: 'Harga', satuan: 'Satuan', nama: 'Nama', divisi: 'Pindah divisi' };
export const kindText = (row) => (row.kind === 'tambah' ? 'Item baru' : row.kind === 'hapus' ? 'Dihapus' : row.changes.map((c) => CHANGE_NAMES[c]).join(', '));

/** Baris lembar Excel perbandingan (array of arrays; angka dan rumus hidup). */
export function diffSheet(diff, { project, from, to }) {
  const n = (v, z = '#,##0.00') => ({ t: 'n', v, z });
  const f = (formula, v) => ({ t: 'n', f: formula, v, z: '#,##0' });
  const rows = [['PERBANDINGAN REVISI RAB'], ['Proyek', project], ['Versi lama', from], ['Versi baru', to], []];
  rows.push(['Divisi', 'Uraian Pekerjaan', 'Satuan', 'Perubahan', 'Volume Lama', 'Volume Baru', 'Harga Lama (Rp)', 'Harga Baru (Rp)', 'Jumlah Lama (Rp)', 'Jumlah Baru (Rp)', 'Selisih (Rp)']);
  const first = rows.length + 1;
  for (const row of diff.rows) {
    const r = rows.length + 1;
    const [a, b] = [row.before, row.after];
    rows.push([row.catName, row.name, a && b && a.unit !== b.unit ? `${a.unit} → ${b.unit}` : row.unit, kindText(row), n(a?.volume || 0), n(b?.volume || 0), n(a?.price || 0, '#,##0'), n(b?.price || 0, '#,##0'), f(`E${r}*G${r}`, a?.total || 0), f(`F${r}*H${r}`, b?.total || 0), f(`J${r}-I${r}`, row.diff)]);
  }
  const last = rows.length;
  const blank = (text, a, b, c) => rows.push([text, '', '', '', '', '', '', '', a, b, c]);
  const sum = (col, v) => (last >= first ? f(`SUM(${col}${first}:${col}${last})`, v) : n(0, '#,##0'));
  const total = (key) => diff.rows.reduce((s, row) => s + (row[key]?.total || 0), 0);
  blank('Jumlah item yang berubah', sum('I', total('before')), sum('J', total('after')), sum('K', diff.diff.subtotal));
  const plain = (v) => n(v, '#,##0');
  blank('Subtotal RAB', plain(diff.before.subtotal), plain(diff.after.subtotal), plain(diff.diff.subtotal));
  blank('Komponen biaya, PPN, pembulatan', plain(diff.before.grandTotal - diff.before.subtotal), plain(diff.after.grandTotal - diff.after.subtotal), plain(diff.diff.costs));
  blank('Total RAB', plain(diff.before.grandTotal), plain(diff.after.grandTotal), plain(diff.diff.total));
  return rows;
}
