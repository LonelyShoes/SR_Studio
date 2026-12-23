/**
 * Garis gambar CAD → dinding & bukaan (murni, meter).
 *
 * Dinding di gambar berupa dua garis sejajar yang terputus di kolom, persimpangan, pintu, dan jendela. Langkahnya:
 *  1. garis dikelompokkan per arah, lalu dipasangkan dengan garis sejajar di seberangnya (jarak = tebal dinding);
 *  2. pintu dikenali dari busur ayunannya, jendela dari kotak/garis di badan dinding;
 *  3. potongan segaris disambung melewati kolom dan bukaan menjadi satu dinding, ujungnya ditarik ke as dinding tetangga.
 */
import { OPENING_TYPES } from './planWalls.js';

const MIN_T = 0.06;
const MAX_T = 0.36;
/** Celah segaris sampai sebesar ini (kolom, persimpangan) tetap satu dinding. */
const JOIN = 0.45;
const MIN_WALL = 0.3;

const cm = (value) => Math.round(value * 100) / 100;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const segmentsOf = (path) => path.slice(1).map((to, i) => [path[i], to]);

/** Kelompok arah: {u, segs:[{c, a, b}]} dengan c = jarak garis dari titik nol, a..b = rentang sepanjang arah. */
function directions(paths) {
  const groups = [];
  const segs = paths.flatMap(segmentsOf).map(([p, q]) => ({ p, q, len: dist(p, q) })).filter((s) => s.len >= 0.03).sort((x, y) => y.len - x.len);
  for (const { p, q, len } of segs) {
    const u = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
    let group = groups.find((g) => Math.abs(g.u[0] * u[1] - g.u[1] * u[0]) < 0.012);
    if (!group) {
      // Hampir tegak/datar dianggap tepat, supaya kemiringan kecil di gambar tidak ikut terbawa.
      const flat = Math.abs(u[1]) < 0.012 ? [1, 0] : Math.abs(u[0]) < 0.012 ? [0, 1] : u;
      group = { u: flat, segs: [] };
      groups.push(group);
    }
    const [sa, sb] = [along(group.u, p), along(group.u, q)];
    group.segs.push({ c: (offset(group.u, p) + offset(group.u, q)) / 2, a: Math.min(sa, sb), b: Math.max(sa, sb) });
  }
  return groups;
}
const along = (u, p) => p[0] * u[0] + p[1] * u[1];
const offset = (u, p) => p[1] * u[0] - p[0] * u[1];
const point = (u, s, c) => [u[0] * s - u[1] * c, u[1] * s + u[0] * c];

/** Garis segaris yang bertumpuk/bersambung menjadi satu muka dinding. */
function mergeFaces(segs) {
  const lines = [];
  for (const seg of [...segs].sort((x, y) => x.c - y.c)) {
    const line = lines.at(-1);
    if (line && seg.c - line.c < 0.008) line.parts.push([seg.a, seg.b]);
    else lines.push({ c: seg.c, parts: [[seg.a, seg.b]] });
  }
  return lines.flatMap(({ c, parts }) => {
    const out = [];
    for (const [a, b] of parts.sort((x, y) => x[0] - y[0])) {
      if (out.length && a - out.at(-1).b < 0.012) out.at(-1).b = Math.max(out.at(-1).b, b);
      else out.push({ c, a, b });
    }
    return out;
  });
}

/** Memasangkan muka dinding yang berhadapan → potongan {c, t, a, b}. */
function pairFaces(faces) {
  const stops = [...new Set(faces.flatMap((f) => [f.a, f.b]))].sort((x, y) => x - y);
  const starts = [...faces].sort((x, y) => x.a - y.a);
  const pieces = [];
  let active = [];
  let next = 0;
  for (let i = 1; i < stops.length; i += 1) {
    const [from, to] = [stops[i - 1], stops[i]];
    active = active.filter((f) => f.b > from + 1e-6);
    while (next < starts.length && starts[next].a <= from + 1e-6) active.push(starts[next++]);
    if (to - from < 0.004) continue;
    const row = active.filter((f) => f.b >= to - 1e-6).sort((x, y) => x.c - y.c);
    for (let k = 0; k < row.length; k += 1) {
      const fits = (x, y) => x && y && y.c - x.c >= MIN_T && y.c - x.c <= MAX_T;
      let pair = null;
      if (fits(row[k], row[k + 1])) {
        pair = [row[k], row[k + 1]];
        k += 1;
      } else if (fits(row[k - 1], row[k])) pair = [row[k - 1], row[k]]; // garis tengah dipakai dua dinding yang berimpit
      if (pair) pieces.push({ c: (pair[0].c + pair[1].c) / 2, t: pair[1].c - pair[0].c, a: from, b: to });
    }
  }
  return pieces;
}

