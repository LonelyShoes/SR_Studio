/**
 * Ruang dari denah (murni): bidang tertutup di antara dinding dan garis batas, untuk luas lantai & plafon. Satuan meter.
 *
 *  layout.bl: [{ i, p:[x1,y1,x2,y2] }]  garis batas tanpa dinding (teras, dapur terbuka); f/s/r: lihat planLines.js
 *  layout.rm: [{ i, x, y, n?, b?:1 (area basah), nf?:1 (tanpa lantai), nc?:1 (tanpa plafon), np?:1 (tanpa pelat, mis. void), nd?:1 (tanpa dak atap) }]
 *
 * Ruang tidak disimpan, tetapi dicari ulang dari dindingnya. Keterangan (`rm`) menempel ke ruang yang memuat titiknya, sehingga
 * nama dan pilihan tetap benar setelah dinding digeser. Luas dan keliling diukur di muka dalam dinding.
 */
import { openingIn } from './planStairs.js';
import { hostOf } from './planWalls.js';

export const MAX_BOUNDS = 200;
const MIN_AREA = 0.3;
const SLACK = 0.12;
const cm = (value) => Math.round(value * 100) / 100 + 0;
const finite = Number.isFinite;
const list = (value) => (Array.isArray(value) ? value : []);
let sequence = 0;
const newId = (prefix) => `${prefix}${Date.now().toString(36)}${(sequence++ % 46656).toString(36).padStart(3, '0')}`;

export function normalizeRooms(raw) {
  return {
    bl: list(raw.bl)
      .filter((b) => b?.i && Array.isArray(b.p) && b.p.length === 4 && b.p.every(finite) && Math.hypot(b.p[2] - b.p[0], b.p[3] - b.p[1]) >= 0.05)
      .slice(0, MAX_BOUNDS)
      .map((b) => ({ i: String(b.i), p: b.p.map(cm), ...(b.f ? { f: 1 } : {}), ...(b.s ? { s: 1 } : {}), ...(b.r ? { r: 1 } : {}) })),
    rm: list(raw.rm)
      .filter((r) => r?.i && finite(r.x) && finite(r.y))
      .slice(0, 400)
      .map((r) => ({
        i: String(r.i),
        x: cm(r.x),
        y: cm(r.y),
        ...(r.n ? { n: String(r.n).slice(0, 60) } : {}),
        ...(r.b ? { b: 1 } : {}),
        ...(r.nf ? { nf: 1 } : {}),
        ...(r.nc ? { nc: 1 } : {}),
        ...(r.np ? { np: 1 } : {}),
        ...(r.nd ? { nd: 1 } : {}),
      })),
  };
}

/* ------------------------------------------------------------------ geometri */

const signedArea = (poly) => poly.reduce((sum, [x, y], k) => {
  const [u, v] = poly[(k + 1) % poly.length];
  return sum + x * v - u * y;
}, 0) / 2;

export function insidePolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function edgeDistance(poly, x, y) {
  let best = Infinity;
  poly.forEach(([ax, ay], k) => {
    const [bx, by] = poly[(k + 1) % poly.length];
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const f = len2 ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - f * (bx - ax), y - ay - f * (by - ay)));
  });
  return best;
}

/** Titik di dalam ruang yang jauh dari tepinya, untuk label dan keterangan. */
export function innerPoint(poly, holes) {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const [x1, y1, x2, y2] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  let best = { d: -1, at: poly[0] };
  for (let i = 1; i < 14; i += 1) for (let j = 1; j < 14; j += 1) {
    const x = x1 + ((x2 - x1) * i) / 14;
    const y = y1 + ((y2 - y1) * j) / 14;
    if (!insidePolygon(poly, x, y) || holes.some((hole) => insidePolygon(hole, x, y))) continue;
    const d = Math.min(...[poly, ...holes].map((ring) => edgeDistance(ring, x, y)));
    if (d > best.d + 1e-6) best = { d, at: [x, y] };
  }
  return best.at;
}

