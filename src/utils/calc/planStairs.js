/**
 * Tangga di denah (murni, meter): kotak tangga di satu lantai naik ke lantai di atasnya.
 *
 *  layout.tg: [{ i, x, y, w, d, r, u?:1 }]  x,y = pojok kiri bawah; r = arah naik (0 kanan, 1 atas, 2 kiri, 3 bawah);
 *  u: dua lajur berbalik dengan bordes di ujungnya. Tanpa `u` tangga lurus satu lajur.
 *
 * Kotak yang sama menjadi lubang di pelat dan lantai atasnya, serta di plafon lantai ini.
 */
export const MAX_STAIRS = 40;
/** Pijakan (antrede) minimum yang masih nyaman, meter. */
export const MIN_GOING = 0.25;
const RISE = 0.18;
const MIN_SIDE = 0.6;
const cm = (value) => Math.round(value * 100) / 100 + 0;
const r4 = (value) => +value.toFixed(4) + 0;
const finite = Number.isFinite;
let sequence = 0;
const newId = () => `t${Date.now().toString(36)}${(sequence++ % 46656).toString(36).padStart(3, '0')}`;

export function normalizeStairs(raw) {
  return {
    tg: (Array.isArray(raw.tg) ? raw.tg : [])
      .filter((s) => s?.i && [s.x, s.y, s.w, s.d].every(finite) && s.w >= MIN_SIDE && s.d >= MIN_SIDE)
      .slice(0, MAX_STAIRS)
      .map((s) => ({ i: String(s.i), x: cm(s.x), y: cm(s.y), w: cm(s.w), d: cm(s.d), r: [0, 1, 2, 3].includes(s.r) ? s.r : 0, ...(s.u ? { u: 1 } : {}) })),
  };
}

export const stairRect = ({ x, y, w, d }) => [x, y, x + w, y + d];
const alongOf = ({ w, d, r }) => (r % 2 ? [d, w] : [w, d]);

/**
 * Ukuran tangga setinggi `height`. `run` = panjang mendatar seluruh lajur, `going` = lebar pijakan, `needed` = panjang kotak
 * minimum supaya pijakannya tidak kurang dari MIN_GOING.
 */
export function stairSize(stair, height) {
  const [length, across] = alongOf(stair);
  const steps = Math.max(4, Math.round(height / RISE));
  const width = stair.u ? across / 2 : across;
  const run = stair.u ? 2 * Math.max(0.15, length - width) : length;
  // Pijakan lajur terpadat: pada tangga U, lajur pertama.
  const treads = (stair.u ? Math.ceil(steps / 2) : steps) - 1;
  return {
    height: r4(height),
    steps,
    rise: height / steps,
    going: (stair.u ? run / 2 : run) / treads,
    width: r4(width),
    run: r4(run),
    landing: stair.u ? r4(across * width) : 0,
    length: r4(length),
    needed: Math.ceil(((stair.u ? width : 0) + MIN_GOING * treads) * 100 - 1e-6) / 100,
  };
}

/** Pijakan sebagai kotak { p:[x1,y1,x2,y2], z } (z = muka atas) dan garis arah naik, untuk gambar 2D dan 3D. */
export function stairTreads(stair, height) {
  const { x, y, w, d, r, u } = stair;
  const [length, across] = alongOf(stair);
  const { steps, rise, width } = stairSize(stair, height);
  const at = (s, t) => [[x + s, y + t], [x + w - t, y + s], [x + w - s, y + d - t], [x + t, y + d - s]][r];
  const box = (s0, s1, t0, t1, z) => {
    const [a, b] = [at(s0, t0), at(s1, t1)];
    return { p: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], z };
  };
  if (!u) {
    const going = length / (steps - 1);
    return {
      treads: Array.from({ length: steps - 1 }, (_, k) => box(k * going, (k + 1) * going, 0, across, (k + 1) * rise)),
      path: [at(0, across / 2), at(length, across / 2)],
    };
  }
  const flight = Math.max(0.15, length - width);
  const first = Math.ceil(steps / 2);
  const [g1, g2] = [flight / (first - 1), flight / (steps - first - 1)];
  return {
    treads: [
      ...Array.from({ length: first - 1 }, (_, k) => box(k * g1, (k + 1) * g1, 0, width, (k + 1) * rise)),
      box(flight, length, 0, across, first * rise),
      ...Array.from({ length: steps - first - 1 }, (_, k) => box(flight - k * g2, flight - (k + 1) * g2, width, across, (first + k + 1) * rise)),
    ],
    path: [at(0, width / 2), at(length - width / 2, width / 2), at(length - width / 2, across - width / 2), at(0, across - width / 2)],
  };
}

