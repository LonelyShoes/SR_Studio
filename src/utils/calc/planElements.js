/**
 * Elemen daftar (cor beton, tulangan, footplat) yang ukurannya dari denah (murni). Tiap elemen menyimpan `ukur`, yaitu
 * isian form saat ditambahkan, sehingga elemen yang sama bisa disusun ulang dari denah yang sudah berubah.
 *
 * `plan` = { floors, ground: lantai 1, counted(use, from) → lantai yang dihitung }, sama dengan hasil usePlanFloors.
 */
import { buildFootplatItem } from '../foundationCalc.js';
import { parseNum } from '../formatters.js';
import { concreteElement } from './concrete.js';
import { columnResult } from './planColumns.js';
import { columnsOf, linesOf, roomTotalsOf, stairsOf } from './planFloors.js';
import { buildRebarElement, buildRebarFromLengths } from './rebar.js';

const linesFor = (plan, use, width = 0) => (use === 'balok' ? linesOf(plan.counted('balok'), 'balok', width) : linesOf([plan.ground], 'sloof', width));
const repeatHeights = (groups) => groups.flatMap((g) => Array(g.count).fill(g.h));

/**
 * Sloof, balok, kolom, pelat, tangga, atau dak (atap beton di atas lantai teratas). `ukur`: { u, lebar, tinggi, tebal, metode, batas }. Kolom dan tangga menghasilkan satu elemen per
 * ukuran; semuanya berbagi `ukur.b` (nomor tambah) dan `ukur.n` (jumlah elemen) supaya bisa diganti bersama.
 * @returns {object[]} kosong bila tidak ada yang dihitung di denah
 */
export function concreteFromPlan(ukur, plan, id = Date.now()) {
  const { u, lebar, tinggi, tebal, metode, batas } = ukur;
  let forms;
  if (u === 'kolom') {
    forms = columnsOf(plan.counted('kolom'), parseNum(tinggi)).groups.map((g) => ({ inKolomLebar: Math.round(g.w * 1000) / 10, inKolomTebal: Math.round(g.d * 1000) / 10, inKolomTinggi: g.h, inKolomJumlah: String(g.count) }));
  } else if (u === 'pelat') {
    const { area } = roomTotalsOf(plan.counted('slab', 2), 'slab');
    forms = area > 0 ? [{ inPelatLuas: area, inPelatTebal: tebal, inPelatMetode: metode }] : [];
  } else if (u === 'tangga') {
    forms = stairsOf(plan.counted('tangga')).map((g) => ({ inTanggaTinggi: g.height, inTanggaLebar: g.width, inTanggaTebalPelat: tebal, inTanggaBordesArea: g.landing, inTanggaAntrede: g.run / g.steps, inTanggaJumlah: String(g.count) }));
  } else if (u === 'dak') {
    const { area } = roomTotalsOf(plan.floors.slice(-1), 'dak');
    forms = area > 0 ? [{ inPelatLuas: area, inPelatTebal: tebal, inPelatMetode: metode }] : [];
  } else {
    const { length } = linesFor(plan, u, parseNum(lebar) / 100);
    forms = length > 0 ? [{ inPanjang: length, inLebar: lebar, inTinggi: tinggi, inJumlah: '1' }] : [];
  }
  const built = forms.map((form) => concreteElement({ currentType: u === 'dak' ? 'pelat' : u, ...form })).filter((element) => !element.error);
  return built.map(({ volume, dimText, qty, label, bondek, wiremesh, bekisting }, k) => ({
    id: id + k, type: label, dimText: u === 'dak' ? `Dak atap, ${dimText}` : dimText, jumlah: qty, volume, bondek, wiremesh, bekisting, isSharedBoundary: Boolean(batas), denah: 1, ukur: { ...ukur, b: ukur.b ?? id, n: built.length },
  }));
}

/** Tulangan sloof, balok, atau kolom. `ukur` = isian form tulangan; `panjangElemen` untuk kolom = tinggi yang diketik. */
export function rebarFromPlan(ukur, plan) {
  const form = { elements: [], ...ukur };
  if (ukur.tipeStruktur !== 'kolom') {
    const element = buildRebarFromLengths(form, linesFor(plan, ukur.tipeStruktur).axes);
    return element.error ? element : { ...element, denah: 1, ukur };
  }
  const { groups, count } = columnsOf(plan.counted('kolom'), parseNum(ukur.panjangElemen));
  if (count === 0) return { error: 'Belum ada kolom yang dihitung di denah.' };
  // Kolom dengan tinggi berbeda per lantai dipotong menurut tingginya masing-masing.
  const heights = repeatHeights(groups);
  const element = new Set(heights).size > 1 ? buildRebarFromLengths(form, heights) : buildRebarElement({ ...form, jmlElemen: String(count), panjangElemen: groups[0].h });
  return element.error ? element : { ...element, denah: 1, ukur };
}

/** Satu footplat di bawah tiap kolom Lantai 1. `ukur` = isian form footplat. */
export function footplatFromPlan(ukur, plan) {
  const { count } = columnResult(plan.ground.layout, 'footplat');
  if (count === 0) return { error: 'Belum ada kolom yang dihitung di denah.' };
  const item = buildFootplatItem({ fpList: [], ...ukur, fpJumlah: String(count) });
  return item.error ? item : { ...item, denah: 1, ukur };
}

const single = (build) => (element, plan) => {
  const next = build(element.ukur, plan);
  return next.error ? [] : [{ ...next, id: element.id }];
};
const REBUILD = {
  rebar: single(rebarFromPlan),
  foundation: single(footplatFromPlan),
  concrete: ({ ukur }, plan) => concreteFromPlan(ukur, plan, ukur.b),
};

/**
 * Daftar elemen dengan ukuran dari denah terbaru; elemen yang diketik tidak berubah. null bila ada elemen denah yang tidak
 * bisa disusun ulang (dibuat sebelum `ukur` ada, atau sebagian kolomnya sudah dihapus dari daftar).
 */
export function rebuildList(calc, list, plan) {
  const seen = new Set();
  const out = [];
  for (const element of list) {
    if (!element.denah) {
      out.push(element);
      continue;
    }
    const { ukur } = element;
    if (!ukur) return null;
    if (ukur.b !== undefined) {
      if (seen.has(ukur.b)) continue;
      seen.add(ukur.b);
      if (list.filter((other) => other.ukur?.b === ukur.b).length !== ukur.n) return null;
    }
    out.push(...REBUILD[calc](element, plan));
  }
  return out;
}