/** Simpul & sisi: garis as dipotong di pertemuannya; celah kecil di sudut dan pertemuan T dianggap tersambung. */
function buildGraph(layout) {
  const lines = [...layout.wl.map((w) => ({ p: w.p, t: w.t, wall: w.i })), ...layout.bl.map((b) => ({ p: b.p, t: 0, wall: null }))].map((line) => {
    const len = Math.hypot(line.p[2] - line.p[0], line.p[3] - line.p[1]);
    return { ...line, len, ux: (line.p[2] - line.p[0]) / len, uy: (line.p[3] - line.p[1]) / len, stops: [] };
  });
  const nodes = [];
  const parent = [];
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const join = (a, b) => {
    parent[root(a)] = root(b);
  };
  const addNode = (x, y) => {
    nodes.push([x, y]);
    parent.push(parent.length);
    return nodes.length - 1;
  };
  const at = (line, s) => [line.p[0] + line.ux * s, line.p[1] + line.uy * s];

  lines.forEach((a, i) => {
    for (let j = i + 1; j < lines.length; j += 1) {
      const b = lines[j];
      const [dx, dy] = [b.p[0] - a.p[0], b.p[1] - a.p[1]];
      const cross = a.ux * b.uy - a.uy * b.ux;
      if (Math.abs(cross) > 0.1) {
        const sa = (dx * b.uy - dy * b.ux) / cross;
        const sb = (dx * a.uy - dy * a.ux) / cross;
        const ra = b.t / 2 / Math.abs(cross) + SLACK;
        const rb = a.t / 2 / Math.abs(cross) + SLACK;
        if (sa < -ra || sa > a.len + ra || sb < -rb || sb > b.len + rb) continue;
        const node = addNode(...at(a, sa));
        a.stops.push({ s: sa, node, r: ra });
        b.stops.push({ s: sb, node, r: rb });
      } else if (Math.abs(dx * a.uy - dy * a.ux) <= (a.t + b.t) / 2 + 0.02) {
        // Segaris: ujung yang hampir bertemu disambung.
        for (const sa of [0, a.len]) for (const sb of [0, b.len]) {
          const [p, q] = [at(a, sa), at(b, sb)];
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) > SLACK + 0.05 + Math.max(a.t, b.t) / 2) continue;
          const [m, n] = [addNode(...p), addNode(...q)];
          join(m, n);
          a.stops.push({ s: sa, node: m, r: 0.02 });
          b.stops.push({ s: sb, node: n, r: 0.02 });
        }
      }
    }
  });
  for (let i = 0; i < nodes.length; i += 1) for (let j = i + 1; j < nodes.length; j += 1) {
    if (Math.abs(nodes[i][0] - nodes[j][0]) < 0.1 && Math.abs(nodes[i][1] - nodes[j][1]) < 0.1) join(i, j);
  }

  const halves = [];
  for (const line of lines) {
    const stops = line.stops.sort((x, y) => x.s - y.s);
    // Ujung bebas menjadi simpul sendiri; sisa pendek melewati pertemuan dibuang.
    if (!stops.length || stops[0].s > stops[0].r) stops.unshift({ s: 0, node: addNode(...at(line, 0)) });
    if (stops.length === 1 || line.len - stops.at(-1).s > stops.at(-1).r) stops.push({ s: line.len, node: addNode(...at(line, line.len)) });
    for (let k = 1; k < stops.length; k += 1) {
      const [from, to] = [stops[k - 1], stops[k]];
      if (root(from.node) === root(to.node)) continue;
      const forward = { line, from: from.node, to: to.node, a: at(line, from.s), b: at(line, to.s), ux: line.ux, uy: line.uy };
      const back = { line, from: to.node, to: from.node, a: forward.b, b: forward.a, ux: -line.ux, uy: -line.uy };
      forward.twin = back;
      back.twin = forward;
      halves.push(forward, back);
    }
  }
  halves.forEach((half) => {
    half.from = root(half.from);
    half.to = root(half.to);
  });
  return halves;
}

/** Bidang di kiri tiap putaran sisi, digeser ke muka dalam dindingnya. */
function traceFaces(halves) {
  const out = new Map();
  halves.forEach((half) => out.set(half.from, [...(out.get(half.from) || []), half]));
  for (const items of out.values()) items.sort((x, y) => Math.atan2(x.uy, x.ux) - Math.atan2(y.uy, y.ux));
  const seen = new Set();
  const faces = [];
  for (const start of halves) {
    if (seen.has(start)) continue;
    const loop = [];
    let half = start;
    while (!seen.has(half)) {
      seen.add(half);
      loop.push(half);
      const around = out.get(half.to);
      half = around[(around.indexOf(half.twin) - 1 + around.length) % around.length];
    }
    const side = (h, [x, y]) => [x - (h.uy * h.line.t) / 2, y + (h.ux * h.line.t) / 2];
    const poly = [];
    const walls = []; // walls[k]: sisi dari titik k ke k+1 berupa dinding?
    const push = (p, wall) => {
      const last = poly.at(-1);
      if (last && Math.hypot(last[0] - p[0], last[1] - p[1]) < 0.004) walls[walls.length - 1] = wall;
      else {
        poly.push(p);
        walls.push(wall);
      }
    };
    loop.forEach((h, k) => {
      const next = loop[(k + 1) % loop.length];
      const [p, q] = [side(h, h.b), side(next, next.a)];
      const cross = h.ux * next.uy - h.uy * next.ux;
      const wall = Boolean(next.line.wall);
      if (Math.abs(cross) > 0.1) {
        const s = ((q[0] - p[0]) * next.uy - (q[1] - p[1]) * next.ux) / cross;
        push([p[0] + h.ux * s, p[1] + h.uy * s], wall);
      } else {
        push(p, Boolean(h.line.wall || next.line.wall));
        push(q, wall);
      }
    });
    const axis = signedArea(loop.map((h) => h.a));
    let perimeter = 0;
    poly.forEach(([x, y], k) => {
      const [u, v] = poly[(k + 1) % poly.length];
      if (walls[k]) perimeter += Math.hypot(u - x, v - y);
    });
    faces.push({ poly, axis, area: signedArea(poly), perimeter, node: start.from, nodes: new Set(loop.map((h) => h.from)) });
  }
  return faces;
}

