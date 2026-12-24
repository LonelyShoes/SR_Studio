/**
 * Denah bertingkat (murni). Lantai 1 = denah lama `sr_calc_mep_layout`; lantai di atasnya disimpan terpisah di
 * `sr_calc_mep_floors` = { v:1, f:[{ i, l: denah }] } supaya perangkat versi lama tidak menghapusnya.
 *
 * Tinggi muka lantai = jumlah tinggi dinding lantai di bawahnya + tebal pelat bawaan. Dipakai untuk tampilan 3D dan jalur
 * tegak MEP antar lantai.
 */
import { alignOffset, shiftLayout } from './dxfMep.js';
import { PIPES, WASTE, emptyLayout, layoutResult, nearestOnSegment, normalizeLayout, pointHeight } from './mepLayout.js';
import { columnResult } from './planColumns.js';
import { lineResult } from './planLines.js';
import { findRooms, netRoom, roomTotals } from './planRooms.js';
import { groupStairs } from './planStairs.js';
import { wallResult } from './planWalls.js';

export const GROUND = '1';
export const MAX_UPPER = 9;
export const SLAB = 0.12;

const upperOf = (raw) => (Array.isArray(raw?.f) ? raw.f : []).filter((f) => f?.i && f.l && typeof f.l === 'object').slice(0, MAX_UPPER);

/** @returns {{ id, no, name, raw, layout, z, below }[]} dari lantai terbawah; `below` = denah lantai di bawahnya. `raw` = data tersimpan (referensinya tetap). */
export function buildFloors(ground, upper) {
  let z = 0;
  let below = null;
  return [{ i: GROUND, l: ground }, ...upperOf(upper)].map(({ i, l }, k) => {
    const layout = normalizeLayout(l);
    const floor = { id: String(i), no: k + 1, name: `Lantai ${k + 1}`, raw: l, layout, z: Math.round(z * 100) / 100, below };
    below = layout;
    z += layout.wh + SLAB;
    return floor;
  });
}

/** Lantai baru di atas: salinan dinding, bukaan, ruang, dan kolom lantai teratas, tanpa instalasi MEP dan tangga. */
export function addFloor(floors, id) {
  const top = floors.at(-1).layout;
  const { circuits, pts, runs, man, tg } = emptyLayout();
  return { v: 1, f: [...floors.slice(1).map((f) => ({ i: f.id, l: f.raw })), { i: id, l: { ...top, circuits, pts, runs, man, tg } }].slice(0, MAX_UPPER) };
}
export const removeFloor = (upper, id) => ({ v: 1, f: upperOf(upper).filter((f) => f.i !== id) });
export const updateFloor = (upper, id, layout) => ({ v: 1, f: upperOf(upper).map((f) => (f.i === id ? { ...f, l: layout } : f)) });

/** Menumpuk hasil impor di atas lantai bawahnya lewat dinding yang sama. `aligned` false bila tidak ada yang cocok. */
export function alignToFloor(layout, below) {
  if (!below?.bg.w.length || !layout.bg.w.length) return { layout, aligned: true };
  const offset = alignOffset(below.bg.w, layout.bg.w);
  return offset ? { layout: normalizeLayout(shiftLayout(layout, offset[0], offset[1])), aligned: true } : { layout, aligned: false };
}

/* ------------------------------------------------------------------ jumlah beberapa lantai */

const total = (items, key) => +items.reduce((sum, item) => sum + item[key], 0).toFixed(4);

export function wallsOf(floors) {
  const results = floors.map((f) => wallResult(f.layout));
  return { net: total(results, 'net'), length: total(results, 'length') };
}

/** Ruang yang dihitung untuk `use`; nama dan id diberi lantainya bila lebih dari satu lantai di gedung. */
export function roomsOf(floors, use, many = floors.length > 1) {
  return floors.flatMap((f) => findRooms(f.layout, f.below).filter((room) => room[use]).map((room) => netRoom(room, use)).map((room) => (many ? { ...room, id: `${f.id}:${room.id}`, n: `Lt ${f.no} ${room.n}` } : room)));
}
export const roomTotalsOf = (floors, use) => roomTotals(roomsOf(floors, use), use);

/** Kolom per ukuran dan tinggi. `height` > 0 menggantikan tinggi dinding tiap lantai. */
export function columnsOf(floors, height = 0) {
  const groups = new Map();
  for (const { layout } of floors) for (const group of columnResult(layout, 'kolom').groups) {
    if (!group.count) continue;
    const h = height > 0 ? height : layout.wh;
    const key = `${group.key}x${h}`;
    const row = groups.get(key) || { key, w: group.w, d: group.d, h, count: 0 };
    row.count += group.count;
    groups.set(key, row);
  }
  const rows = [...groups.values()];
  return { groups: rows, count: rows.reduce((sum, g) => sum + g.count, 0), total: floors.reduce((sum, f) => sum + f.layout.co.length, 0) };
}

