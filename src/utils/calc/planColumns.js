/**
 * Kolom di denah (murni, meter): untuk cor kolom, footplat, dan tulangan kolom.
 *
 *  layout.co: [{ i, x, y, w, d, a? (derajat), nk?:1 (tidak dihitung di kolom), nf?:1 (tanpa footplat) }]
 */
import { overlapOn, project } from './planWalls.js';

export const MAX_COLUMNS = 600;
export const COLUMN_USES = Object.freeze({ kolom: 'nk', footplat: 'nf' });
const MIN_SIDE = 0.08;
const MAX_SIDE = 1.2;
const cm = (value) => Math.round(value * 100) / 100 + 0;
const finite = Number.isFinite;
const side = (value) => Math.min(3, Math.max(0.05, cm(value)));
let sequence = 0;
const newId = () => `k${Date.now().toString(36)}${(sequence++ % 46656).toString(36).padStart(3, '0')}`;

export function normalizeColumns(raw) {
  return {
    co: (Array.isArray(raw.co) ? raw.co : [])
      .filter((c) => c?.i && [c.x, c.y, c.w, c.d].every(finite) && c.w > 0 && c.d > 0)
      .slice(0, MAX_COLUMNS)
      .map((c) => ({
        i: String(c.i),
        x: cm(c.x),
        y: cm(c.y),
        w: side(c.w),
        d: side(c.d),
        ...(finite(c.a) && c.a ? { a: Math.round(c.a) } : {}),
        ...(c.nk ? { nk: 1 } : {}),
        ...(c.nf ? { nf: 1 } : {}),
      })),
  };
}

/* ------------------------------------------------------------------ dari gambar CAD */

const edgesOf = (path) => path.slice(1).map(([x, y], k) => {
  const [dx, dy] = [x - path[k][0], y - path[k][1]];
  const len = Math.hypot(dx, dy);
  return { len, ux: dx / len, uy: dy / len };
}).filter((e) => e.len > 0.001);

/**
 * Arah sisi terpanjang yang punya sisi siku. Arsiran kolom sering tersimpan sebagai segitiga: segitiga siku memuat
 * dua sisi kolomnya, sedangkan segitiga lain (potongan arsir) bukan kolom → null.
 */
function directionOf(path) {
  const edges = edgesOf(path).sort((a, b) => b.len - a.len);
  const square = edges.find((e) => edges.some((o) => Math.abs(e.ux * o.ux + e.uy * o.uy) < 0.03));
  return square || (edges.length > 3 ? edges[0] : null);
}

/** Persegi pembungkus searah `direction`; null bila bukan ukuran kolom. */
function boxOf(points, direction) {
  if (!direction) return null;
  let { ux, uy } = direction;
  if (Math.abs(uy) < 0.012 || Math.abs(ux) < 0.012) [ux, uy] = [1, 0];
  const s = points.map(([x, y]) => x * ux + y * uy);
  const t = points.map(([x, y]) => y * ux - x * uy);
  const [s0, s1, t0, t1] = [Math.min(...s), Math.max(...s), Math.min(...t), Math.max(...t)];
  const [w, d] = [s1 - s0, t1 - t0];
  if (Math.min(w, d) < MIN_SIDE || Math.max(w, d) > MAX_SIDE) return null;
  const [sm, tm] = [(s0 + s1) / 2, (t0 + t1) / 2];
  const a = ((Math.round((Math.atan2(uy, ux) * 180) / Math.PI) % 180) + 180) % 180;
  return { x: sm * ux - tm * uy, y: sm * uy + tm * ux, w: cm(w), d: cm(d), ...(a ? { a } : {}) };
}

/** Garis layer kolom → kolom. Satu polyline = satu kolom; garis lepas digabung lewat ujung yang bertemu. */
export function columnsFromPaths(paths) {
  const whole = paths.filter((p) => p.length >= 4).map((p) => boxOf(p, directionOf(p)));
  const loose = paths.filter((p) => p.length < 4).slice(0, 2000);
  const root = loose.map((_, i) => i);
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  const ends = new Map();
  loose.forEach((path, i) => path.forEach(([x, y]) => {
    const key = `${Math.round(x * 100)},${Math.round(y * 100)}`;
    if (ends.has(key)) root[find(i)] = find(ends.get(key));
    else ends.set(key, i);
  }));
  const clusters = new Map();
  loose.forEach((path, i) => clusters.set(find(i), [...(clusters.get(find(i)) || []), path]));
  const joined = [...clusters.values()].filter((group) => group.length >= 3).map((group) => boxOf(group.flat(), group.flatMap(edgesOf).sort((a, b) => b.len - a.len)[0]));
  // Garis tepi, arsiran, dan salinan yang bertumpuk = satu kolom.
  const out = [];
  for (const column of [...whole, ...joined]) {
    if (column && !out.some((c) => Math.hypot(c.x - column.x, c.y - column.y) < Math.max(0.05, Math.min(c.w, c.d, column.w, column.d) / 2))) out.push({ i: newId(), ...column });
  }
  return out.slice(0, MAX_COLUMNS);
}

