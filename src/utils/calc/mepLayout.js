/**
 * Denah MEP (murni): titik, sirkuit, dan jalur dalam meter → panjang kabel & pipa terukur.
 *
 * Satu denah dipakai bersama kalkulator Elektrikal dan Plumbing. Panjang jalur = panjang mendatar di denah + bagian tegak
 * (jatuhan) dari ketinggian jalur ke tinggi pasang tiap titik. Jalur bisa:
 *  - otomatis: dirutekan siku dari panel/sumber ke titik terdekat, dihitung ulang setiap titik digeser (tidak disimpan);
 *  - diatur sendiri (`man[idJalur]`): garis tersimpan di `runs`, hasil gambar tangan atau impor DXF.
 *
 * Bentuk data (kunci pendek karena ikut tersinkron):
 *  { v, h, lv:{ab,ak,abk}, dia:{main,ak,abk}, rooms:[{i,n,x,y,w,d}], bg:{w:[cm…],d:[cm…]},
 *    wl/op/wh/wt: dinding & bukaan (lihat planWalls.js), bl/rm: garis batas & keterangan ruang (lihat planRooms.js),
 *    co: kolom (planColumns.js), tg: tangga (planStairs.js),
 *    circuits:[{i,n,k,mcb}], pts:[{i,t,x,y,z?,c?}], runs:[{i,s,p:[[x,y]…],a?,b?,m?,u?}], man:{} }
 */

import { normalizeColumns } from './planColumns.js';
import { normalizeRooms } from './planRooms.js';
import { normalizeStairs } from './planStairs.js';
import { normalizeWalls } from './planWalls.js';

export const WASTE = 1.1;
export const MAX_POINTS = 400;

/** sys: jaringan pasokan titik; drain: jaringan buangannya; root: asal/tujuan jaringan. z: tinggi pasang bawaan (m). */
export const POINT_TYPES = Object.freeze({
  panel: { name: 'Panel MCB', short: 'P', group: 'listrik', root: ['listrik'], z: 1.5, color: '#b45309' },
  naik: { name: 'Naik dari lantai bawah', short: 'UP', group: 'listrik', root: ['listrik'], z: 0, upper: true, color: '#334155' },
  lampu: { name: 'Lampu', short: 'L', group: 'listrik', sys: 'listrik', z: null, color: '#ca8a04' },
  saklar1: { name: 'Saklar tunggal', short: 'S1', group: 'listrik', sys: 'listrik', z: 1.4, wall: true, color: '#7c3aed' },
  saklar2: { name: 'Saklar ganda', short: 'S2', group: 'listrik', sys: 'listrik', z: 1.4, wall: true, color: '#7c3aed' },
  saklar3: { name: 'Saklar triple', short: 'S3', group: 'listrik', sys: 'listrik', z: 1.4, wall: true, color: '#7c3aed' },
  sk: { name: 'Stop kontak', short: 'SK', group: 'listrik', sys: 'listrik', z: 0.3, wall: true, color: '#dc2626' },
  skAc: { name: 'Stop kontak AC', short: 'AC', group: 'listrik', sys: 'listrik', z: 2.2, wall: true, color: '#be123c' },
  sumber: { name: 'Sumber air (meter/tandon)', short: 'M', group: 'air', root: ['ab'], z: 0.2, color: '#0369a1' },
  naikAir: { name: 'Naik dari lantai bawah', short: 'UP', group: 'air', root: ['ab', 'ak', 'abk'], z: -0.1, upper: true, color: '#334155' },
  kran: { name: 'Kran', short: 'KR', group: 'air', sys: 'ab', z: 0.9, wall: true, color: '#0284c7' },
  shower: { name: 'Shower', short: 'SH', group: 'air', sys: 'ab', z: 1.2, wall: true, color: '#0284c7' },
  mesinCuci: { name: 'Kran mesin cuci', short: 'MC', group: 'air', sys: 'ab', z: 1, wall: true, color: '#0284c7' },
  wastafel: { name: 'Wastafel', short: 'W', group: 'air', sys: 'ab', drain: 'abk', z: 0.55, dz: 0.5, wall: true, color: '#0f766e' },
  sink: { name: 'Sink dapur', short: 'SD', group: 'air', sys: 'ab', drain: 'abk', z: 0.55, dz: 0.5, wall: true, color: '#0f766e' },
  closetDuduk: { name: 'Kloset duduk', short: 'KD', group: 'air', sys: 'ab', drain: 'ak', z: 0.2, dz: 0, color: '#854d0e' },
  closetJongkok: { name: 'Kloset jongkok', short: 'KJ', group: 'air', sys: 'ab', drain: 'ak', z: 0.2, dz: 0, color: '#854d0e' },
  floorDrain: { name: 'Floor drain', short: 'FD', group: 'air', drain: 'abk', z: 0, dz: 0, color: '#4d7c0f' },
  buangan: { name: 'Titik buangan air bekas', short: 'TB', group: 'air', drain: 'abk', z: 0.3, dz: 0.3, color: '#4d7c0f' },
  septic: { name: 'Septic tank', short: 'ST', group: 'air', root: ['ak'], z: -0.3, color: '#78350f' },
  bakKontrol: { name: 'Bak kontrol', short: 'BK', group: 'air', root: ['abk'], z: -0.3, color: '#3f6212' },
  keluar: { name: 'Arah buang ke luar', short: 'OUT', group: 'air', root: ['ak', 'abk'], z: -0.3, color: '#44403c' },
});