/** Menyambung potongan segaris & setebal sama. `strict`: hanya yang bersentuhan. */
function joinPieces(pieces, gap) {
  const lines = [];
  for (const piece of [...pieces].sort((x, y) => x.a - y.a)) {
    const line = lines.filter((l) => Math.abs(l.c - piece.c) < 0.03 && Math.abs(l.t - piece.t) < 0.035 && piece.a - l.b <= gap).sort((x, y) => Math.abs(x.c - piece.c) - Math.abs(y.c - piece.c))[0];
    if (!line) lines.push({ ...piece, parts: 1 });
    else {
      if (piece.b - piece.a > line.long) Object.assign(line, { c: piece.c, t: piece.t });
      line.b = Math.max(line.b, piece.b);
    }
    const own = line || lines.at(-1);
    own.long = Math.max(own.long || 0, piece.b - piece.a);
  }
  return lines;
}

/** Garis rangkap di badan dinding yang sama (plester, roster) tidak menjadi dinding kedua. */
function withoutOverlap(lines) {
  const kept = [];
  for (const line of [...lines].sort((x, y) => y.b - y.a - (x.b - x.a))) {
    let parts = [[line.a, line.b]];
    for (const k of kept) if (Math.abs(k.c - line.c) < 0.09) parts = parts.flatMap(([a, b]) => [[a, Math.min(b, k.a)], [Math.max(a, k.b), b]].filter(([x, y]) => y - x > 0.02));
    for (const [a, b] of parts) kept.push({ ...line, a, b });
  }
  return kept;
}

/** Busur di dalam path: runtun titik yang berjarak sama dari satu pusat. */
export function arcsOf(path) {
  const arcs = [];
  const center = (p, q, r) => {
    const d = 2 * (p[0] * (q[1] - r[1]) + q[0] * (r[1] - p[1]) + r[0] * (p[1] - q[1]));
    if (Math.abs(d) < 1e-7) return null;
    const [a, b, c] = [p, q, r].map((v) => v[0] * v[0] + v[1] * v[1]);
    return [(a * (q[1] - r[1]) + b * (r[1] - p[1]) + c * (p[1] - q[1])) / d, (a * (r[0] - q[0]) + b * (p[0] - r[0]) + c * (q[0] - p[0])) / d];
  };
  let i = 0;
  while (i + 2 < path.length) {
    const at = center(path[i], path[i + 1], path[i + 2]);
    const r = at ? dist(at, path[i]) : 0;
    if (!at || r < 0.35 || r > 1.7 || dist(path[i], path[i + 1]) > r * 0.8) {
      i += 1;
      continue;
    }
    let end = i + 2;
    while (end + 1 < path.length && Math.abs(dist(at, path[end + 1]) - r) < r * 0.02 && dist(path[end], path[end + 1]) < r * 0.8) end += 1;
    const chord = Math.min(1, dist(path[i], path[end]) / (2 * r));
    const sweep = (2 * Math.asin(chord) * 180) / Math.PI;
    if (sweep >= 55 && sweep <= 125) arcs.push({ hinge: at, ends: [path[i], path[end]], r });
    i = end;
  }
  return arcs;
}

/** Kelompok path yang bersentuhan (kotak batasnya berjarak ≤ gap). */
function clusterPaths(paths, gap) {
  const boxes = paths.map((p) => [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))]);
  const parent = paths.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a][0] - boxes[b][0]);
  order.forEach((i, k) => {
    for (let m = k + 1; m < order.length && boxes[order[m]][0] <= boxes[i][2] + gap; m += 1) {
      const j = order[m];
      if (boxes[j][1] <= boxes[i][3] + gap && boxes[i][1] <= boxes[j][3] + gap) parent[root(j)] = root(i);
    }
  });
  const out = new Map();
  paths.forEach((p, i) => out.set(root(i), [...(out.get(root(i)) || []), p]));
  return [...out.values()];
}

