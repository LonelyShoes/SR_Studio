/**
 * Pemeriksaan teknis denah MEP (murni). Hanya peringatan: tidak ada kuantitas yang berubah.
 *
 * Dasar batas yang dipakai:
 *  - Jumlah titik per MCB: SNI 0225:2011 (PUIL 2011) Tabel 2.4-1 (sirkuit satu jenis) dan Tabel 2.4-3 (campuran), instalasi rumah.
 *    Tabel tidak memuat stop kontak pada MCB di bawah 16 A; batasnya diturunkan sebanding dari baris 16 A.
 *  - MCB terhadap kabel: Tabel 7.3-4, kolom gawai proteksi untuk NYM.
 *  - Susut tegangan: 2.2.3.1, paling besar 4%; jalur sampai 25 m boleh diabaikan, di atasnya memakai 50% arus MCB.
 *  - Kemiringan pipa buangan: SNI 8153:2015 Tabel 11 dan D.4. Pipa 3 inci ke atas boleh 1%, yang lebih kecil 2%.
 */

import { CABLES, PIPES, POINT_TYPES, nearestOnSegment, pathLength, pointHeight } from './mepLayout.js';

/** Arus per titik AC (A): AC 1 PK, bukan dari tabel. */
export const AC_AMP = 4;
const LAMP_AMP = 0.5;
const VOLT = 230;
/** Tahanan jenis tembaga pada suhu kerja (ohm·mm²/m). */
const RHO = 0.0225;
export const MAX_DROP = 4;
export const DROP_FREE_LENGTH = 25;

const AREA = { 'nym_2x1.5': 1.5, 'nym_3x1.5': 1.5, 'nym_3x2.5': 2.5, nym_3x4: 4 };
const MAX_MCB = { 1.5: 10, 2.5: 20, 4: 25 };
/** Diameter luar pipa PVC (m) menurut ukuran inci. */
const PIPE_OD = { 2: 0.06, 3: 0.089, 4: 0.114 };
const DRAINS = ['ak', 'abk'];

const id2 = (value) => value.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const id1 = (value) => value.toLocaleString('id-ID', { maximumFractionDigits: 1 });

/* ------------------------------------------------------------------ jumlah titik */

const countOf = (layout, circuit) => {
  const out = { lampu: 0, sk: 0, ac: 0 };
  for (const p of layout.pts) {
    if (p.c !== circuit) continue;
    if (p.t === 'lampu') out.lampu += 1;
    else if (p.t === 'sk') out.sk += 1;
    else if (p.t === 'skAc') out.ac += 1;
  }
  return out;
};

/**
 * Kondisi B PUIL (batas lebih longgar): ada dua sirkuit atau lebih dan tidak satu pun melayani lebih dari 2/3 stop kontak.
 * @param {object[]} layouts denah semua lantai
 */
export function socketsSpread(layouts) {
  const counts = layouts.flatMap((layout) => layout.circuits.map((c) => countOf(layout, c.i))).filter((n) => n.lampu + n.sk + n.ac > 0);
  const total = counts.reduce((sum, n) => sum + n.sk, 0);
  return counts.length > 1 && counts.every((n) => n.sk * 3 <= total * 2);
}

const socketLimit = (mcb, spread) => {
  if (mcb >= 25) return spread ? 25 : 10;
  if (mcb >= 20) return spread ? 20 : 8;
  const at16 = spread ? 15 : 8;
  return mcb >= 16 ? at16 : Math.max(1, Math.floor((at16 * mcb) / 16));
};

/** Peringatan jumlah titik satu sirkuit, atau null. */
export function pointWarning({ lampu, sk, ac }, mcb, spread) {
  if (sk + ac === 0) {
    const max = mcb >= 10 ? Infinity : mcb >= 6 ? 20 : Math.floor(mcb / LAMP_AMP);
    return lampu > max ? `${lampu} lampu di MCB ${mcb} A, paling banyak ${max}.` : null;
  }
  if (lampu + ac === 0) {
    const max = socketLimit(mcb, spread);
    return sk > max ? `${sk} stop kontak di MCB ${mcb} A, paling banyak ${max}. Bagi ke sirkuit lain.` : null;
  }
  const points = lampu + sk + ac;
  const max = mcb >= 25 ? 30 : mcb >= 20 ? 25 : 20;
  if (points > max) return `${points} titik campuran di MCB ${mcb} A, paling banyak ${max}. Bagi ke sirkuit lain.`;
  const perSocket = !spread ? 4 : mcb >= 20 ? 1 : 1.1;
  const amp = lampu * LAMP_AMP + sk * perSocket + ac * AC_AMP;
  return amp > mcb + 1e-9 ? `Beban titik ${id1(amp)} A melebihi MCB ${mcb} A. Bagi ke sirkuit lain.` : null;
}