/* ------------------------------------------------------------------ menyunting */

const near = (layout, x, y, reach) => layout.co.some((c) => Math.hypot(c.x - x, c.y - y) < reach);

/** Kolom baru seukuran tebal dinding denah; tidak ditumpuk di atas kolom yang ada. */
export function addColumn(layout, x, y, id = newId()) {
  if (near(layout, x, y, 0.1) || layout.co.length >= MAX_COLUMNS) return layout;
  return { ...layout, co: [...layout.co, { i: id, x: cm(x), y: cm(y), w: layout.wt, d: layout.wt }] };
}
export const removeColumn = (layout, id) => ({ ...layout, co: layout.co.filter((c) => c.i !== id) });
export function updateColumns(layout, ids, patch) {
  const set = new Set(ids);
  return {
    ...layout,
    co: layout.co.map((c) => {
      if (!set.has(c.i)) return c;
      const next = { ...c, ...patch };
      for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
      return next;
    }),
  };
}
export const countColumns = (layout, use, ids, on) => updateColumns(layout, ids, { [COLUMN_USES[use]]: on ? undefined : 1 });

/** Tempat kolom yang lazim: sudut, pertemuan, persilangan, dan ujung bebas dinding; sambungan segaris dilewati. */
export function wallJunctions(layout) {
  const out = [];
  const add = (x, y) => {
    if (!out.some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.2)) out.push([cm(x), cm(y)]);
  };
  const { wl } = layout;
  for (const wall of wl) for (const [x, y] of [[wall.p[0], wall.p[1]], [wall.p[2], wall.p[3]]]) {
    const { ux, uy } = project(wall, 0, 0);
    const met = wl.filter((other) => {
      if (other === wall) return false;
      const hit = project(other, x, y);
      return Math.abs(hit.d) < 0.08 && hit.s > -0.08 && hit.s < hit.len + 0.08;
    });
    const straight = met.length > 0 && met.every((other) => {
      const dir = project(other, 0, 0);
      return Math.abs(ux * dir.uy - uy * dir.ux) < 0.1;
    });
    if (!straight) add(x, y);
  }
  wl.forEach((a, i) => wl.slice(i + 1).forEach((b) => {
    if (overlapOn(a.p, b, 0.06)) return;
    const [p, q] = [project(b, a.p[0], a.p[1]), project(b, a.p[2], a.p[3])];
    if (p.d * q.d >= 0) return;
    const f = p.d / (p.d - q.d);
    const s = p.s + f * (q.s - p.s);
    if (s > 0 && s < p.len) add(a.p[0] + f * (a.p[2] - a.p[0]), a.p[1] + f * (a.p[3] - a.p[1]));
  }));
  return out;
}
export const addColumnsAtJunctions = (layout) => wallJunctions(layout).reduce((next, [x, y]) => (near(next, x, y, 0.25) ? next : addColumn(next, x, y)), layout);

/* ------------------------------------------------------------------ hitungan */

/** Kolom per ukuran (15 × 20 sama dengan 20 × 15) dan jumlah yang dihitung untuk `use`: 'kolom' | 'footplat'. */
export function columnResult(layout, use) {
  const skip = COLUMN_USES[use];
  const groups = new Map();
  for (const c of layout.co) {
    const [w, d] = [Math.min(c.w, c.d), Math.max(c.w, c.d)];
    const key = `${w}x${d}`;
    const group = groups.get(key) || { key, w, d, ids: [], count: 0 };
    group.ids.push(c.i);
    if (!c[skip]) group.count += 1;
    groups.set(key, group);
  }
  const rows = [...groups.values()].sort((a, b) => b.w * b.d - a.w * a.d);
  return { columns: layout.co.map((c) => ({ ...c, counted: !c[skip] })), groups: rows, total: layout.co.length, count: rows.reduce((sum, g) => sum + g.count, 0) };
}