export const PIPES = Object.freeze({
  ab: { name: 'Air bersih', color: '#0284c7' },
  ak: { name: 'Air kotor (kloset)', color: '#92400e' },
  abk: { name: 'Air bekas', color: '#4d7c0f' },
});
export const PIPE_IDS = Object.keys(PIPES);
export const CIRCUIT_COLORS = ['#d97706', '#dc2626', '#7c3aed', '#0d9488', '#db2777', '#4f46e5', '#65a30d', '#475569'];
export const CABLES = Object.freeze({ 'nym_2x1.5': 'NYM 2×1,5', 'nym_3x1.5': 'NYM 3×1,5', 'nym_3x2.5': 'NYM 3×2,5', nym_3x4: 'NYM 3×4' });

const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
export const cm = (value) => Math.round(num(value) * 100) / 100;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const manhattan = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
export const pathLength = (path) => path.reduce((sum, p, i) => (i ? sum + dist(path[i - 1], p) : 0), 0);
const near = (a, b) => Math.abs(a - b) < 0.005;

export const emptyLayout = () => ({
  v: 1,
  h: 3,
  lv: { ab: -0.1, ak: -0.3, abk: -0.2 },
  dia: { main: '3/4', ak: '4', abk: '2' },
  rooms: [],
  bg: { w: [], d: [] },
  wh: 3,
  wt: 0.15,
  wl: [],
  op: [],
  bl: [],
  rm: [],
  co: [],
  tg: [],
  circuits: [
    { i: 'c1', n: 'Grup 1: Penerangan', k: 'nym_2x1.5', mcb: 6 },
    { i: 'c2', n: 'Grup 2: Stop kontak', k: 'nym_3x2.5', mcb: 10 },
  ],
  pts: [],
  runs: [],
  man: {},
});

const list = (value) => (Array.isArray(value) ? value : []);
const pair = (p) => (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? [cm(p[0]), cm(p[1])] : null);