/* ------------------------------------------------------------------ jarak sepanjang jalur */

const TOUCH = 0.015;

/** Garis buatan sendiri/DXF: jarak tiap titik dari titik asal terdekat menurut sambungan geometrinya. */
function walkDrawn(layout, runs, roots) {
  const nodes = [];
  const links = [];
  const node = (x, y) => {
    let index = nodes.findIndex((n) => Math.hypot(n[0] - x, n[1] - y) <= TOUCH);
    if (index < 0) {
      index = nodes.push([x, y]) - 1;
      links.push([]);
    }
    return index;
  };
  const join = (a, b, d) => {
    if (a === b) return;
    links[a].push([b, d]);
    links[b].push([a, d]);
  };
  const place = new Map(layout.pts.map((p) => [p.i, p]));
  const spots = runs.flatMap((run) => [run.p[0], run.p.at(-1)]);
  const attached = [];
  for (const run of runs) {
    const through = (run.m || []).map((id) => place.get(id)).filter(Boolean);
    const touches = new Map(through.map((p) => [p.i, { d: Infinity }]));
    for (let i = 1; i < run.p.length; i += 1) {
      const [p, q] = [run.p[i - 1], run.p[i]];
      const on = [...spots.map((s) => ({ hit: nearestOnSegment(s, [...p, ...q]) })).filter(({ hit }) => hit.d <= TOUCH)];
      for (const point of through) {
        const hit = nearestOnSegment([point.x, point.y], [...p, ...q]);
        if (hit.d < touches.get(point.i).d) touches.set(point.i, hit);
        on.push({ hit });
      }
      const chain = [p, ...on.map(({ hit }) => hit.p), q].map((s) => ({ s, d: Math.hypot(s[0] - p[0], s[1] - p[1]) })).sort((a, b) => a.d - b.d);
      for (let k = 1; k < chain.length; k += 1) join(node(...chain[k - 1].s), node(...chain[k].s), chain[k].d - chain[k - 1].d);
    }
    if (run.a) attached.push([run.a, node(...run.p[0])]);
    if (run.b) attached.push([run.b, node(...run.p.at(-1))]);
    for (const [id, hit] of touches) if (hit.p) attached.push([id, node(...hit.p)]);
  }
  // Satu titik bisa menjadi ujung beberapa garis: semua ujungnya tersambung di titik itu.
  const first = new Map();
  for (const [id, index] of attached) {
    if (first.has(id)) join(first.get(id), index, 0);
    else first.set(id, index);
  }
  const best = nodes.map(() => ({ d: Infinity, root: null }));
  const open = new Set();
  for (const root of roots) {
    if (!first.has(root.i)) continue;
    best[first.get(root.i)] = { d: 0, root: root.i };
    open.add(first.get(root.i));
  }
  while (open.size) {
    let at = null;
    for (const index of open) if (at === null || best[index].d < best[at].d) at = index;
    open.delete(at);
    for (const [to, d] of links[at]) {
      if (best[at].d + d < best[to].d - 1e-9) {
        best[to] = { d: best[at].d + d, root: best[at].root };
        open.add(to);
      }
    }
  }
  return new Map([...first].filter(([, index]) => best[index].root).map(([id, index]) => [id, best[index]]));
}

/** Rute otomatis: tiap jalur berangkat dari titik sebelumnya atau dari tee di tengah jalur induknya. */
function walkAuto(runs, roots) {
  const out = new Map(roots.map((p) => [p.i, { d: 0, root: p.i }]));
  const starts = [];
  runs.forEach((run, index) => {
    let from = run.tee ? null : out.get(run.a);
    if (!from && run.parent >= 0) {
      const parent = runs[run.parent];
      let along = 0;
      let best = { off: Infinity, d: 0 };
      for (let i = 1; i < parent.p.length; i += 1) {
        const hit = nearestOnSegment(run.p[0], [...parent.p[i - 1], ...parent.p[i]]);
        if (hit.d < best.off) best = { off: hit.d, d: along + Math.hypot(hit.p[0] - parent.p[i - 1][0], hit.p[1] - parent.p[i - 1][1]) };
        along += pathLength([parent.p[i - 1], parent.p[i]]);
      }
      if (starts[run.parent]) from = { d: starts[run.parent].d + best.d, root: starts[run.parent].root };
    }
    starts[index] = from || null;
    if (from) out.set(run.b, { d: from.d + pathLength(run.p), root: from.root });
  });
  return out;
}