/** Tangga per ukuran; tingginya dari muka lantai ke muka lantai di atasnya. */
export const stairsOf = (floors) => groupStairs(floors, (f) => f.layout.wh + SLAB);

/** Panjang jalur (pondasi, sloof, balok) beberapa lantai. `axes` = panjang as tiap jalur, untuk tulangan. */
export function linesOf(floors, use, width = 0) {
  const results = floors.map((f) => lineResult(f.layout, use, width));
  return {
    count: results.reduce((sum, r) => sum + r.count, 0),
    length: Math.round(total(results, 'length') * 100) / 100,
    axis: total(results, 'axis'),
    axes: results.flatMap((r) => r.lines.filter((line) => line.counted).map((line) => line.axis)),
  };
}

/* ------------------------------------------------------------------ MEP antar lantai */

const manhattan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

/** Mendatar dari titik naik ke panel (listrik) atau pipa terdekat di satu lantai bawah; null bila tidak ada. */
function reachBelow({ layout, result }, id, at) {
  if (!PIPES[id]) {
    const panels = layout.pts.filter((p) => p.t === 'panel').map((p) => ({ d: manhattan(at, [p.x, p.y]), z: pointHeight(layout, p) }));
    return panels.sort((a, b) => a.d - b.d)[0] || null;
  }
  const spots = [
    ...layout.pts.filter((p) => p.t === 'naikAir' || (id === 'ab' ? p.t === 'sumber' : p.t === 'keluar' || p.t === (id === 'ak' ? 'septic' : 'bakKontrol'))).map((p) => [p.x, p.y]),
    ...result.lines[id].runs.flatMap((run) => run.p.slice(1).map((q, k) => nearestOnSegment(at, [...run.p[k], ...q]).p)),
  ];
  return spots.length ? { d: Math.min(...spots.map((p) => manhattan(at, p))), z: 0 } : null;
}

/** Tambahan panjang tiap jalur dari titik "Naik dari lantai bawah" yang tersambung: { idJalur: { length, open } }. */
function risers(floors, k) {
  const { layout, result, z } = floors[k];
  const out = {};
  if (k === 0) return out;
  for (const line of Object.values(result.lines)) {
    const type = PIPES[line.id] ? 'naikAir' : 'naik';
    const linked = new Set(line.runs.flatMap((run) => [run.a, run.b, ...(run.m || [])]));
    for (const point of layout.pts.filter((p) => p.t === type && linked.has(p.i))) {
      let found = null;
      let below = k - 1;
      for (; below >= 0 && !found; below -= 1) found = reachBelow(floors[below], line.id, [point.x, point.y]);
      const base = found ? floors[below + 1].z : 0;
      const row = out[line.id] || { length: 0, open: false };
      row.length = +(row.length + (found ? found.d - found.z : 0) + z - base).toFixed(4);
      row.open = row.open || !found;
      out[line.id] = row;
    }
  }
  return out;
}

/**
 * Seluruh instalasi gedung: sirkuit dan pipa lantai yang dihitung (`counted`: Set id), termasuk jalur tegak antar lantai.
 * Diameter pipa mengikuti Lantai 1.
 */
export function buildingResult(allFloors, counted = null) {
  const floors = allFloors.map((f) => ({ ...f, result: layoutResult(f.layout) }));
  const riser = Object.fromEntries(floors.map((f, k) => [f.id, risers(floors, k)]));
  const use = floors.filter((f) => !counted || counted.has(f.id));
  const many = floors.length > 1;
  const circuits = use.flatMap((f) => f.result.circuits.map((c) => {
    const up = riser[f.id][c.id]?.length || 0;
    return { ...c, ...(many ? { id: `${f.id}:${c.id}`, nama: `Lt ${f.no} ${c.nama}` } : {}), vertical: c.vertical + up, panjangKabelRaw: c.panjangKabelRaw + up * WASTE };
  }));
  const first = floors[0].result.plumbing;
  const sum = (pick) => use.reduce((acc, f) => acc + pick(f), 0);
  const up = (id) => sum((f) => riser[f.id][id]?.length || 0);
  const measured = (key) => sum((f) => f.result.plumbing.measured[key]);
  const plumbing = {
    dia: first.dia,
    qty: Object.fromEntries(Object.keys(first.qty).map((type) => [type, sum((f) => f.result.plumbing.qty[type])])),
    measured: { utama: measured('utama') + up('ab'), cabang: measured('cabang'), kotor: measured('kotor') + up('ak'), bekas: measured('bekas') + up('abk'), fitting: measured('fitting') },
    has: use.some((f) => f.result.plumbing.has),
  };
  return { circuits, plumbing, riser };
}