/** Data tersimpan → denah yang aman dihitung (bagian rusak dibuang). */
export function normalizeLayout(raw) {
  const base = emptyLayout();
  if (!raw || typeof raw !== 'object') return base;
  const circuits = list(raw.circuits)
    .filter((c) => c && c.i)
    .map((c) => ({ i: String(c.i), n: String(c.n || 'Sirkuit'), k: CABLES[c.k] ? c.k : 'nym_3x2.5', mcb: num(c.mcb, 10) || 10 }));
  if (circuits.length === 0) circuits.push(...base.circuits);
  const ids = new Set(circuits.map((c) => c.i));
  const pts = list(raw.pts)
    .filter((p) => p && p.i && POINT_TYPES[p.t] && Number.isFinite(p.x) && Number.isFinite(p.y))
    .slice(0, MAX_POINTS)
    .map((p) => {
      const point = { i: String(p.i), t: p.t, x: cm(p.x), y: cm(p.y) };
      if (Number.isFinite(p.z)) point.z = cm(p.z);
      if (POINT_TYPES[p.t].sys === 'listrik') point.c = ids.has(p.c) ? p.c : circuits[0].i;
      return point;
    });
  const pointIds = new Set(pts.map((p) => p.i));
  const runs = list(raw.runs).flatMap((r) => {
    const path = list(r?.p).map(pair).filter(Boolean);
    if (!r?.i || path.length < 2 || !(ids.has(r.s) || PIPES[r.s])) return [];
    const run = { i: String(r.i), s: r.s, p: path };
    if (pointIds.has(r.a)) run.a = r.a;
    if (pointIds.has(r.b)) run.b = r.b;
    const through = list(r.m).filter((id) => pointIds.has(id));
    if (through.length) run.m = through;
    if (r.u) run.u = 1;
    return [run];
  });
  const man = {};
  for (const id of [...ids, ...PIPE_IDS]) if (raw.man?.[id]) man[id] = 1;
  return {
    v: 1,
    h: clamp(num(raw.h, 3), 1.5, 12),
    lv: Object.fromEntries(PIPE_IDS.map((id) => [id, clamp(num(raw.lv?.[id], base.lv[id]), -5, 12)])),
    dia: {
      main: raw.dia?.main === '1' ? '1' : '3/4',
      ak: raw.dia?.ak === '3' ? '3' : '4',
      abk: raw.dia?.abk === '3' ? '3' : '2',
    },
    ...normalizeWalls(raw, list(raw.rooms)
      .filter((r) => r && r.i && [r.x, r.y, r.w, r.d].every(Number.isFinite) && r.w > 0 && r.d > 0)
      .map((r) => ({ i: String(r.i), n: String(r.n || 'Ruang'), x: cm(r.x), y: cm(r.y), w: cm(r.w), d: cm(r.d), ...(r.nw ? { nw: 1 } : {}) }))),
    ...normalizeRooms(raw),
    ...normalizeColumns(raw),
    ...normalizeStairs(raw),
    bg: { w: list(raw.bg?.w).filter(Number.isFinite), d: list(raw.bg?.d).filter(Number.isFinite) },
    circuits,
    pts,
    runs,
    man,
  };
}

/** Tinggi pasang titik (m); lampu tanpa tinggi khusus menempel di plafon. */
export function pointHeight(layout, point) {
  if (Number.isFinite(point.z)) return point.z;
  return POINT_TYPES[point.t].z ?? layout.h;
}

/** Garis dinding [[x1,y1,x2,y2]] untuk denah instalasi: garis asli DXF, dinding yang digambar sendiri, dan ruang lama. */
export function wallSegments(layout) {
  const out = [];
  for (const wall of layout.wl || []) if (!wall.x || !layout.bg.w.length) out.push(wall.p);
  for (const { x, y, w, d, nw } of layout.rooms) if (!nw) out.push([x, y, x + w, y], [x + w, y, x + w, y + d], [x + w, y + d, x, y + d], [x, y + d, x, y]);
  const { w } = layout.bg;
  for (let i = 0; i + 3 < w.length; i += 4) out.push([w[i] / 100, w[i + 1] / 100, w[i + 2] / 100, w[i + 3] / 100]);
  return out;
}