/** Titik terjauh satu jalur dari asal/tujuannya: { d, root, point } (mendatar), atau null bila belum tersambung. */
function farthest(layout, line, isEnd, extra = () => 0) {
  const roots = layout.pts.filter((p) => POINT_TYPES[p.t].root?.includes(PIPES[line.id] ? line.id : 'listrik'));
  if (!roots.length || !line.runs.length) return null;
  const reach = line.auto ? walkAuto(line.runs, roots) : walkDrawn(layout, line.runs, roots);
  let best = null;
  for (const point of layout.pts) {
    const hit = reach.get(point.i);
    if (!hit || !isEnd(point)) continue;
    const root = layout.pts.find((p) => p.i === hit.root);
    const d = hit.d + extra(point, root);
    if (!best || d > best.d) best = { d, root, point };
  }
  return best;
}

/* ------------------------------------------------------------------ pemeriksaan */

/**
 * @param {object} layout denah satu lantai
 * @param {object} result layoutResult(layout)
 * @param {{ riser?: object, dia?: object, spread?: boolean }} [building] keadaan gedung (lihat buildingResult)
 * @returns {{ lines: Object<string, object>, warnings: {group: string, text: string, points?: string[]}[] }}
 */
export function mepChecks(layout, result, { riser = {}, dia = layout.dia, spread = socketsSpread([layout]) } = {}) {
  const lines = {};
  const warnings = [];

  for (const circuit of layout.circuits) {
    const count = countOf(layout, circuit.i);
    if (count.lampu + count.sk + count.ac === 0) continue;
    const warn = (text, points) => warnings.push({ group: 'listrik', text: `${circuit.n}: ${text}`, ...(points ? { points } : {}) });
    const crowded = pointWarning(count, circuit.mcb, spread);
    if (crowded) warn(crowded);
    const area = AREA[circuit.k];
    if (circuit.mcb > MAX_MCB[area]) warn(`MCB ${circuit.mcb} A terlalu besar untuk kabel ${CABLES[circuit.k]}, paling besar ${MAX_MCB[area]} A.`);

    const tall = (point) => Math.abs(layout.h - pointHeight(layout, point));
    const far = farthest(layout, result.lines[circuit.i], (p) => p.c === circuit.i && ['lampu', 'sk', 'skAc'].includes(p.t), (p, root) => tall(p) + tall(root));
    if (!far) continue;
    const length = far.d + (riser[circuit.i]?.length || 0);
    const drop = ((2 * length * (circuit.mcb / 2) * RHO) / area / VOLT) * 100;
    lines[circuit.i] = { length, drop };
    if (length > DROP_FREE_LENGTH && drop > MAX_DROP) warn(`susut tegangan ${id1(drop)}% pada titik terjauh (${id1(length)} m), paling besar ${MAX_DROP}%. Pakai kabel lebih besar atau pendekkan jalurnya.`, [far.point.i]);
  }

  for (const id of DRAINS) {
    const line = result.lines[id];
    const far = farthest(layout, line, (p) => POINT_TYPES[p.t].drain === id);
    if (!far || far.d < 0.01) continue;
    const slope = Number(dia[id]) >= 3 ? 1 : 2;
    const fall = (far.d * slope) / 100;
    lines[id] = { length: far.d, slope, fall };
    if (far.root.t === 'naikAir') continue;
    const out = pointHeight(layout, far.root);
    const name = PIPES[id].name;
    const root = POINT_TYPES[far.root.t].name;
    // Keadaan paling longgar: pipa berangkat tepat di bawah lantai.
    const deepest = -(PIPE_OD[dia[id]] + fall);
    if (out > deepest + 0.005) {
      warnings.push({ group: 'air', points: [far.root.i], text: `${name}: jalur terjauh ${id1(far.d)} m perlu turun ${id2(fall)} m (miring ${slope}%). ${root} di ${id2(out)} m terlalu dangkal, perdalam sampai ${id2(Math.floor(deepest * 100) / 100)} m.` });
    } else if (line.level < out - 0.005) {
      warnings.push({ group: 'air', points: [far.root.i], text: `${name}: pipa di ${id2(line.level)} m lebih dalam daripada ${root} di ${id2(out)} m, jadi air harus naik.` });
    }
  }
  return { lines, warnings };
}
