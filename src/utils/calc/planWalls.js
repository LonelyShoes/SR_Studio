/**
 * Dinding & bukaan pada denah bersama (murni). Satuan meter, koordinat denah sama dengan `mepLayout.js`.
 *
 *  layout.wl: [{ i, p:[x1,y1,x2,y2] (garis as), t (tebal), h? (tinggi khusus), n?:1 (tidak dihitung), x?:1 (dari CAD) }]
 *  layout.op: [{ i, k: 'pintu'|'jendela'|'lubang', x, y (tengah bukaan), l (lebar), h (tinggi), z (ambang bawah) }]
 *  layout.wh / layout.wt: tinggi & tebal bawaan.
 *
 * Bukaan tidak menyimpan id dinding: ia menempel ke dinding terdekat, sehingga tetap benar setelah dinding diedit.
 */

export const MAX_WALLS = 800;
export const MAX_OPENINGS = 400;
export const OPENING_TYPES = Object.freeze({
  pintu: { name: 'Pintu', short: 'P', color: '#b45309', l: 0.9, h: 2.1, z: 0 },
  jendela: { name: 'Jendela', short: 'J', color: '#0369a1', l: 1.2, h: 1.2, z: 0.9 },
  lubang: { name: 'Bukaan tanpa daun', short: 'B', color: '#57534e', l: 0.9, h: 2.1, z: 0 },
});