export function nearestOnSegment([x, y], [x1, y1, x2, y2]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = dx || dy ? clamp(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
  const p = [x1 + t * dx, y1 + t * dy];
  return { p, d: dist([x, y], p) };
}

/** Posisi menempel ke dinding terdekat bila cukup dekat; selain itu dibulatkan ke kelipatan 5 cm. */
export function snapPosition(layout, type, x, y, reach = 0.3) {
  if (POINT_TYPES[type]?.wall) {
    let best = null;
    for (const seg of wallSegments(layout)) {
      const hit = nearestOnSegment([x, y], seg);
      if (hit.d <= reach && (!best || hit.d < best.d)) best = hit;
    }
    if (best) return best.p.map(cm);
  }
  return [cm(Math.round(x * 20) / 20), cm(Math.round(y * 20) / 20)];
}

/** Kotak batas seluruh isi denah [minX, minY, maxX, maxY]; null bila kosong. */
export function layoutBounds(layout) {
  const xs = [];
  const ys = [];
  const add = (x, y) => {
    xs.push(x);
    ys.push(y);
  };
  for (const seg of wallSegments(layout)) {
    add(seg[0], seg[1]);
    add(seg[2], seg[3]);
  }
  layout.pts.forEach((p) => add(p.x, p.y));
  layout.runs.forEach((r) => r.p.forEach((p) => add(p[0], p[1])));
  if (!xs.length) return null;
  const min = (values) => values.reduce((a, b) => Math.min(a, b), Infinity);
  const max = (values) => values.reduce((a, b) => Math.max(a, b), -Infinity);
  return [min(xs), min(ys), max(xs), max(ys)];
}

/* ------------------------------------------------------------------ rute otomatis */

const elbow = (from, to) => (near(from[0], to[0]) || near(from[1], to[1]) ? [from, to] : [from, [to[0], from[1]], to]);

/** Titik yang dilayani satu jalur (sirkuit atau jaringan pipa) beserta asal/tujuannya. */
function lineMembers(layout, id) {
  const pipe = PIPES[id];
  const roots = layout.pts.filter((p) => POINT_TYPES[p.t].root?.includes(pipe ? id : 'listrik'));
  const members = layout.pts.filter((p) => {
    const type = POINT_TYPES[p.t];
    return pipe ? type.sys === id || type.drain === id : type.sys === 'listrik' && p.c === id;
  });
  return { roots, members };
}

/** Kabel: pohon rentang minimum siku antar titik (percabangan di T-dus di atas titik). */
function routeCable(roots, members) {
  const at = (p) => [p.x, p.y];
  // Hanya satu panel yang memberi daya ke sirkuit: yang terdekat.
  const start = roots.length ? roots.reduce((best, r) => {
    const reach = (p) => Math.min(...members.map((m) => manhattan(at(p), at(m))));
    return !best || reach(r) < reach(best) ? r : best;
  }, null) : members[0];
  const joined = [start];
  const rest = members.filter((p) => p !== start);
  const runs = [];
  while (rest.length) {
    let best = null;
    rest.forEach((p, index) => joined.forEach((q) => {
      const d = manhattan(at(p), at(q));
      if (!best || d < best.d - 1e-9) best = { d, index, from: q };
    }));
    const [p] = rest.splice(best.index, 1);
    runs.push({ p: elbow(at(best.from), at(p)), a: best.from.i, b: p.i });
    joined.push(p);
  }
  return runs;
}

/** Pipa: tiap titik menyambung (tee) ke bagian jaringan terdekat, bukan hanya ke titik lain. */
function routePipe(roots, members) {
  const at = (p) => [p.x, p.y];
  const starts = roots.length ? roots : [members[0]];
  const nodes = starts.map((p) => ({ xy: at(p), id: p.i, run: -1 }));
  const rest = members.filter((p) => !starts.includes(p));
  const runs = [];
  while (rest.length) {
    let best = null;
    const consider = (candidate) => {
      if (!best || candidate.d < best.d - 1e-9) best = candidate;
    };
    rest.forEach((p, index) => {
      nodes.forEach((node) => consider({ d: manhattan(at(p), node.xy), index, xy: node.xy, id: node.id, parent: node.run }));
      runs.forEach((run, parent) => {
        for (let i = 1; i < run.p.length; i += 1) {
          const hit = nearestOnSegment(at(p), [...run.p[i - 1], ...run.p[i]]);
          consider({ d: manhattan(at(p), hit.p), index, xy: hit.p, parent, tee: true });
        }
      });
    });
    const [p] = rest.splice(best.index, 1);
    const run = { p: elbow(best.xy, at(p)), b: p.i, parent: best.parent, tee: Boolean(best.tee), served: 1 };
    if (best.id) run.a = best.id;
    for (let up = best.parent; up >= 0; up = runs[up].parent) runs[up].served += 1;
    nodes.push({ xy: at(p), id: p.i, run: runs.length });
    runs.push(run);
  }
  return runs;
}

/* ------------------------------------------------------------------ hasil per jalur */

/** Pipa air bersih yang melayani ≥ 3 titik dianggap pipa utama (diameter lebih besar). */
const MAIN_SERVES = 3;

/**
 * Satu jalur: garis mendatar, bagian tegak, panjang, dan titik yang belum tersambung.
 * @returns {{id, runs, drops, level, flat, vertical, length, main, unlinked, missingRoot, auto, bends, tees}}
 */
export function resolveLine(layout, id) {
  const pipe = PIPES[id];
  const { roots, members } = lineMembers(layout, id);
  const auto = !layout.man[id];
  const level = pipe ? layout.lv[id] : layout.h;
  let runs;
  if (auto) {
    runs = members.length === 0 ? [] : pipe ? routePipe(roots, members) : routeCable(roots, members);
    if (id === 'ab') runs = runs.map((run) => (run.served >= MAIN_SERVES ? { ...run, u: 1 } : run));
  } else {
    runs = layout.runs.filter((run) => run.s === id);
  }

  const linked = new Set(runs.flatMap((run) => [run.a, run.b, ...(run.m || [])]).filter(Boolean));
  if (auto && members.length === 1 && !roots.length) linked.add(members[0].i);
  const drops = [];
  for (const point of [...roots, ...members]) {
    if (!linked.has(point.i)) continue;
    const type = POINT_TYPES[point.t];
    const z = pipe && type.drain === id ? type.dz : pointHeight(layout, point);
    // Akhir buangan (septic, bak kontrol, saluran) disambung setinggi pipanya.
    if (near(z, level) || (roots.includes(point) && id !== 'ab' && pipe)) continue;
    const main = id === 'ab' && roots.includes(point) && runs.some((run) => run.u && (run.a === point.i || run.b === point.i));
    drops.push({ i: point.i, x: point.x, y: point.y, z0: level, z1: z, ...(main ? { u: 1 } : {}) });
  }

  const flatOf = (items) => items.reduce((sum, run) => sum + pathLength(run.p), 0);
  const tallOf = (items) => items.reduce((sum, drop) => sum + Math.abs(drop.z1 - drop.z0), 0);
  const flat = flatOf(runs);
  const vertical = tallOf(drops);
  const main = flatOf(runs.filter((run) => run.u)) + tallOf(drops.filter((drop) => drop.u));
  return {
    id,
    auto,
    level,
    runs,
    drops,
    flat,
    vertical,
    length: flat + vertical,
    main,
    unlinked: members.filter((p) => !linked.has(p.i)).map((p) => p.i),
    // Garis yang digambar sendiri boleh berakhir tanpa simbol asal/tujuan.
    missingRoot: auto && members.length > 0 && roots.length === 0,
    members: members.length,
    bends: runs.reduce((sum, run) => sum + run.p.length - 2, 0) + drops.length,
    tees: runs.filter((run) => run.tee).length,
  };
}

const countType = (points, type) => points.filter((p) => p.t === type).length;

/** Seluruh denah → sirkuit (bentuk `daftarSirkuit` kalkulator), pipa terukur, dan peringatan. */
export function layoutResult(layout) {
  const lines = Object.fromEntries([...layout.circuits.map((c) => c.i), ...PIPE_IDS].map((id) => [id, resolveLine(layout, id)]));

  const circuits = layout.circuits.flatMap((c) => {
    const line = lines[c.i];
    const own = layout.pts.filter((p) => p.c === c.i);
    if (own.length === 0 && line.length === 0) return [];
    return [{
      id: c.i,
      nama: c.n,
      jenisKabel: c.k,
      mcbAmp: c.mcb,
      titikLampu: countType(own, 'lampu'),
      titikSaklarTunggal: countType(own, 'saklar1'),
      titikSaklarGanda: countType(own, 'saklar2'),
      titikSaklarTriple: countType(own, 'saklar3'),
      titikStopKontak: countType(own, 'sk'),
      titikStopKontakAC: countType(own, 'skAc'),
      flat: line.flat,
      vertical: line.vertical,
      panjangKabelRaw: line.length * WASTE,
    }];
  });

  const qty = Object.fromEntries(Object.keys(POINT_TYPES).map((type) => [type, countType(layout.pts, type)]));
  const { ab, ak, abk } = lines;
  const plumbing = {
    qty,
    dia: layout.dia,
    // Panjang bersih (tanpa cadangan); sanitationTotals menambahkan 10%.
    measured: {
      utama: ab.main,
      cabang: ab.length - ab.main,
      kotor: ak.length,
      bekas: abk.length,
      fitting: PIPE_IDS.reduce((sum, id) => sum + lines[id].bends + lines[id].tees, 0),
    },
    has: PIPE_IDS.some((id) => lines[id].members > 0 || lines[id].length > 0) || qty.bakKontrol > 0,
  };

  const warnings = [];
  // Kloset/wastafel yang pembuangannya tersambung tidak wajib punya garis air bersih sendiri pada gambar (memakai kran terdekat).
  const drained = new Set(layout.pts.filter((p) => { const drain = POINT_TYPES[p.t].drain; return drain && !lines[drain].unlinked.includes(p.i); }).map((p) => p.i));
  const unlinked = Object.values(lines).flatMap((line) => (line.id === 'ab' ? line.unlinked.filter((id) => !drained.has(id)) : line.unlinked));
  const rootless = (id, text) => lines[id].missingRoot && warnings.push({ group: 'air', text });
  if (layout.circuits.some((c) => lines[c.i].missingRoot)) warnings.push({ group: 'listrik', text: 'Panel MCB belum ditaruh, jadi kabel dari panel ke titik pertama belum terhitung.' });
  rootless('ab', 'Sumber air (meter atau tandon) belum ditaruh, jadi pipa dari sumber belum terhitung.');
  rootless('ak', 'Septic tank atau arah buang belum ditaruh, jadi pipa air kotor ke luar belum terhitung.');
  rootless('abk', 'Bak kontrol atau arah buang belum ditaruh, jadi pipa air bekas ke luar belum terhitung.');
  for (const group of ['listrik', 'air']) {
    const n = new Set(unlinked.filter((id) => POINT_TYPES[layout.pts.find((p) => p.i === id).t].group === group)).size;
    if (n) warnings.push({ group, text: `${n} titik belum tersambung ke jalur. Jatuhannya belum terhitung.`, points: unlinked });
  }
  return { lines, circuits, plumbing, warnings };
}

/**
 * Panjang kabel terukur per titik lampu & stop kontak (m, sudah termasuk cadangan) untuk koefisien analisa AHSP.
 * Sirkuit campuran dibagi menurut jumlah titiknya. null bila tidak ada titik jenis itu.
 */
export function cablePerPoint(circuits) {
  const total = { lampu: 0, sk: 0 };
  const count = { lampu: 0, sk: 0 };
  for (const c of circuits) {
    const lampu = c.titikLampu;
    const sk = c.titikStopKontak + c.titikStopKontakAC;
    if (lampu + sk === 0) continue;
    total.lampu += (c.panjangKabelRaw * lampu) / (lampu + sk);
    total.sk += (c.panjangKabelRaw * sk) / (lampu + sk);
    count.lampu += lampu;
    count.sk += sk;
  }
  const per = (key) => (count[key] > 0 && total[key] > 0 ? Math.round((total[key] / count[key]) * 1000) / 1000 : null);
  return { lampu: per('lampu'), sk: per('sk') };
}

/* ------------------------------------------------------------------ penyuntingan */

let sequence = 0;
export const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(sequence++ % 1296).toString(36).padStart(2, '0')}`;

export function addPoint(layout, type, x, y, { circuit, id = newId('p') } = {}) {
  if (layout.pts.length >= MAX_POINTS) return layout;
  const point = { i: id, t: type, x: cm(x), y: cm(y) };
  if (POINT_TYPES[type].sys === 'listrik') point.c = layout.circuits.some((c) => c.i === circuit) ? circuit : defaultCircuit(layout, type);
  return { ...layout, pts: [...layout.pts, point] };
}

/** Lampu & saklar masuk sirkuit yang sudah berisi lampu/saklar; stop kontak ke sirkuit stop kontak. */
export function defaultCircuit(layout, type) {
  const lighting = (t) => t === 'lampu' || t.startsWith('saklar');
  const same = [...layout.pts].reverse().find((p) => p.c && lighting(p.t) === lighting(type));
  if (same) return same.c;
  const used = new Set(layout.pts.map((p) => p.c).filter(Boolean));
  const free = layout.circuits.filter((c) => !used.has(c.i));
  return (lighting(type) ? free[0] : free.at(-1) || layout.circuits.at(-1))?.i || layout.circuits[0].i;
}

/** Ujung garis mengikuti titik; belokan siku di sebelahnya tetap siku. */
function followEnd(path, atStart, [x, y]) {
  const next = path.map((p) => [...p]);
  const end = atStart ? 0 : next.length - 1;
  const inner = atStart ? 1 : next.length - 2;
  if (next.length > 2) {
    if (near(next[inner][0], next[end][0])) next[inner][0] = x;
    else if (near(next[inner][1], next[end][1])) next[inner][1] = y;
  }
  next[end] = [x, y];
  return next;
}

export function movePoint(layout, id, x, y) {
  const to = [cm(x), cm(y)];
  return {
    ...layout,
    pts: layout.pts.map((p) => (p.i === id ? { ...p, x: to[0], y: to[1] } : p)),
    runs: layout.runs.map((run) => {
      let next = run;
      if (run.a === id) next = { ...next, p: followEnd(next.p, true, to) };
      if (run.b === id) next = { ...next, p: followEnd(next.p, false, to) };
      if (run.m?.includes(id) && !run.p.some((p, i) => i && nearestOnSegment(to, [...run.p[i - 1], ...p]).d < 0.15)) next = { ...next, m: run.m.filter((m) => m !== id) };
      return next;
    }),
  };
}

export const updatePoint = (layout, id, patch) => ({ ...layout, pts: layout.pts.map((p) => (p.i === id ? { ...p, ...patch } : p)) });

export function removePoint(layout, id) {
  return {
    ...layout,
    pts: layout.pts.filter((p) => p.i !== id),
    runs: layout.runs.map((run) => {
      const { a, b, m, ...rest } = run;
      return { ...rest, ...(a && a !== id ? { a } : {}), ...(b && b !== id ? { b } : {}), ...(m ? { m: m.filter((x) => x !== id) } : {}) };
    }),
  };
}

/** Jalur otomatis → garis tersimpan yang bisa digeser, atau kembali ke otomatis. */
export function setManual(layout, id, manual) {
  const man = { ...layout.man };
  const others = layout.runs.filter((run) => run.s !== id);
  if (!manual) {
    delete man[id];
    return { ...layout, man, runs: others };
  }
  if (man[id]) return layout;
  man[id] = 1;
  const own = resolveLine(layout, id).runs.map((run) => ({
    i: newId('r'),
    s: id,
    p: run.p.map((p) => p.map(cm)),
    ...(run.a ? { a: run.a } : {}),
    ...(run.b ? { b: run.b } : {}),
    ...(run.u ? { u: 1 } : {}),
  }));
  return { ...layout, man, runs: [...others, ...own] };
}

/** Menambah garis; titik jaringan itu yang dilewati garis otomatis tersambung. */
export function addRun(layout, id, path, { reach = 0.2, u } = {}) {
  const clean = path.filter((p, i) => !i || dist(path[i - 1], p) > 0.02).map((p) => p.map(cm));
  if (clean.length < 2) return layout;
  const { roots, members } = lineMembers(layout, id);
  const candidates = [...roots, ...members];
  const hit = (p) => candidates.filter((c) => dist([c.x, c.y], p) <= reach).sort((q, r) => dist([q.x, q.y], p) - dist([r.x, r.y], p))[0];
  const a = hit(clean[0]);
  const b = hit(clean.at(-1));
  if (a) clean[0] = [a.x, a.y];
  if (b && b !== a) clean[clean.length - 1] = [b.x, b.y];
  const m = candidates
    .filter((c) => c !== a && c !== b && clean.some((p, i) => i && nearestOnSegment([c.x, c.y], [...clean[i - 1], ...p]).d <= reach))
    .map((c) => c.i);
  const run = { i: newId('r'), s: id, p: clean, ...(a ? { a: a.i } : {}), ...(b && b !== a ? { b: b.i } : {}), ...(m.length ? { m } : {}), ...(u ? { u: 1 } : {}) };
  const base = setManual(layout, id, true);
  return { ...base, runs: [...base.runs, run] };
}

export const updateRun = (layout, id, patch) => ({ ...layout, runs: layout.runs.map((run) => (run.i === id ? { ...run, ...patch } : run)) });
export const removeRun = (layout, id) => ({ ...layout, runs: layout.runs.filter((run) => run.i !== id) });

/** Menggeser satu ruas garis tegak lurus arahnya; ujung yang menempel titik tetap di tempat (dibuat belokan baru). */
export function shiftSegment(run, index, dx, dy) {
  const path = run.p.map((p) => [...p]);
  const [p, q] = [path[index], path[index + 1]];
  const horizontal = Math.abs(p[0] - q[0]) >= Math.abs(p[1] - q[1]);
  const move = ([x, y]) => (horizontal ? [cm(x), cm(y + dy)] : [cm(x + dx), cm(y)]);
  const first = index === 0;
  const last = index + 1 === path.length - 1;
  const middle = [move(p), move(q)];
  const next = [...path.slice(0, first ? 1 : index), ...middle, ...path.slice(last ? path.length - 1 : index + 2)];
  return { ...run, p: next.filter((point, i) => !i || dist(next[i - 1], point) > 0.005) };
}

export function addCircuit(layout) {
  const n = layout.circuits.length + 1;
  return { ...layout, circuits: [...layout.circuits, { i: newId('c'), n: `Grup ${n}`, k: 'nym_3x2.5', mcb: 10 }] };
}

/** Sirkuit terakhir tidak bisa dihapus; titik milik sirkuit yang dihapus pindah ke sirkuit pertama. */
export function removeCircuit(layout, id) {
  if (layout.circuits.length < 2) return layout;
  const circuits = layout.circuits.filter((c) => c.i !== id);
  const man = { ...layout.man };
  delete man[id];
  return {
    ...layout,
    circuits,
    man,
    pts: layout.pts.map((p) => (p.c === id ? { ...p, c: circuits[0].i } : p)),
    runs: layout.runs.filter((run) => run.s !== id),
  };
}

export const lineColor = (layout, id) => PIPES[id]?.color || CIRCUIT_COLORS[Math.max(0, layout.circuits.findIndex((c) => c.i === id)) % CIRCUIT_COLORS.length];