/** Garis luar tiap bangunan di muka luar dindingnya, dari yang terluas. Dinding yang ujungnya bebas (mis. pagar) dilewati. */
export function findOutlines(layout) {
  let halves = buildGraph(layout);
  for (let before = Infinity; halves.length < before;) {
    before = halves.length;
    const degree = new Map();
    halves.forEach((half) => degree.set(half.from, (degree.get(half.from) || 0) + 1));
    halves = halves.filter((half) => degree.get(half.from) > 1 && degree.get(half.to) > 1);
  }
  return traceFaces(halves).filter((face) => face.axis < -MIN_AREA).map(({ poly, area }) => ({ poly, area: -area })).sort((a, b) => b.area - a.area);
}

/* ------------------------------------------------------------------ ruang */

/**
 * @returns {{ id, n, x, y, area, perimeter, doors, plint, wet, floor, ceiling, poly, holes, tag }[]}
 *  `below` = denah lantai di bawahnya; tangganya melubangi lantai dan pelat ruang ini. cut = luas lubang tangga per pemakaian.
 *  perimeter = keliling sepanjang dinding (tanpa garis batas); doors = lebar pintu/bukaan sampai lantai; plint = perimeter − doors.
 */
export function findRooms(layout, below = null) {
  const faces = traceFaces(buildGraph(layout));
  const rooms = faces.filter((f) => f.axis > 0 && f.area >= MIN_AREA).map((f) => ({ ...f, holes: [] }));
  // Kelompok dinding yang berdiri sendiri di dalam ruang mengurangi luas ruang itu.
  for (const island of faces.filter((f) => f.axis <= 0 && f.area < 0)) {
    const [x, y] = island.poly[0];
    const host = rooms.filter((r) => !r.nodes.has(island.node) && insidePolygon(r.poly, x, y)).sort((a, b) => a.area - b.area)[0];
    if (!host) continue;
    host.holes.push(island.poly);
    host.area += island.area;
    host.perimeter += island.perimeter;
  }
  const contains = (room, x, y) => insidePolygon(room.poly, x, y) && !room.holes.some((hole) => insidePolygon(hole, x, y));

  const doors = new Map();
  for (const o of layout.op) {
    if (o.k === 'jendela' || o.z > 0.05) continue;
    const host = hostOf(layout, o);
    if (!host) continue;
    for (const sign of [-1, 1]) {
      const reach = sign * (host.wall.t / 2 + 0.06);
      const room = rooms.find((r) => contains(r, o.x - host.uy * reach, o.y + host.ux * reach));
      if (room) doors.set(room, (doors.get(room) || 0) + Math.min(o.l, host.len));
    }
  }

  const sorted = rooms.map((room) => ({ room, at: innerPoint(room.poly, room.holes) })).sort((a, b) => Math.round(b.at[1] - a.at[1]) || a.at[0] - b.at[0]);
  const drawn = layout.rooms.map((r) => ({ n: r.n, x: r.x + r.w / 2, y: r.y + r.d / 2 }));
  return sorted.map(({ room, at }, index) => {
    const tag = layout.rm.find((r) => contains(room, r.x, r.y));
    const width = doors.get(room) || 0;
    const wet = Boolean(tag?.b);
    return {
      id: tag?.i || `${cm(at[0])},${cm(at[1])}`,
      n: tag?.n || drawn.find((r) => contains(room, r.x, r.y))?.n || `Ruang ${index + 1}`,
      x: cm(at[0]),
      y: cm(at[1]),
      area: +room.area.toFixed(4),
      perimeter: +room.perimeter.toFixed(4),
      doors: +width.toFixed(4),
      plint: wet ? 0 : +Math.max(0, room.perimeter - width).toFixed(4),
      wet,
      floor: !tag?.nf,
      ceiling: !tag?.nc,
      slab: !tag?.np,
      dak: !tag?.nd,
      poly: room.poly,
      holes: room.holes,
      tag,
      ...stairCuts(room, layout.tg, below?.tg),
    };
  });
}