const TOL = 0.03;
const cm = (value) => Math.round(value * 100) / 100 + 0; // + 0: tanpa −0
const finite = Number.isFinite;
const list = (value) => (Array.isArray(value) ? value : []);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
let sequence = 0;
const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(sequence++ % 46656).toString(36).padStart(3, '0')}`;

export const wallLength = ({ p }) => Math.hypot(p[2] - p[0], p[3] - p[1]);
export const wallHeight = (layout, wall) => wall.h ?? layout.wh;

/** Proyeksi titik ke garis as: s = jarak dari ujung awal, d = jarak tegak lurus (bertanda), len = panjang. */
export function project({ p }, x, y) {
  const len = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1e-9;
  const ux = (p[2] - p[0]) / len;
  const uy = (p[3] - p[1]) / len;
  return { s: (x - p[0]) * ux + (y - p[1]) * uy, d: (y - p[1]) * ux - (x - p[0]) * uy, len, ux, uy };
}

/** Bagian denah tersimpan → aman dihitung. Ruang lama (sebelum ada dinding) diberi dinding sekali. */
export function normalizeWalls(raw, rooms) {
  const wl = list(raw.wl)
    .filter((w) => w?.i && Array.isArray(w.p) && w.p.length === 4 && w.p.every(finite) && wallLength(w) >= 0.05)
    .slice(0, MAX_WALLS)
    .map((w) => ({
      i: String(w.i),
      p: w.p.map(cm),
      t: finite(w.t) ? clamp(cm(w.t), 0.03, 1) : 0.15,
      ...(finite(w.h) ? { h: clamp(cm(w.h), 0.1, 20) } : {}),
      ...(w.n ? { n: 1 } : {}),
      ...(w.nb ? { nb: 1 } : {}),
      ...(w.ns ? { ns: 1 } : {}),
      ...(w.nr ? { nr: 1 } : {}),
      ...(w.x ? { x: 1 } : {}),
    }));
  const op = list(raw.op)
    .filter((o) => o?.i && OPENING_TYPES[o.k] && finite(o.x) && finite(o.y) && o.l > 0 && o.h > 0)
    .slice(0, MAX_OPENINGS)
    .map((o) => ({ i: String(o.i), k: o.k, x: cm(o.x), y: cm(o.y), l: cm(o.l), h: cm(o.h), z: finite(o.z) ? Math.max(0, cm(o.z)) : 0 }));
  let out = {
    wh: finite(raw.wh) ? clamp(cm(raw.wh), 0.5, 20) : 3,
    wt: finite(raw.wt) ? clamp(cm(raw.wt), 0.05, 1) : 0.15,
    wl,
    op,
    rooms,
  };
  for (const room of rooms) if (!room.nw) out = withRoomWalls(out, room);
  return { ...out, rooms: rooms.map((room) => ({ ...room, nw: 1 })) };
}

/* ------------------------------------------------------------------ ruang */

const roomEdges = ({ x, y, w, d }) => [[x, y, x + w, y], [x + w, y, x + w, y + d], [x + w, y + d, x, y + d], [x, y + d, x, y]];
/** Rentang ruas `seg` (dalam jarak dari ujung awalnya) yang berimpit dengan dinding `wall`; null bila tidak segaris. */
export function overlapOn(seg, wall, tol = 0.05) {
  const a = project({ p: seg }, wall.p[0], wall.p[1]);
  const b = project({ p: seg }, wall.p[2], wall.p[3]);
  if (Math.abs(a.d) > tol || Math.abs(b.d) > tol) return null;
  const range = [Math.max(0, Math.min(a.s, b.s)), Math.min(a.len, Math.max(a.s, b.s))];
  return range[1] - range[0] > 0.02 ? range : null;
}
/** Bagian [0, len] yang belum tertutup `ranges`. */
function uncovered(len, ranges) {
  const out = [];
  let at = 0;
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (from - at > 0.05) out.push([at, from]);
    at = Math.max(at, to);
  }
  if (len - at > 0.05) out.push([at, len]);
  return out;
}

/** Menambahkan dinding di sekeliling ruang; sisi yang sudah berdinding (ruang sebelah) tidak digandakan. */
function withRoomWalls(layout, room) {
  const wl = [...layout.wl];
  roomEdges(room).forEach((seg, side) => {
    const len = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
    const ux = (seg[2] - seg[0]) / len;
    const uy = (seg[3] - seg[1]) / len;
    uncovered(len, layout.wl.map((w) => overlapOn(seg, w)).filter(Boolean)).forEach(([from, to], part) => {
      wl.push({ i: `${room.i}-${side}${part ? `.${part}` : ''}`, p: [seg[0] + ux * from, seg[1] + uy * from, seg[0] + ux * to, seg[1] + uy * to].map(cm), t: layout.wt });
    });
  });
  return { ...layout, wl };
}

export const addRoom = (layout, room) => ({ ...withRoomWalls(layout, room), rooms: [...layout.rooms, { ...room, nw: 1 }] });

/** Menghapus ruang beserta dinding di sisinya, kecuali yang masih dipakai ruang lain atau dinding panjang dari CAD. */
export function removeRoom(layout, id) {
  const room = layout.rooms.find((r) => r.i === id);
  if (!room) return layout;
  const rooms = layout.rooms.filter((r) => r.i !== id);
  const covers = (r, wall) => roomEdges(r).some((seg) => {
    const range = overlapOn(seg, wall);
    return range && range[1] - range[0] >= wallLength(wall) - 0.06;
  });
  const touches = (r, wall) => roomEdges(r).some((seg) => overlapOn(seg, wall));
  const gone = layout.wl.filter((w) => covers(room, w) && !rooms.some((r) => touches(r, w)));
  return dropWalls({ ...layout, rooms }, new Set(gone.map((w) => w.i)));
}

/** Mengubah ukuran/letak ruang; dinding di sisi yang bergeser ikut. */
export function updateRoom(layout, id, patch) {
  const room = layout.rooms.find((r) => r.i === id);
  if (!room) return layout;
  const next = { ...room, ...patch };
  const map = (from, to) => (v, inside) => (inside ? from.reduce((out, edge, k) => (Math.abs(v - edge) < TOL ? to[k] : out), v) : v);
  const mapX = map([room.x, room.x + room.w], [next.x, next.x + next.w]);
  const mapY = map([room.y, room.y + room.d], [next.y, next.y + next.d]);
  const move = (x, y) => {
    const inside = x > room.x - TOL && x < room.x + room.w + TOL && y > room.y - TOL && y < room.y + room.d + TOL;
    return [mapX(x, inside), mapY(y, inside)].map(cm);
  };
  return {
    ...layout,
    rooms: layout.rooms.map((r) => (r.i === id ? next : r)),
    wl: layout.wl.map((w) => ({ ...w, p: [...move(w.p[0], w.p[1]), ...move(w.p[2], w.p[3])] })).filter((w) => wallLength(w) >= 0.05),
    op: layout.op.map((o) => {
      const [x, y] = move(o.x, o.y);
      return { ...o, x, y };
    }),
    bl: (layout.bl || []).map((b) => ({ ...b, p: [...move(b.p[0], b.p[1]), ...move(b.p[2], b.p[3])] })),
    co: (layout.co || []).map((c) => {
      const [x, y] = move(c.x, c.y);
      return { ...c, x, y };
    }),
  };
}

/* ------------------------------------------------------------------ dinding */

export function addWallPath(layout, path) {
  const added = path.slice(1).map((to, k) => ({ i: newId('w'), p: [...path[k], ...to].map(cm), t: layout.wt })).filter((w) => wallLength(w) >= 0.1);
  return { ...layout, wl: [...layout.wl, ...added].slice(0, MAX_WALLS) };
}
export const updateWall = (layout, id, patch) => ({
  ...layout,
  wl: layout.wl.map((w) => {
    if (w.i !== id) return w;
    const next = { ...w, ...patch };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    return next;
  }),
});

function dropWalls(layout, ids) {
  const hosted = new Set(layout.op.filter((o) => ids.has(hostOf(layout, o)?.wall.i)).map((o) => o.i));
  return { ...layout, wl: layout.wl.filter((w) => !ids.has(w.i)), op: layout.op.filter((o) => !hosted.has(o.i)) };
}
/** Menghapus dinding beserta bukaannya. */
export const removeWall = (layout, id) => dropWalls(layout, new Set([id]));

/** Mengubah panjang dengan memindahkan ujung kedua. */
export function setWallLength(layout, id, length) {
  const wall = layout.wl.find((w) => w.i === id);
  if (!wall || !(length > 0.05)) return layout;
  const { len, ux, uy } = project(wall, 0, 0);
  if (!len) return layout;
  return updateWall(layout, id, { p: [wall.p[0], wall.p[1], cm(wall.p[0] + ux * length), cm(wall.p[1] + uy * length)], x: undefined });
}

/** Ujung dinding (0/1) dipindah; menempel ke ujung/garis dinding lain yang dekat, atau diluruskan. */
export function moveWallEnd(layout, id, end, x, y, reach = 0.2) {
  const wall = layout.wl.find((w) => w.i === id);
  if (!wall) return layout;
  const other = end ? [wall.p[0], wall.p[1]] : [wall.p[2], wall.p[3]];
  const to = snapWallPoint({ ...layout, wl: layout.wl.filter((w) => w.i !== id) }, x, y, other, reach);
  const next = end ? [...other, ...to] : [...to, ...other];
  return wallLength({ p: next }) < 0.1 ? layout : updateWall(layout, id, { p: next, x: undefined });
}

/** Titik gambar dinding: menempel ujung dinding, lalu garis dinding, lalu kelipatan 5 cm (lurus terhadap `from`). */
export function snapWallPoint(layout, x, y, from = null, reach = 0.2) {
  let best = null;
  for (const { p } of layout.wl) for (const at of [[p[0], p[1]], [p[2], p[3]]]) {
    const d = Math.hypot(at[0] - x, at[1] - y);
    if (d <= reach && (!best || d < best.d)) best = { d, at };
  }
  if (best) return best.at;
  const round = (v) => cm(Math.round(v * 20) / 20);
  let to = [round(x), round(y)];
  const angled = from && Math.min(Math.abs(x - from[0]), Math.abs(y - from[1])) > Math.max(0.15, Math.hypot(x - from[0], y - from[1]) * 0.12);
  if (from && !angled) to = Math.abs(x - from[0]) >= Math.abs(y - from[1]) ? [to[0], from[1]] : [from[0], to[1]];
  for (const wall of layout.wl) {
    const hit = project(wall, to[0], to[1]);
    if (hit.s < -0.02 || hit.s > hit.len + 0.02 || Math.abs(hit.d) > reach) continue;
    const straight = from && !angled;
    // Garis lurus tetap lurus: hanya menempel bila dinding tujuan tegak lurus arah gambar.
    const horizontal = straight && Math.abs(to[1] - from[1]) < 1e-9;
    if (!straight || Math.abs(horizontal ? hit.ux : hit.uy) < 0.02) return [cm(to[0] + hit.uy * hit.d), cm(to[1] - hit.ux * hit.d)];
  }
  return to;
}

/**
 * Menggeser dinding tegak lurus arahnya. Yang menempel ikut: ujung dinding lain, sisi ruang, bukaan, serta titik MEP
 * (lewat `movePoint` dari mepLayout supaya jalurnya tetap tersambung).
 */
export function moveWall(layout, id, dx, dy, movePoint) {
  const wall = layout.wl.find((w) => w.i === id);
  if (!wall) return layout;
  const { ux, uy } = project(wall, 0, 0);
  const shift = -uy * dx + ux * dy;
  const mx = cm(-uy * shift);
  const my = cm(ux * shift);
  if (!mx && !my) return layout;
  const on = (x, y, reach = TOL) => {
    const hit = project(wall, x, y);
    return Math.abs(hit.d) <= reach && hit.s >= -TOL && hit.s <= hit.len + TOL;
  };
  const point = (x, y) => (on(x, y) ? [cm(x + mx), cm(y + my)] : [x, y]);
  const hosted = new Set(layout.op.filter((o) => hostOf(layout, o)?.wall.i === id).map((o) => o.i));
  const next = {
    ...layout,
    wl: layout.wl.map((w) => {
      if (w.i === id) {
        const { x: _x, ...rest } = w;
        return { ...rest, p: [w.p[0] + mx, w.p[1] + my, w.p[2] + mx, w.p[3] + my].map(cm) };
      }
      const p = [...point(w.p[0], w.p[1]), ...point(w.p[2], w.p[3])];
      return p.every((v, k) => v === w.p[k]) ? w : { ...w, p };
    }).filter((w) => wallLength(w) >= 0.05),
    op: layout.op.map((o) => (hosted.has(o.i) ? { ...o, x: cm(o.x + mx), y: cm(o.y + my) } : o)),
    bl: (layout.bl || []).map((b) => ({ ...b, p: [...point(b.p[0], b.p[1]), ...point(b.p[2], b.p[3])] })),
    co: (layout.co || []).map((c) => (on(c.x, c.y, wall.t / 2 + 0.02) ? { ...c, x: cm(c.x + mx), y: cm(c.y + my) } : c)),
    rooms: layout.rooms.map((r) => {
      const [x1, y1, x2, y2] = [r.x, r.y, r.x + r.w, r.y + r.d];
      const edge = (seg) => overlapOn(seg, wall, TOL);
      const out = [
        edge([x1, y1, x1, y2]) ? x1 + mx : x1,
        edge([x1, y1, x2, y1]) ? y1 + my : y1,
        edge([x2, y1, x2, y2]) ? x2 + mx : x2,
        edge([x1, y2, x2, y2]) ? y2 + my : y2,
      ];
      return out[2] - out[0] < 0.1 || out[3] - out[1] < 0.1 ? r : { ...r, x: cm(out[0]), y: cm(out[1]), w: cm(out[2] - out[0]), d: cm(out[3] - out[1]) };
    }),
  };
  if (!movePoint) return next;
  return layout.pts.filter((p) => on(p.x, p.y, wall.t / 2 + 0.06)).reduce((out, p) => movePoint(out, p.i, cm(p.x + mx), cm(p.y + my)), next);
}

/* ------------------------------------------------------------------ bukaan */

/** Dinding tempat bukaan menempel: terdekat dan rentangnya mencakup titik tengah bukaan. */
export function hostOf(layout, { x, y }, reach = 0.25) {
  let best = null;
  for (const wall of layout.wl) {
    const hit = project(wall, x, y);
    const d = Math.abs(hit.d);
    if (d > Math.max(reach, wall.t / 2 + 0.05) || hit.s < 0 || hit.s > hit.len) continue;
    if (!best || d < best.d) best = { wall, ...hit, d };
  }
  return best;
}

/** Letak bukaan selebar `l` di dinding terdekat, tidak melewati ujung dinding; null bila tidak ada dinding di dekatnya. */
export function openingSpot(layout, x, y, l, reach = 0.6) {
  let best = null;
  for (const wall of layout.wl) {
    const hit = project(wall, x, y);
    const s = clamp(hit.s, 0, hit.len);
    const d = Math.hypot(hit.s - s, hit.d);
    if (d <= reach && (!best || d < best.d)) best = { wall, ...hit, s, d };
  }
  if (!best) return null;
  const half = Math.min(l, best.len) / 2;
  const s = clamp(Math.round(best.s * 20) / 20, half, best.len - half);
  return { x: cm(best.wall.p[0] + best.ux * s), y: cm(best.wall.p[1] + best.uy * s), l: cm(Math.min(l, best.len)) };
}

export function addOpening(layout, kind, x, y, id = newId('o')) {
  const { l, h, z } = OPENING_TYPES[kind];
  const spot = openingSpot(layout, x, y, l);
  return spot && layout.op.length < MAX_OPENINGS ? { ...layout, op: [...layout.op, { i: id, k: kind, ...spot, h, z }] } : layout;
}
export function moveOpening(layout, id, x, y) {
  const opening = layout.op.find((o) => o.i === id);
  const spot = opening && openingSpot(layout, x, y, opening.l, 3);
  return spot ? updateOpening(layout, id, { x: spot.x, y: spot.y }) : layout;
}
export const updateOpening = (layout, id, patch) => ({ ...layout, op: layout.op.map((o) => (o.i === id ? { ...o, ...patch } : o)) });
export const removeOpening = (layout, id) => ({ ...layout, op: layout.op.filter((o) => o.i !== id) });

/** Bukaan sejenis & selebar sama dikelompokkan, supaya tingginya (tidak ada di denah) cukup diisi sekali per tipe. */
export function openingGroups(layout) {
  const groups = new Map();
  for (const o of layout.op) {
    const key = `${o.k}|${o.l.toFixed(2)}|${o.h}|${o.z}`;
    const group = groups.get(key) || { key, k: o.k, l: o.l, h: o.h, z: o.z, ids: [] };
    group.ids.push(o.i);
    groups.set(key, group);
  }
  const order = Object.keys(OPENING_TYPES);
  return [...groups.values()].sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k) || b.l - a.l || b.ids.length - a.ids.length);
}

/* ------------------------------------------------------------------ hitungan */

/**
 * Panjang bersih tiap dinding: garis as, dikurangi bagian yang sudah termasuk badan dinding lain — dinding sekat dihitung
 * sampai muka dinding yang ditumpunya, dan persilangan dihitung sekali. Sudut (dua ujung bertemu) tetap as ke as.
 * `width`: lebar yang memotong pertemuan bila bukan tebal dindingnya (pondasi, sloof).
 */
export function netLengths(walls, width = null) {
  const lengths = new Map(walls.map((w) => [w.i, wallLength(w)]));
  const cut = (id, by) => lengths.set(id, Math.max(0, lengths.get(id) - by));
  walls.forEach((a, i) => walls.forEach((b, j) => {
    if (i === j) return;
    const ends = [[a.p[0], a.p[1]], [a.p[2], a.p[3]]].map(([x, y]) => project(b, x, y));
    const dirA = project(a, 0, 0);
    const sin = Math.abs(dirA.ux * ends[0].uy - dirA.uy * ends[0].ux);
    if (sin < 0.3) return;
    const inner = ({ s, len }) => s > b.t / 2 + 0.02 && s < len - b.t / 2 - 0.02;
    let teed = false;
    for (const end of ends) {
      if (Math.abs(end.d) > TOL || !inner(end)) continue;
      teed = true;
      cut(a.i, Math.min((width ?? b.t) / 2, wallLength(a)) / sin);
    }
    // Bersilangan: kedua dinding menerus melewati yang lain; dikurangi sekali, dari dinding kedua.
    if (teed || j > i || ends[0].d * ends[1].d >= 0 || Math.min(Math.abs(ends[0].d), Math.abs(ends[1].d)) <= b.t / 2 + 0.02) return;
    const f = ends[0].d / (ends[0].d - ends[1].d);
    if (inner({ s: ends[0].s + f * (ends[1].s - ends[0].s), len: ends[0].len })) cut(a.i, (width ?? b.t) / sin);
  }));
  return lengths;
}

/** Luas dinding dari denah: kotor, bukaan, bersih, rincian per dinding dan per tebal, serta peringatan. */
export function wallResult(layout) {
  const counted = layout.wl.filter((w) => !w.n);
  const lengths = netLengths(counted);
  const rows = new Map(counted.map((w) => [w.i, { id: w.i, t: w.t, length: lengths.get(w.i), h: wallHeight(layout, w), gross: lengths.get(w.i) * wallHeight(layout, w), openings: 0, count: 0 }]));
  const loose = [];
  const tall = [];
  const openings = { pintu: 0, jendela: 0, lubang: 0 };
  for (const o of layout.op) {
    const host = hostOf(layout, o);
    if (!host) {
      loose.push(o.i);
      continue;
    }
    const row = rows.get(host.wall.i);
    if (!row) continue;
    if (o.z + o.h > row.h + 0.005) tall.push(o.i);
    row.openings += Math.min(o.l, host.len) * Math.max(0, Math.min(o.h, row.h - o.z));
    row.count += 1;
    openings[o.k] += 1;
  }
  const items = [...rows.values()].map((row) => ({ ...row, net: Math.max(0, row.gross - row.openings) }));
  const sum = (key, from = items) => from.reduce((total, row) => total + row[key], 0);
  const thickness = [...new Set(items.map((row) => row.t))].sort((a, b) => a - b).map((t) => {
    const own = items.filter((row) => row.t === t);
    return { t, length: sum('length', own), net: sum('net', own) };
  });

  const warnings = [];
  const stacked = counted.filter((a, i) => counted.some((b, j) => {
    if (j >= i) return false;
    const range = overlapOn(a.p, b, 0.06);
    return range && range[1] - range[0] > 0.2;
  }));
  if (stacked.length) warnings.push({ text: `${stacked.length} dinding bertumpuk dengan dinding lain sehingga terhitung dua kali.`, kind: 'wall', id: stacked[0].i });
  if (loose.length) warnings.push({ text: `${loose.length} bukaan tidak menempel ke dinding dan belum dipotong.`, kind: 'opening', id: loose[0] });
  if (tall.length) warnings.push({ text: `${tall.length} bukaan lebih tinggi dari dindingnya; dipotong setinggi dinding.`, kind: 'opening', id: tall[0] });
  const over = items.find((row) => row.openings > row.gross + 0.01);
  if (over) warnings.push({ text: 'Bukaan di satu dinding melebihi luas dinding itu.', kind: 'wall', id: over.id });

  return {
    items,
    thickness,
    warnings,
    openings,
    skipped: layout.wl.length - counted.length,
    length: sum('length'),
    gross: +sum('gross').toFixed(4),
    opening: +Math.min(sum('openings'), sum('gross')).toFixed(4),
    net: +sum('net').toFixed(4),
  };
}

/** Bidang dinding di sekitar bukaannya, untuk tampilan 3D: kotak [s0, s1, z0, z1] sepanjang garis as. */
export function wallPanels(layout, wall) {
  const len = wallLength(wall);
  const h = wallHeight(layout, wall);
  const holes = layout.op.filter((o) => hostOf(layout, o)?.wall.i === wall.i).map((o) => {
    const { s } = project(wall, o.x, o.y);
    return { from: clamp(s - o.l / 2, 0, len), to: clamp(s + o.l / 2, 0, len), z0: Math.min(o.z, h), z1: Math.min(o.z + o.h, h) };
  });
  const stops = [...new Set([0, len, ...holes.flatMap((hole) => [hole.from, hole.to])])].sort((a, b) => a - b);
  const panels = [];
  for (let k = 1; k < stops.length; k += 1) {
    const [from, to] = [stops[k - 1], stops[k]];
    if (to - from < 0.005) continue;
    let z = 0;
    for (const hole of holes.filter((o) => o.from < to - 0.002 && o.to > from + 0.002).sort((a, b) => a.z0 - b.z0)) {
      if (hole.z0 - z > 0.005) panels.push([from, to, z, hole.z0]);
      z = Math.max(z, hole.z1);
    }
    if (h - z > 0.005) panels.push([from, to, z, h]);
  }
  return panels;
}