/* ------------------------------------------------------------------ menyunting */

/** Sisi kotak yang dekat muka dinding ruang ditarik ke muka dindingnya. */
function snapToRooms([x1, y1, x2, y2], rooms) {
  const snap = (value, axis, from, to) => {
    let best = null;
    for (const { poly, holes } of rooms) for (const ring of [poly, ...holes]) ring.forEach((a, k) => {
      const b = ring[(k + 1) % ring.length];
      if (Math.abs(a[axis] - b[axis]) > 0.01) return;
      const [lo, hi] = [Math.min(a[1 - axis], b[1 - axis]), Math.max(a[1 - axis], b[1 - axis])];
      const gap = Math.abs(a[axis] - value);
      if (gap <= 0.2 && hi > from + 0.05 && lo < to - 0.05 && (!best || gap < best.gap)) best = { gap, at: a[axis] };
    });
    return best ? best.at : value;
  };
  return [snap(x1, 0, y1, y2), snap(y1, 1, x1, x2), snap(x2, 0, y1, y2), snap(y2, 1, x1, x2)];
}

/** Tangga baru dari kotak yang diseret: naik searah sisi panjangnya; kotak yang cukup lebar menjadi tangga U. */
export function addStair(layout, rect, rooms = [], id = newId()) {
  const [x1, y1, x2, y2] = snapToRooms(rect, rooms);
  const [w, d] = [x2 - x1, y2 - y1];
  if (Math.min(w, d) < MIN_SIDE || layout.tg.length >= MAX_STAIRS) return layout;
  return { ...layout, tg: [...layout.tg, { i: id, x: cm(x1), y: cm(y1), w: cm(w), d: cm(d), r: w >= d ? 0 : 1, ...(Math.min(w, d) >= 1.6 ? { u: 1 } : {}) }] };
}
export const removeStair = (layout, id) => ({ ...layout, tg: layout.tg.filter((s) => s.i !== id) });
export function updateStair(layout, id, patch) {
  return {
    ...layout,
    tg: layout.tg.map((s) => {
      if (s.i !== id) return s;
      const next = { ...s, ...patch };
      if (!next.u) delete next.u;
      return next;
    }),
  };
}

/* ------------------------------------------------------------------ hitungan */

/** Tangga beberapa lantai, dikelompokkan menurut ukuran yang sama. `heightOf(floor)` = tinggi dari lantai ke lantai. */
export function groupStairs(floors, heightOf) {
  const groups = new Map();
  for (const floor of floors) for (const stair of floor.layout.tg) {
    const { height, steps, width, run, landing } = stairSize(stair, heightOf(floor));
    const key = [height, width, run, landing].join('x');
    const group = groups.get(key) || { key, height, steps, width, run, landing, count: 0 };
    group.count += 1;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Luas poligon (boleh cekung) di dalam persegi [x1,y1,x2,y2]. */
export function areaInRect(poly, [x1, y1, x2, y2]) {
  const sides = [[0, x1, 1], [0, x2, -1], [1, y1, 1], [1, y2, -1]];
  let ring = poly;
  for (const [axis, limit, sign] of sides) {
    const inside = (p) => (p[axis] - limit) * sign >= 0;
    ring = ring.flatMap((p, k) => {
      const q = ring[(k + 1) % ring.length];
      const out = inside(p) ? [p] : [];
      if (inside(p) !== inside(q)) {
        const f = (limit - p[axis]) / (q[axis] - p[axis]);
        out.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]);
      }
      return out;
    });
  }
  return Math.abs(ring.reduce((sum, [x, y], k) => sum + x * ring[(k + 1) % ring.length][1] - y * ring[(k + 1) % ring.length][0], 0)) / 2;
}

/** Luas lubang tangga `stairs` di dalam satu ruang. */
export const openingIn = ({ poly, holes }, stairs) => r4(stairs.reduce((sum, stair) => sum + areaInRect(poly, stairRect(stair)) - holes.reduce((inner, hole) => inner + areaInRect(hole, stairRect(stair)), 0), 0));