/**
 * @param {{ wall: number[][][], door: number[][][], window: number[][][] }} drawing path per peran, meter
 * @returns {{ walls: {p:number[], t:number}[], openings: {k:string, x:number, y:number, l:number, h:number, z:number}[] }}
 */
export function extractWalls({ wall = [], door = [], window = [] }) {
  const groups = directions(wall).map((g) => ({ u: g.u, pieces: joinPieces(pairFaces(mergeFaces(g.segs)), 0.02) }));
  const lengthByT = new Map();
  for (const g of groups) for (const p of g.pieces) lengthByT.set(p.t.toFixed(2), (lengthByT.get(p.t.toFixed(2)) || 0) + p.b - p.a);
  const usual = Number([...lengthByT.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 0.15);
  const groupAt = (u) => groups.find((g) => Math.abs(g.u[0] * u[1] - g.u[1] * u[0]) < 0.05);
  const openings = [];

  /** Titik berada di badan dinding yang tidak sejajar `skip`. */
  const inOtherWall = (p, skip) => groups.some((g) => g !== skip && g.pieces.some((w) => {
    const s = along(g.u, p);
    return Math.abs(offset(g.u, p) - w.c) <= w.t / 2 + 0.06 && s >= w.a - 0.1 && s <= w.b + 0.1;
  }));

  /* Jendela: garis sejajar dinding di badan dinding; tanpa dinding di dekatnya, kotak pipih. */
  for (const cluster of clusterPaths(window, 0.03)) {
    const segs = cluster.flatMap(segmentsOf);
    const spots = groups.map((g) => {
      const own = segs.filter(([p, q]) => Math.abs(offset(g.u, p) - offset(g.u, q)) < 0.012 && dist(p, q) > 0.05).map(([p, q]) => ({ c: offset(g.u, p), a: Math.min(along(g.u, p), along(g.u, q)), b: Math.max(along(g.u, p), along(g.u, q)) }));
      if (!own.length) return null;
      const all = cluster.flat();
      const cs = all.map((p) => offset(g.u, p));
      const box = { a: Math.min(...own.map((s) => s.a)), b: Math.max(...own.map((s) => s.b)), c0: Math.min(...cs), c1: Math.max(...cs) };
      const host = g.pieces.map((w) => {
        const inside = own.filter((s) => Math.abs(s.c - w.c) <= w.t / 2 + 0.03);
        if (!inside.length) return null;
        const a = Math.min(...inside.map((s) => s.a));
        const b = Math.max(...inside.map((s) => s.b));
        const gap = Math.max(0, w.a - b, a - w.b);
        return gap <= JOIN ? { group: g, a, b, c: w.c, t: w.t, gap } : null;
      }).filter(Boolean).sort((x, y) => x.gap - y.gap || y.b - y.a - (x.b - x.a))[0];
      if (host) return host;
      const depth = box.c1 - box.c0;
      return depth >= 0.03 && depth <= 0.45 && box.b - box.a > depth * 1.5 ? { group: g, a: box.a, b: box.b, c: (box.c0 + box.c1) / 2, t: depth >= MIN_T ? depth : usual } : null;
    }).filter((s) => s && s.b - s.a >= 0.3 && s.b - s.a <= 8).sort((x, y) => y.b - y.a - (x.b - x.a))[0];
    if (spots) openings.push({ k: 'jendela', ...spots });
  }

  /* Pintu: sisi tertutup busur = engsel → ujung busur yang segaris dinding tetapi tidak tertutup dinding. */
  const doors = [];
  for (const { hinge, ends, r } of door.flatMap(arcsOf)) {
    const best = ends.map((end) => {
      const u = [(end[0] - hinge[0]) / r, (end[1] - hinge[1]) / r];
      const group = groupAt(u);
      if (!group) return null;
      const c = (offset(group.u, hinge) + offset(group.u, end)) / 2;
      let [a, b] = [along(group.u, hinge), along(group.u, end)].sort((x, y) => x - y);
      const near = [...group.pieces, ...openings.filter((o) => o.k === 'jendela' && o.group === group)].filter((w) => Math.abs(w.c - c) <= w.t / 2 + 0.07);
      const covered = near.reduce((sum, w) => sum + Math.max(0, Math.min(b, w.b) - Math.max(a, w.a)), 0) / r;
      const left = near.filter((w) => Math.abs(w.b - a) <= 0.3).sort((x, y) => Math.abs(x.b - a) - Math.abs(y.b - a))[0];
      const right = near.filter((w) => Math.abs(w.a - b) <= 0.3).sort((x, y) => Math.abs(x.a - b) - Math.abs(y.a - b))[0];
      const score = (left ? 1 : 0) + (right ? 1 : 0)
        + (!left && inOtherWall(point(group.u, a, c), group) ? 0.6 : 0) + (!right && inOtherWall(point(group.u, b, c), group) ? 0.6 : 0) - covered * 3;
      // Lebar bukaan sampai tepi dinding (termasuk kusen), bukan hanya selebar daun.
      if (left && Math.abs(left.b - a) <= 0.13) a = left.b;
      if (right && Math.abs(right.a - b) <= 0.13) b = right.a;
      const host = left || right;
      return { group, a, b, c: host ? host.c : c, t: host ? host.t : usual, score };
    }).filter(Boolean).sort((x, y) => y.score - x.score)[0];
    if (best && best.score > 0.4) doors.push(best);
  }
  // Dua daun yang bertemu menjadi satu pintu; busur kembar tidak digandakan.
  for (const d of doors.sort((x, y) => x.a - y.a)) {
    const mate = openings.find((o) => o.k === 'pintu' && o.group === d.group && Math.abs(o.c - d.c) < 0.12 && d.a - o.b < 0.08);
    if (mate) mate.b = Math.max(mate.b, d.b);
    else openings.push({ k: 'pintu', ...d });
  }

  /* Dinding utuh = potongan + bukaan, disambung melewati kolom. */
  const walls = groups.flatMap((g) =>
    withoutOverlap(joinPieces([...g.pieces, ...openings.filter((o) => o.group === g).map(({ c, t, a, b }) => ({ c, t, a, b }))], JOIN))
      .filter((w) => w.b - w.a >= MIN_WALL)
      .map((w) => ({ ...w, u: g.u })));
  // Ujung dinding ditarik ke as dinding yang ditemuinya (sudut dan pertemuan T).
  const placed = walls.map((w) => {
    const end = (s) => {
      let best = null;
      for (const o of walls) {
        const cross = w.u[0] * o.u[1] - w.u[1] * o.u[0];
        if (o === w || Math.abs(cross) < 0.3) continue;
        // Titik potong kedua garis as, dalam jarak sepanjang w dan o.
        const base = point(o.u, 0, o.c);
        const from = point(w.u, 0, w.c);
        const at = ((base[0] - from[0]) * o.u[1] - (base[1] - from[1]) * o.u[0]) / cross;
        const so = along(o.u, point(w.u, at, w.c));
        const reach = o.t / 2 / Math.abs(cross) + 0.2;
        const d = Math.abs(at - s);
        if (d <= reach && so >= o.a - reach && so <= o.b + reach && (!best || d < best.d)) best = { at, d };
      }
      return best ? best.at : s;
    };
    const [a, b] = [end(w.a), end(w.b)];
    return { p: [...point(w.u, a, w.c), ...point(w.u, b, w.c)].map(cm), t: cm(w.t) };
  }).filter(({ p }) => Math.hypot(p[2] - p[0], p[3] - p[1]) >= 0.2);

  return {
    walls: placed,
    openings: openings.map(({ k, group, a, b, c }) => {
      const [x, y] = point(group.u, (a + b) / 2, c);
      return { k, x: cm(x), y: cm(y), l: cm(b - a), h: OPENING_TYPES[k].h, z: OPENING_TYPES[k].z };
    }),
  };
}

const CELL = 1.5;

/**
 * Denah-denah arsitektur dalam satu berkas: garis dinding/pintu/jendela yang berkelompok. Urutan: denah berpintu dari yang
 * terkecil (satu unit) lebih dulu, lalu gambar tanpa pintu (potongan, denah kavling). Gambar yang sama persis disatukan.
 */
export function findWallPlans(backdrop, { limit = 12 } = {}) {
  const paths = backdrop.filter((b) => b.role === 'dinding' || b.role === 'pintu' || b.role === 'jendela');
  const cells = new Map();
  paths.forEach((path, index) => segmentsOf(path.p).forEach(([p, q]) => {
    const steps = Math.min(2000, Math.max(1, Math.ceil(dist(p, q))));
    for (let k = 0; k <= steps; k += 1) {
      const cx = Math.floor((p[0] + ((q[0] - p[0]) * k) / steps) / CELL);
      const cy = Math.floor((p[1] + ((q[1] - p[1]) * k) / steps) / CELL);
      const key = `${cx},${cy}`;
      const cell = cells.get(key) || { cx, cy, items: new Set() };
      cell.items.add(index);
      cells.set(key, cell);
    }
  }));
  const seen = new Set();
  const plans = [];
  for (const start of cells.keys()) {
    if (seen.has(start)) continue;
    seen.add(start);
    const stack = [start];
    const items = new Set();
    while (stack.length) {
      const cell = cells.get(stack.pop());
      cell.items.forEach((i) => items.add(i));
      for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
        const key = `${cell.cx + dx},${cell.cy + dy}`;
        if (cells.has(key) && !seen.has(key)) {
          seen.add(key);
          stack.push(key);
        }
      }
    }
    const own = [...items].map((i) => paths[i]);
    const wall = own.filter((b) => b.role === 'dinding').map((b) => b.p);
    if (wall.length < 2) continue;
    const { walls, openings } = extractWalls({ wall, door: own.filter((b) => b.role === 'pintu').map((b) => b.p), window: own.filter((b) => b.role === 'jendela').map((b) => b.p) });
    const length = walls.reduce((sum, { p }) => sum + Math.hypot(p[2] - p[0], p[3] - p[1]), 0);
    if (walls.length < 2 || length < 4) continue;
    const box = walls.reduce((b, { p }) => [Math.min(b[0], p[0], p[2]), Math.min(b[1], p[1], p[3]), Math.max(b[2], p[0], p[2]), Math.max(b[3], p[1], p[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const doors = openings.filter((o) => o.k === 'pintu').length;
    const sign = [walls.length, openings.length, doors, Math.round(length * 5), Math.round((box[2] - box[0]) * 10), Math.round((box[3] - box[1]) * 10)].join();
    plans.push({ symbols: [], lines: [], groups: ['dinding'], box, walls, openings, doors, length, sign, copies: 1 });
  }
  const area = ({ box }) => (box[2] - box[0]) * (box[3] - box[1]);
  const rank = (plan) => (plan.doors >= 2 ? 0 : plan.doors ? 1 : plan.openings.length ? 2 : 3);
  plans.sort((a, b) => rank(a) - rank(b) || (rank(a) < 2 ? area(a) - area(b) : b.length - a.length));
  const unique = [];
  for (const plan of plans) {
    const same = unique.find((p) => p.sign === plan.sign);
    if (same) same.copies += 1;
    else unique.push(plan);
  }
  return Object.assign(unique.slice(0, limit), { all: plans });
}

/** Dinding untuk denah MEP di kotak `box`: denah arsitektur yang bertumpuk dengannya. */
export function wallsAround(wallPlans, box) {
  const overlap = ({ box: b }) => Math.max(0, Math.min(b[2], box[2]) - Math.max(b[0], box[0])) * Math.max(0, Math.min(b[3], box[3]) - Math.max(b[1], box[1]));
  const best = (wallPlans.all || wallPlans).map((plan) => ({ plan, size: overlap(plan) })).filter((hit) => hit.size > 0).sort((a, b) => b.size - a.size)[0];
  return best ? { walls: best.plan.walls, openings: best.plan.openings } : { walls: [], openings: [] };
}