/** Tangga lantai ini melubangi plafon dan daknya; tangga dari lantai bawah melubangi lantai dan pelatnya. */
function stairCuts(room, own = [], from = []) {
  if (!own.length && !from.length) return {};
  const [up, down] = [openingIn(room, own), openingIn(room, from)];
  return up || down ? { cut: { floor: down, slab: down, ceiling: up, dak: up } } : {};
}
/** Ruang dengan luas bersih untuk satu pemakaian (dikurangi lubang tangga). */
export function netRoom(room, use) {
  if (!room.cut) return room;
  const { cut, ...rest } = room;
  return { ...rest, area: +Math.max(0, room.area - cut[use]).toFixed(4) };
}

/** Total untuk satu pemakaian: 'floor' (lantai), 'ceiling' (plafon), 'slab' (pelat beton), atau 'dak' (dak atap). */
export function roomTotals(rooms, use) {
  const counted = rooms.filter((room) => room[use]).map((room) => netRoom(room, use));
  const sum = (key, from = counted) => +from.reduce((total, room) => total + room[key], 0).toFixed(4);
  return { count: counted.length, area: sum('area'), perimeter: sum('perimeter'), plint: sum('plint'), wet: sum('area', counted.filter((room) => room.wet)) };
}

/** Mengubah keterangan satu ruang; ruang tanpa keterangan dibuatkan di titik tengahnya. `undefined` menghapus isian. */
export function updateRoomTag(layout, room, patch) {
  const next = { i: newId('m'), ...room.tag, x: room.x, y: room.y, ...patch };
  for (const key of Object.keys(next)) if (next[key] === undefined || next[key] === '') delete next[key];
  return { ...layout, rm: [...layout.rm.filter((r) => r.i !== next.i), next] };
}

export function addBoundary(layout, path) {
  const added = path.slice(1).map((to, k) => ({ i: newId('b'), p: [...path[k], ...to].map(cm) })).filter(({ p }) => Math.hypot(p[2] - p[0], p[3] - p[1]) >= 0.1);
  return { ...layout, bl: [...layout.bl, ...added].slice(0, MAX_BOUNDS) };
}
export const removeBoundary = (layout, id) => ({ ...layout, bl: layout.bl.filter((b) => b.i !== id) });

/* ------------------------------------------------------------------ nama ruang dari gambar CAD */

const ROOM_TEXT = /\b(KAMAR|K\.? ?TIDUR|K\.? ?MANDI|KT\.?\d*|KM\.?|WC|TOILET|BATH(ROOM)?|BED(ROOM)?|DAPUR|KITCHEN|PANTRY|RUANG|ROOM|R\. ?[A-Z]+|LIVING|DINING|TERAS|TERRACE|BALKON|CARPORT|GARASI|GUDANG|MUSHOLLA|MUSALA|LAUNDRY|SELASAR|KORIDOR|LOBB?Y|FOYER|TAMAN|HALL|KANTOR|OFFICE|T\. ?JEMUR)\b/i;
const WET_TEXT = /\b(K\.? ?MANDI|KAMAR MANDI|KM\.?|WC|TOILET|BATH(ROOM)?)\b/i;
export const isWetName = (name) => WET_TEXT.test(name);
const tidy = (text) => {
  const clean = text.replace(/\\P|\s+/g, ' ').trim();
  return clean.length > 3 && clean === clean.toUpperCase() ? clean.toLowerCase().replace(/(^|[\s/.(])([a-z])/g, (_, lead, letter) => lead + letter.toUpperCase()).replace(/\b(Km|Wc|Kt)\b/g, (code) => code.toUpperCase()) : clean;
};

/** Keterangan ruang dari teks gambar (`texts`: [{x, y, s}] dalam meter, koordinat denah). */
export function tagsFromTexts(layout, texts) {
  const names = texts.filter((t) => t.s.length <= 40 && ROOM_TEXT.test(t.s));
  return findRooms({ ...layout, rm: [] }).flatMap((room) => {
    const own = names.filter((t) => insidePolygon(room.poly, t.x, t.y)).sort((a, b) => Math.hypot(a.x - room.x, a.y - room.y) - Math.hypot(b.x - room.x, b.y - room.y))[0];
    if (!own) return [];
    const n = tidy(own.s);
    return [{ i: newId('m'), x: room.x, y: room.y, n, ...(isWetName(n) ? { b: 1 } : {}) }];
  });
}
