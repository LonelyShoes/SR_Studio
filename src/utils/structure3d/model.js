/**
 * Model pratinjau 3D struktur (murni, tanpa three.js): bagian-bagian (beton, tulangan, bekisting, tanah, atap) dalam
 * meter beserta dimensi, legenda, statistik, dan info tiap bagian. Dirender oleh components/structure3d/engine.js.
 *
 * Sumbu dunia: x = panjang, y = atas, z = lebar (ke arah pengamat). Ukuran dalam meter.
 * Jumlah & panjang besi memakai rumus yang SAMA dengan kalkulatornya (lihat model.test.js).
 *
 * Jenis bagian (part.kind):
 *   box      { size:[x,y,z], at:[x,y,z] }                         balok/pelat/panel
 *   extrude  { plane:'xy'|'zy', profile:[[a,b]…], from, to }       profil 2D diekstrusi (xy → sepanjang z, zy → sepanjang x)
 *   bar      { path:[[x,y,z]…], radius, bend, smooth? }            batang tulangan (lengkung di sudut)
 *   cylinder { radius, length, axis:'x'|'y'|'z', at }               silinder (tiang bor, nok, perancah)
 *   beams    { items:[{from,to,up?}], size:[tinggi,tebal] }          batang persegi di antara dua titik (rangka, reng, lisplang)
 *   panel    { points:[[x,y,z]…], thickness }                      bidang datar bertebal (penutup atap)
 *   stones   { items:[{at,size,rot,shade}] }                       batu (pondasi batu kali, aanstamping)
 * Bagian apa pun boleh punya `offsets: [[dx,dy,dz]…]` → digandakan (instancing).
 */
import { formatNumber, parseNum } from '../formatters.js';
import { ceilQty, countBySpacing } from '../calc/rounding.js';

/* ================================================================== bahan */

/** Warna dasar & label tiap bahan — dipakai legenda dan mesin 3D. `ghost` = selalu tembus pandang (konteks). */
export const MATERIALS = {
  concrete: { color: '#a7aaa6', label: 'Beton' },
  formwork: { color: '#b5773f', label: 'Bekisting' },
  rebar: { color: '#6f6862', label: 'Besi ulir' },
  rebarPlain: { color: '#8c8782', label: 'Besi polos' },
  stek: { color: '#c56a2c', label: 'Stek / anchor' },
  mesh: { color: '#8f959b', label: 'Wiremesh' },
  deck: { color: '#c5ced5', label: 'Bondek' },
  prop: { color: '#d8a32a', label: 'Perancah' },
  stone: { color: '#7f786d', label: 'Batu kali' },
  mortar: { color: '#a9a191', label: 'Adukan pasangan' },
  aan: { color: '#6c665c', label: 'Aanstamping' },
  sand: { color: '#d6bd86', label: 'Pasir urug' },
  soil: { color: '#7b5838', label: 'Tanah', ghost: true },
  lean: { color: '#979892', label: 'Lantai kerja' },
  truss: { color: '#cdd5dc', label: 'Baja ringan C75' },
  reng: { color: '#a9b4be', label: 'Reng R32' },
  roofMetal: { color: '#8d3a2c', label: 'Genteng metal pasir' },
  roofSpandek: { color: '#7e98ad', label: 'Spandek' },
  roofTile: { color: '#686868', label: 'Genteng beton' },
  roofClay: { color: '#a4532f', label: 'Genteng tanah liat' },
  ridge: { color: '#5c2b22', label: 'Nok / bubungan' },
  fascia: { color: '#e6e2d8', label: 'Lisplang' },
  gutter: { color: '#dfe7ec', label: 'Talang' },
  wall: { color: '#e9e3d6', label: 'Bangunan (konteks)', ghost: true },
};

/** Lapisan yang bisa dinyalakan/dimatikan pengguna. */
export const LAYERS = {
  concrete: 'Beton',
  rebar: 'Tulangan',
  formwork: 'Bekisting',
  ground: 'Tanah & lapisan',
  frame: 'Rangka',
  covering: 'Penutup atap',
  accessories: 'Aksesoris atap',
  context: 'Konteks',
};

const COVERINGS = {
  metal_pasir: 'roofMetal',
  spandek: 'roofSpandek',
  genteng_beton: 'roofTile',
  genteng_morando: 'roofClay',
  genteng_keramik: 'roofClay',
};

/* ================================================================== bantu */

const num = (value, fallback) => {
  const n = parseNum(value);
  return n > 0 ? n : fallback;
};
const int = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const fmtLen = (v) => `${formatNumber(v, 2)} m`;
const fmtArea = (v) => `${formatNumber(v, 2)} m²`;
const fmtVol = (v) => `${formatNumber(v, 3)} m³`;
const fmtCm = (meters) => {
  const v = Math.round(meters * 1000) / 10;
  return `${formatNumber(v, Number.isInteger(v) ? 0 : 1)} cm`;
};
const barName = (diaMm, ulir) => `${ulir ? 'D' : 'Ø'}${formatNumber(diaMm, 0)}`;

const FW = 0.018; // tebal papan bekisting
const GAP = 0.004;

/** n posisi merata dari a sampai b (n = 1 → tengah). */
export function spread(n, a, b) {
  if (n <= 0) return [];
  if (n === 1) return [(a + b) / 2];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

/** Acak berbiji (mulberry32) — batu tampil sama setiap render. */
function seeded(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Posisi tulangan pokok pada penampang (u = lebar, v = tinggi; pusat 0) dengan setengah jarak as hu × hv.
 * 'beam': separuh bawah, separuh atas; 'column': empat sudut lalu merata di keempat sisi.
 */
export function sectionBars(count, hu, hv, layout = 'column') {
  const n = Math.max(1, Math.round(count));
  if (layout === 'beam') {
    if (n === 2) return [{ u: -hu, v: -hv }, { u: hu, v: -hv }];
    const top = Math.floor(n / 2);
    return [...spread(n - top, -hu, hu).map((u) => ({ u, v: -hv })), ...spread(top, -hu, hu).map((u) => ({ u, v: hv }))];
  }
  const corners = [
    [-hu, -hv],
    [hu, hv],
    [hu, -hv],
    [-hu, hv],
  ];
  if (n <= 4) return corners.slice(0, n).map(([u, v]) => ({ u, v }));
  const perFace = [0, 0, 0, 0]; // bawah, atas, kanan, kiri
  for (let i = 0; i < n - 4; i += 1) perFace[i % 4] += 1;
  const between = (k, a, b) => spread(k + 2, a, b).slice(1, -1);
  return [
    ...corners.map(([u, v]) => ({ u, v })),
    ...between(perFace[0], -hu, hu).map((u) => ({ u, v: -hv })),
    ...between(perFace[1], -hu, hu).map((u) => ({ u, v: hv })),
    ...between(perFace[2], -hv, hv).map((v) => ({ u: hu, v })),
    ...between(perFace[3], -hv, hv).map((v) => ({ u: -hu, v })),
  ];
}

/** Lintasan sengkang (as) pada penampang dengan dua kait 135° di sudut kiri atas. */
export function stirrupPath(hu, hv, ds) {
  const h = Math.max(0.035, 6 * ds) / Math.SQRT2;
  return [
    [-hu + h, hv - h],
    [-hu, hv],
    [hu, hv],
    [hu, -hv],
    [-hu, -hv],
    [-hu, hv - 1.2 * ds],
    [-hu + h, hv - 1.2 * ds - h],
  ];
}

const dim = (from, to, dir, offset, label) => ({ from, to, dir, offset, label });

/** Peta koordinat batang: s = sepanjang batang, (u, v) = penampang. */
function mapper(vertical, b) {
  return vertical ? (s, u, v) => [u, s, v] : (s, u, v) => [s, b / 2 + v, u];
}
const axisOffset = (vertical, s) => (vertical ? [0, s, 0] : [s, 0, 0]);
const sectionOffset = (vertical, u, v) => (vertical ? [u, 0, v] : [0, v, u]);

function concreteBox({ vertical, L, a, b, info, id = 'concrete' }) {
  return vertical
    ? { id, kind: 'box', size: [a, L, b], at: [0, L / 2, 0], mat: 'concrete', layer: 'concrete', edges: true, info }
    : { id, kind: 'box', size: [L, b, a], at: [L / 2, b / 2, 0], mat: 'concrete', layer: 'concrete', edges: true, info };
}

function formworkSides({ vertical, L, a, b, info }) {
  if (!vertical) {
    const z = a / 2 + GAP + FW / 2;
    return [{ id: 'formwork', kind: 'box', size: [L, b, FW], at: [L / 2, b / 2, 0], offsets: [[0, 0, z], [0, 0, -z]], mat: 'formwork', layer: 'formwork', info }];
  }
  const x = a / 2 + GAP + FW / 2;
  const z = b / 2 + GAP + FW / 2;
  return [
    { id: 'formwork-x', kind: 'box', size: [FW, L, b], at: [0, L / 2, 0], offsets: [[x, 0, 0], [-x, 0, 0]], mat: 'formwork', layer: 'formwork', info },
    { id: 'formwork-z', kind: 'box', size: [a + 2 * (GAP + FW), L, FW], at: [0, L / 2, 0], offsets: [[0, 0, z], [0, 0, -z]], mat: 'formwork', layer: 'formwork', info },
  ];
}

function stirrupPart({ vertical, L, b, hu, hv, ds, count, ulir, start, end, info, id = 'stirrups' }) {
  const map = mapper(vertical, b);
  return {
    id,
    kind: 'bar',
    path: stirrupPath(hu, hv, ds).map(([u, v]) => map(0, u, v)),
    radius: ds / 2,
    bend: Math.max(0.01, 2 * ds),
    mat: ulir ? 'rebar' : 'rebarPlain',
    layer: 'rebar',
    offsets: spread(count, start ?? 0, end ?? L).map((s) => axisOffset(vertical, s)),
    info,
  };
}

function mainBarParts({ vertical, b, hu, hv, dm, count, layout, s0, s1, hook = 0, ulir, info, id = 'main', mat }) {
  const map = mapper(vertical, b);
  const groups = new Map();
  for (const bar of sectionBars(count, hu, hv, layout)) {
    const dir = !vertical && hook > 0 ? (bar.v > 0 ? -1 : 1) : 0;
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir).push(bar);
  }
  const drawnHook = Math.min(hook, Math.max(0, 2 * hv - dm));
  return [...groups.entries()].map(([dir, list]) => ({
    id: `${id}${dir === 0 ? '' : dir > 0 ? '-bawah' : '-atas'}`,
    kind: 'bar',
    path:
      dir === 0
        ? [map(s0, 0, 0), map(s1, 0, 0)]
        : [map(s0, 0, dir * drawnHook), map(s0, 0, 0), map(s1, 0, 0), map(s1, 0, dir * drawnHook)],
    radius: dm / 2,
    bend: Math.max(0.02, 3 * dm),
    mat: mat || (ulir ? 'rebar' : 'rebarPlain'),
    layer: 'rebar',
    offsets: list.map((bar) => sectionOffset(vertical, bar.u, bar.v)),
    info,
  }));
}

function memberDims(vertical, L, a, b) {
  const k = Math.max(a, b);
  // Label tiap dimensi di tempat berbeda (atas / samping / bawah) agar tidak bertumpuk pada tampilan 3D.
  if (vertical) {
    return [
      dim([-a / 2, 0, b / 2], [-a / 2, L, b / 2], [-1, 0, 0], 0.1 + k * 0.6, fmtLen(L)),
      dim([-a / 2, L, b / 2], [a / 2, L, b / 2], [0, 1, 0], 0.06 + k * 0.4, fmtCm(a)),
      dim([a / 2, 0, -b / 2], [a / 2, 0, b / 2], [1, 0, 0], 0.08 + k * 0.4, fmtCm(b)),
    ];
  }
  return [
    dim([0, 0, a / 2], [L, 0, a / 2], [0, -1, 0], 0.1 + k * 0.5, fmtLen(L)),
    dim([L, b, -a / 2], [L, b, a / 2], [0, 1, 0], 0.06 + k * 0.4, fmtCm(a)),
    dim([L, 0, a / 2], [L, b, a / 2], [1, 0, 0], 0.08 + k * 0.4, fmtCm(b)),
  ];
}

/** Lengkapi model: lapisan yang ada, tampilan bawaan, dan ringkasan jumlah bagian. */
function finalize(model) {
  const layers = [...new Set(model.parts.map((part) => part.layer))];
  const display = { shell: 'solid', rebar: true, formwork: true, ground: true, frame: true, covering: true, accessories: true, context: true, dims: true, ...model.display };
  return { labels: [], legend: [], stats: {}, note: '', ...model, layers, display, partCount: model.parts.length };
}

/* ================================================================== beton: balok, sloof, kolom (Kalkulator Cor Beton) */

/** Sloof/balok dari kalkulator cor beton — tulangan hanya ilustrasi; bekisting 2 sisi seperti hitungannya. */
export function concreteBeamModel(kind, params = {}) {
  const L = num(params.length, 4);
  const a = num(params.width, 15) / 100;
  const b = num(params.height, kind === 'sloof' ? 20 : 25) / 100;
  const cover = 0.025;
  const ds = 0.008;
  const dm = 0.012;
  const nStir = countBySpacing(L, 0.15);
  const volume = L * a * b;
  const formworkArea = 2 * b * L;
  const name = kind === 'sloof' ? 'Sloof' : 'Balok';
  const hu = a / 2 - cover - ds / 2;
  const hv = b / 2 - cover - ds / 2;
  const parts = [
    concreteBox({ vertical: false, L, a, b, info: { title: `Beton ${name.toLowerCase()} ${fmtCm(a)} × ${fmtCm(b)}`, lines: [`Panjang ${fmtLen(L)}`, `Volume ${fmtVol(volume)}`] } }),
    ...formworkSides({ vertical: false, L, a, b, info: { title: 'Bekisting 2 sisi (dihitung)', lines: [`2 × ${fmtLen(b)} × ${fmtLen(L)} = ${fmtArea(formworkArea)}`] } }),
    stirrupPart({ vertical: false, L, b, hu, hv, ds, count: nStir, ulir: false, start: cover, end: L - cover, info: { title: 'Begel Ø8 jarak 15 cm (ilustrasi)', lines: [`${nStir} buah`, 'Hitung besi riil di kalkulator Tulangan Besi'] } }),
    ...mainBarParts({ vertical: false, b, hu: hu - ds / 2 - dm / 2, hv: hv - ds / 2 - dm / 2, dm, count: 4, layout: 'beam', s0: cover, s1: L - cover, ulir: true, info: { title: 'Tulangan pokok 4 D12 (ilustrasi)', lines: ['Hitung besi riil di kalkulator Tulangan Besi'] } }),
  ];
  return finalize({
    type: kind,
    title: `${name} ${fmtCm(a)} × ${fmtCm(b)} · panjang ${fmtLen(L)}`,
    parts,
    dims: memberDims(false, L, a, b),
    cut: { axis: 'x', from: 'min' },
    display: { rebar: false, formwork: false },
    legend: [
      { mat: 'concrete', label: 'Beton', value: fmtVol(volume) },
      { mat: 'formwork', label: 'Bekisting 2 sisi', value: fmtArea(formworkArea) },
      { mat: 'rebar', label: 'Tulangan (ilustrasi)', value: `4 D12 · Ø8-150` },
    ],
    stats: { volume, formworkArea, stirrups: nStir },
    note: 'Tulangan hanya ilustrasi; kebutuhan besi riil dihitung di kalkulator Tulangan Besi.',
  });
}

/** Kolom dari kalkulator cor beton — bekisting 4 sisi seperti hitungannya. */
export function concreteColumnModel(params = {}) {
  const a = num(params.width, 20) / 100;
  const b = num(params.depth, 20) / 100;
  const L = num(params.height, 3.5);
  const cover = 0.03;
  const ds = 0.008;
  const dm = 0.012;
  const nStir = countBySpacing(L, 0.15);
  const volume = a * b * L;
  const formworkArea = 2 * (a + b) * L;
  const hu = a / 2 - cover - ds / 2;
  const hv = b / 2 - cover - ds / 2;
  const parts = [
    concreteBox({ vertical: true, L, a, b, info: { title: `Beton kolom ${fmtCm(a)} × ${fmtCm(b)}`, lines: [`Tinggi ${fmtLen(L)}`, `Volume ${fmtVol(volume)}`] } }),
    ...formworkSides({ vertical: true, L, a, b, info: { title: 'Bekisting 4 sisi (dihitung)', lines: [`2 × (${fmtCm(a)} + ${fmtCm(b)}) × ${fmtLen(L)} = ${fmtArea(formworkArea)}`] } }),
    stirrupPart({ vertical: true, L, b, hu, hv, ds, count: nStir, ulir: false, start: cover, end: L - cover, info: { title: 'Begel Ø8 jarak 15 cm (ilustrasi)', lines: [`${nStir} buah`, 'Hitung besi riil di kalkulator Tulangan Besi'] } }),
    ...mainBarParts({ vertical: true, b, hu: hu - ds / 2 - dm / 2, hv: hv - ds / 2 - dm / 2, dm, count: 4, layout: 'column', s0: cover, s1: L - cover, ulir: true, info: { title: 'Tulangan pokok 4 D12 (ilustrasi)', lines: ['Hitung besi riil di kalkulator Tulangan Besi'] } }),
  ];
  return finalize({
    type: 'kolom',
    title: `Kolom ${fmtCm(a)} × ${fmtCm(b)} · tinggi ${fmtLen(L)}`,
    parts,
    dims: memberDims(true, L, a, b),
    cut: { axis: 'y', from: 'max' },
    display: { rebar: false, formwork: false },
    legend: [
      { mat: 'concrete', label: 'Beton', value: fmtVol(volume) },
      { mat: 'formwork', label: 'Bekisting 4 sisi', value: fmtArea(formworkArea) },
      { mat: 'rebar', label: 'Tulangan (ilustrasi)', value: `4 D12 · Ø8-150` },
    ],
    stats: { volume, formworkArea, stirrups: nStir },
    note: 'Tulangan hanya ilustrasi; kebutuhan besi riil dihitung di kalkulator Tulangan Besi.',
  });
}

/* ================================================================== pelat lantai */

/** Profil gelombang bondek (as z, tinggi y) selebar W, menggantung di bawah pelat. */
function deckProfile(W, pitch = 0.2, depth = 0.05, thickness = 0.003) {
  const top = [];
  const ribs = Math.max(1, Math.round(W / pitch));
  const p = W / ribs;
  for (let i = 0; i < ribs; i += 1) {
    const z0 = i * p;
    top.push([z0, 0], [z0 + p * 0.45, 0], [z0 + p * 0.58, -depth], [z0 + p * 0.87, -depth], [z0 + p, 0]);
  }
  const line = top.filter((pt, i) => i === 0 || pt[0] !== top[i - 1][0] || pt[1] !== top[i - 1][1]);
  return [...line, ...line.slice().reverse().map(([z, y]) => [z, y - thickness])];
}

export function slabModel(params = {}) {
  const P = num(params.length, 4);
  const W = num(params.width, 3);
  const t = num(params.thick, 12) / 100;
  const bondek = params.method === 'bondek';
  const area = P * W;
  const volume = area * t;
  const parts = [
    { id: 'slab', kind: 'box', size: [P, t, W], at: [P / 2, t / 2, W / 2], mat: 'concrete', layer: 'concrete', edges: true, info: { title: `Pelat lantai tebal ${fmtCm(t)}`, lines: [`${fmtLen(P)} × ${fmtLen(W)} = ${fmtArea(area)}`, `Volume ${fmtVol(volume)}`] } },
  ];
  const legend = [{ mat: 'concrete', label: 'Beton pelat', value: fmtVol(volume) }];
  const stats = { area, volume };
  if (bondek) {
    const sheets = ceilQty(area / 10);
    parts.push({ id: 'deck', kind: 'extrude', plane: 'zy', profile: deckProfile(W), from: 0, to: P, mat: 'deck', layer: 'formwork', info: { title: 'Bondek (bekisting tetap)', lines: [`${fmtArea(area)} — sesuai hitungan`] } });
    const pitch = 0.15;
    const y = t - 0.035;
    const zs = spread(countBySpacing(W, pitch), 0.04, W - 0.04);
    const xs = spread(countBySpacing(P, pitch), 0.04, P - 0.04);
    const meshInfo = { title: 'Wiremesh M6 jarak 15 cm', lines: [`± ${sheets} lembar (1 lembar ≈ 10 m² efektif)`] };
    parts.push({ id: 'mesh-x', kind: 'bar', path: [[0.04, y, 0], [P - 0.04, y, 0]], radius: 0.003, bend: 0, mat: 'mesh', layer: 'rebar', offsets: zs.map((z) => [0, 0, z]), info: meshInfo });
    parts.push({ id: 'mesh-z', kind: 'bar', path: [[0, y + 0.006, 0.04], [0, y + 0.006, W - 0.04]], radius: 0.003, bend: 0, mat: 'mesh', layer: 'rebar', offsets: xs.map((x) => [x, 0, 0]), info: meshInfo });
    legend.push({ mat: 'deck', label: 'Bondek', value: fmtArea(area) }, { mat: 'mesh', label: 'Wiremesh', value: `${sheets} lembar` });
    Object.assign(stats, { deckArea: area, wiremeshSheets: sheets });
  } else {
    parts.push({ id: 'plywood', kind: 'box', size: [P, FW, W], at: [P / 2, -FW / 2, W / 2], mat: 'formwork', layer: 'formwork', info: { title: 'Bekisting pelat (dihitung)', lines: [`${fmtLen(P)} × ${fmtLen(W)} = ${fmtArea(area)}`] } });
    const joistZ = spread(Math.max(2, Math.round(W / 0.5) + 1), 0.05, W - 0.05);
    parts.push({ id: 'joists', kind: 'box', size: [P, 0.07, 0.05], at: [P / 2, -FW - 0.035, 0], offsets: joistZ.map((z) => [0, 0, z]), mat: 'formwork', layer: 'formwork', info: { title: 'Gelagar bekisting', lines: ['Kayu/hollow penumpu multipleks'] } });
    const propH = 1.6;
    const ats = [];
    for (const x of spread(Math.max(2, Math.round(P / 1.2) + 1), 0.3, P - 0.3)) {
      for (const z of spread(Math.max(2, Math.round(W / 1.2) + 1), 0.3, W - 0.3)) ats.push([x, -FW - 0.07 - propH / 2, z]);
    }
    parts.push({ id: 'props', kind: 'cylinder', radius: 0.024, length: propH, axis: 'y', at: [0, 0, 0], offsets: ats, mat: 'prop', layer: 'formwork', info: { title: 'Perancah / scaffolding', lines: [`${ats.length} titik penyangga (ilustrasi jarak 1,2 m)`] } });
    legend.push({ mat: 'formwork', label: 'Bekisting bawah pelat', value: fmtArea(area) }, { mat: 'prop', label: 'Perancah (ilustrasi)', value: `${ats.length} titik` });
    Object.assign(stats, { formworkArea: area, props: ats.length });
  }
  return finalize({
    type: 'pelat',
    title: `Pelat ${fmtLen(P)} × ${fmtLen(W)} · tebal ${fmtCm(t)} (${bondek ? 'bondek' : 'konvensional'})`,
    parts,
    dims: [
      dim([0, t, W], [P, t, W], [0, 0, 1], 0.35, fmtLen(P)),
      dim([P, t, 0], [P, t, W], [1, 0, 0], 0.35, fmtLen(W)),
      dim([P, 0, W], [P, t, W], [1, 0, 1], 0.12, fmtCm(t)),
    ],
    cut: { axis: 'x', from: 'min' },
    legend,
    stats,
  });
}

/* ================================================================== tangga */

/** Tangga satu lajur + bordes — rumus volume & bekisting sama dengan kalkulator cor beton. */
export function stairsModel(params = {}) {
  const H = num(params.height, 3.6);
  const W = num(params.width, 1);
  const t = num(params.thick, 12) / 100;
  const measured = num(params.run, 0) > 0; // panjang lajur dari denah; tangga lurus tanpa bordes
  const landing = measured && !(Number(params.landing) > 0) ? 0 : num(params.landing, 1);
  const n = Math.max(1, Math.round(H / 0.18));
  const r = H / n;
  const g = measured ? num(params.run, 0) / n : 0.3;
  const run = n * g;
  const slopedLength = Math.sqrt(run ** 2 + H ** 2);
  const theta = Math.atan2(H, run);
  const d = t / Math.cos(theta);
  const bd = landing / W;
  const volume = slopedLength * W * t + n * 0.5 * r * g * W + landing * t;
  const formworkArea = slopedLength * W + landing + n * r * W;

  const profile = [[0, 0]];
  for (let i = 1; i <= n; i += 1) profile.push([(i - 1) * g, i * r], [i * g, i * r]);
  const xj = Math.min(run + bd, ((H - t + d) * g) / r);
  profile.push([run + bd, H], [run + bd, H - t], [xj, H - t], [(d * g) / r, 0]);
  const cleanProfile = profile.filter((pt, i) => i === 0 || Math.hypot(pt[0] - profile[i - 1][0], pt[1] - profile[i - 1][1]) > 1e-6);

  const soffitFrom = [(d * g) / r, 0, 0];
  const soffitTo = [xj, H - t, 0];
  const normal = [-Math.sin(theta), Math.cos(theta), 0];
  const shift = (p, k) => [p[0] - normal[0] * k, p[1] - normal[1] * k, p[2]];
  const fwInfo = { title: 'Bekisting tangga (dihitung)', lines: [`Pelat miring + bordes + ${n} papan optrede = ${fmtArea(formworkArea)}`] };
  const parts = [
    { id: 'stairs', kind: 'extrude', plane: 'xy', profile: cleanProfile, from: -W / 2, to: W / 2, mat: 'concrete', layer: 'concrete', edges: true, info: { title: `Tangga beton ${n} anak tangga`, lines: [`Optrede ${fmtCm(r)} · antrede ${fmtCm(g)}`, `Volume ${fmtVol(volume)}`] } },
    { id: 'soffit', kind: 'beams', items: [{ from: shift(soffitFrom, FW / 2 + GAP), to: shift(soffitTo, FW / 2 + GAP), up: normal }], size: [FW, W], mat: 'formwork', layer: 'formwork', info: fwInfo },
    { id: 'risers', kind: 'box', size: [FW, r, W], at: [-FW / 2 - GAP, r / 2, 0], offsets: Array.from({ length: n }, (_, i) => [i * g, i * r, 0]), mat: 'formwork', layer: 'formwork', info: fwInfo },
  ];
  if (run + bd - xj > 0.01) {
    parts.push({ id: 'landing-soffit', kind: 'box', size: [run + bd - xj, FW, W], at: [(xj + run + bd) / 2, H - t - FW / 2 - GAP, 0], mat: 'formwork', layer: 'formwork', info: fwInfo });
  }
  return finalize({
    type: 'tangga',
    title: `Tangga ${n} anak tangga · tinggi ${fmtLen(H)} · lebar ${fmtLen(W)}`,
    parts,
    dims: [
      dim([run + bd, 0, W / 2], [run + bd, H, W / 2], [1, 0, 0], 0.3, fmtLen(H)),
      dim([0, 0, W / 2], [run, 0, W / 2], [0, 0, 1], 0.35, `${n} × ${fmtCm(g)} = ${fmtLen(run)}`),
      dim([0, 0, -W / 2], [0, 0, W / 2], [-1, 0, 0], 0.3, fmtLen(W)),
      ...(bd > 0 ? [dim([run, H, W / 2], [run + bd, H, W / 2], [0, 1, 0], 0.25, `bordes ${fmtLen(bd)}`)] : []),
    ],
    cut: { axis: 'z', from: 'max' },
    display: { formwork: false },
    view: { az: 0.42, pol: 1.3 },
    legend: [
      { mat: 'concrete', label: 'Beton tangga', value: fmtVol(volume) },
      { mat: 'formwork', label: 'Bekisting', value: fmtArea(formworkArea) },
    ],
    stats: { steps: n, rise: r, going: g, volume, formworkArea },
  });
}

/* ================================================================== pondasi telapak (footplat) */

/** Footplat + leher kolom — jumlah besi sama dengan kalkulator pondasi (anyaman 2 lapis). */
export function footplatModel(params = {}) {
  const P = num(params.fpP, 1);
  const L = num(params.fpL, 1);
  const T = num(params.fpT, 0.25);
  const dXmm = num(params.fpDiaX, 12);
  const dYmm = num(params.fpDiaY, 12);
  const dX = dXmm / 1000;
  const dY = dYmm / 1000;
  const sX = num(params.fpJarakX, 150) / 1000;
  const sY = num(params.fpJarakY, 150) / 1000;
  const cover = Math.min(0.05, T / 4);
  const nX = countBySpacing(L, sX);
  const nY = countBySpacing(P, sY);
  const volumePad = P * L * T;

  const zs = spread(nX, -L / 2 + cover + dX / 2, L / 2 - cover - dX / 2);
  const xs = spread(nY, -P / 2 + cover + dY / 2, P / 2 - cover - dY / 2);
  const xInfo = { title: `Anyaman arah X ${barName(dXmm, true)}-${Math.round(sX * 1000)}`, lines: [`${nX} batang × 2 lapis`, `Panjang ${fmtLen(P)} per batang`] };
  const yInfo = { title: `Anyaman arah Y ${barName(dYmm, true)}-${Math.round(sY * 1000)}`, lines: [`${nY} batang × 2 lapis`, `Panjang ${fmtLen(L)} per batang`] };
  const layerY = [cover + dX / 2, T - cover - dX / 2];
  const parts = [
    { id: 'pad', kind: 'box', size: [P, T, L], at: [0, T / 2, 0], mat: 'concrete', layer: 'concrete', edges: true, info: { title: `Pelat footplat ${fmtLen(P)} × ${fmtLen(L)} × ${fmtCm(T)}`, lines: [`Volume ${fmtVol(volumePad)}`] } },
    { id: 'mesh-x', kind: 'bar', path: [[-P / 2 + cover, 0, 0], [P / 2 - cover, 0, 0]], radius: dX / 2, bend: 0, mat: 'rebar', layer: 'rebar', offsets: layerY.flatMap((y) => zs.map((z) => [0, y, z])), info: xInfo },
    { id: 'mesh-y', kind: 'bar', path: [[0, 0, -L / 2 + cover], [0, 0, L / 2 - cover]], radius: dY / 2, bend: 0, mat: 'rebar', layer: 'rebar', offsets: [cover + dX + dY / 2, T - cover - dX - dY / 2].flatMap((y) => xs.map((x) => [x, y, 0])), info: yInfo },
  ];
  const stats = { nX, nY, meshLayers: 2, volume: volumePad };
  const legend = [
    { mat: 'concrete', label: 'Beton footplat', value: fmtVol(volumePad) },
    { mat: 'rebar', label: `Anyaman ${barName(dXmm, true)}-${Math.round(sX * 1000)} / ${barName(dYmm, true)}-${Math.round(sY * 1000)}`, value: `${nX} + ${nY} btg × 2 lapis` },
  ];
  const dims = [
    dim([-P / 2, 0, L / 2], [P / 2, 0, L / 2], [0, 0, 1], 0.3, fmtLen(P)),
    dim([P / 2, 0, -L / 2], [P / 2, 0, L / 2], [1, 0, 0], 0.3, fmtLen(L)),
    dim([-P / 2, 0, L / 2], [-P / 2, T, L / 2], [-1, 0, 0], 0.25, fmtCm(T)),
  ];
  let top = T;
  if (params.fpTLeher) {
    const ll = num(params.fpLeherLebar, 0.25);
    const lt = num(params.fpLeherTebal, 0.25);
    const lh = num(params.fpLeherTinggi, 0.8);
    const dUmm = num(params.fpLeherDiaUtama, 12);
    const dU = dUmm / 1000;
    const jU = int(params.fpLeherJmlUtama, 4);
    const dSmm = num(params.fpLeherDiaSeng, 8);
    const dS = dSmm / 1000;
    const jarakS = num(params.fpLeherJarakSeng, 150) / 1000;
    const nSeng = countBySpacing(lh, jarakS);
    const hu = Math.max(0.02, (ll - 0.08) / 2);
    const hv = Math.max(0.02, (lt - 0.08) / 2);
    top = T + lh;
    parts.push({ id: 'neck', kind: 'box', size: [ll, lh, lt], at: [0, T + lh / 2, 0], mat: 'concrete', layer: 'concrete', edges: true, info: { title: `Leher kolom ${fmtCm(ll)} × ${fmtCm(lt)}`, lines: [`Tinggi ${fmtLen(lh)}`, `Volume ${fmtVol(ll * lt * lh)}`] } });
    parts.push({ id: 'neck-stirrups', kind: 'bar', path: stirrupPath(hu, hv, dS).map(([u, v]) => [u, 0, v]), radius: dS / 2, bend: Math.max(0.01, 2 * dS), mat: 'rebarPlain', layer: 'rebar', offsets: spread(nSeng, T + 0.04, T + lh - 0.04).map((y) => [0, y, 0]), info: { title: `Sengkang leher Ø${dSmm}-${Math.round(jarakS * 1000)}`, lines: [`${nSeng} buah`, `Keliling ${fmtLen(2 * (ll - 0.08) + 2 * (lt - 0.08))}`] } });
    parts.push({ id: 'neck-main', kind: 'bar', path: [[0, Math.max(cover, T - 0.2), 0], [0, T + lh + 0.2, 0]], radius: dU / 2, bend: 0, mat: 'rebar', layer: 'rebar', offsets: sectionBars(jU, hu - dS / 2 - dU / 2, hv - dS / 2 - dU / 2, 'column').map(({ u, v }) => [u, 0, v]), info: { title: `Tulangan leher ${jU} ${barName(dUmm, true)}`, lines: [`Panjang ${fmtLen(lh + 0.4)} (tinggi leher + 0,40 m)`] } });
    legend.push({ mat: 'rebarPlain', label: `Leher ${jU} ${barName(dUmm, true)} · Ø${dSmm}-${Math.round(jarakS * 1000)}`, value: `${nSeng} sengkang` });
    dims.push(dim([ll / 2, T, -lt / 2], [ll / 2, T + lh, -lt / 2], [1, 0, 0], 0.25, fmtLen(lh)));
    Object.assign(stats, { neckBars: jU, neckStirrups: nSeng });
  }
  let bottom = 0;
  const lk = params.fpTLK ? parseNum(params.fpLKTebal) : 0;
  if (lk > 0) {
    parts.push({ id: 'lean', kind: 'box', size: [P, lk, L], at: [0, -lk / 2, 0], mat: 'lean', layer: 'ground', info: { title: `Lantai kerja ${fmtCm(lk)}`, lines: [`${fmtArea(P * L)} × ${fmtCm(lk)} = ${fmtVol(P * L * lk)}`] } });
    bottom -= lk;
    legend.push({ mat: 'lean', label: 'Lantai kerja', value: fmtCm(lk) });
  }
  const urug = params.fpTUrug ? parseNum(params.fpUrugTebal) : 0;
  if (urug > 0) {
    parts.push({ id: 'sand', kind: 'box', size: [P, urug, L], at: [0, bottom - urug / 2, 0], mat: 'sand', layer: 'ground', info: { title: `Pasir urug ${fmtCm(urug)}`, lines: [`${fmtVol(P * L * urug)}`] } });
    bottom -= urug;
    legend.push({ mat: 'sand', label: 'Pasir urug', value: fmtCm(urug) });
  }
  const galian = params.fpTGalian ? parseNum(params.fpGalianDalam) : 0;
  if (galian > 0) {
    parts.push({ id: 'pit', kind: 'box', size: [P, galian, L], at: [0, bottom + galian / 2, 0], mat: 'soil', layer: 'ground', edges: true, info: { title: `Galian tanah ${fmtLen(galian)}`, lines: [`${fmtArea(P * L)} × ${fmtLen(galian)} = ${fmtVol(P * L * galian)}`] } });
    legend.push({ mat: 'soil', label: 'Galian', value: fmtLen(galian) });
  }
  return finalize({
    type: 'footplat',
    title: `Footplat ${fmtLen(P)} × ${fmtLen(L)} × ${fmtCm(T)}${params.fpTLeher ? ' + leher kolom' : ''}`,
    parts,
    dims,
    cut: { axis: 'z', from: 'max' },
    display: { shell: 'transparent' },
    legend,
    stats: { ...stats, top },
  });
}

/* ================================================================== pondasi batu kali */

export function stripFootingModel(params = {}) {
  const bT = num(params.bkLebarAtas, 0.3);
  const bB = Math.max(bT, num(params.bkLebarBawah, 0.6));
  const H = num(params.bkTinggi, 0.8);
  const aan = params.bkTAan ? parseNum(params.bkAanTebal) : 0;
  const urug = params.bkTUrug ? parseNum(params.bkUrugTebal) : 0;
  const total = parseNum(params.bkPanjang);
  const Ls = total > 0 ? Math.min(total, 2) : 2;
  const y0 = urug + aan;
  const area = ((bT + bB) / 2) * H;
  const random = seeded(Math.round(bT * 1000) * 31 + Math.round(bB * 1000) * 17 + Math.round(H * 1000));
  const half = (h) => bB / 2 + ((bT - bB) / 2) * (h / H);

  const stones = [];
  const addStone = (at, base) => {
    const size = base * (0.8 + random() * 0.45);
    stones.push({
      at,
      size: [size * (0.9 + random() * 0.4), size * (0.7 + random() * 0.3), size * (0.8 + random() * 0.4)],
      rot: [random() * Math.PI, random() * Math.PI, random() * Math.PI],
      shade: 0.78 + random() * 0.4,
    });
  };
  const slope = Math.hypot((bB - bT) / 2, H);
  const rows = Math.max(2, Math.round(slope / 0.2));
  const cols = Math.max(2, Math.round(Ls / 0.21));
  for (const side of [-1, 1]) {
    for (let i = 0; i < rows; i += 1) {
      const h = ((i + 0.5) / rows) * H;
      for (let j = 0; j < cols; j += 1) {
        const x = ((j + 0.5 + (random() - 0.5) * 0.5) / cols) * Ls;
        addStone([Math.min(Ls - 0.05, Math.max(0.05, x)), y0 + h, side * (half(h) - 0.045)], 0.16);
      }
    }
  }
  for (const x of [0.045, Ls - 0.045]) {
    const endRows = Math.max(2, Math.round(H / 0.18));
    for (let i = 0; i < endRows; i += 1) {
      const h = ((i + 0.5) / endRows) * H;
      const w = half(h) - 0.06;
      const n = Math.max(1, Math.round((2 * w) / 0.18));
      for (const z of spread(n, -w + 0.05, w - 0.05)) addStone([x, y0 + h, z + (random() - 0.5) * 0.03], 0.14);
    }
  }
  for (let j = 0; j < cols; j += 1) {
    for (const z of spread(Math.max(1, Math.round(bT / 0.18)), -bT / 2 + 0.07, bT / 2 - 0.07)) addStone([((j + 0.5) / cols) * Ls, y0 + H - 0.045, z], 0.14);
  }

  const volume = area * Ls;
  const parts = [
    { id: 'masonry', kind: 'extrude', plane: 'zy', profile: [[-bB / 2, y0], [bB / 2, y0], [bT / 2, y0 + H], [-bT / 2, y0 + H]], from: 0, to: Ls, mat: 'mortar', layer: 'concrete', edges: true, info: { title: 'Pasangan batu kali', lines: [`Penampang ${fmtArea(area)} (trapesium)`, total > 0 ? `Total ${fmtVol(area * total)} untuk ${fmtLen(total)}` : `Per meter ${fmtVol(area)}`] } },
    { id: 'stones', kind: 'stones', items: stones, mat: 'stone', layer: 'concrete', info: { title: 'Batu kali belah', lines: ['Diikat adukan semen : pasir'] } },
  ];
  const legend = [{ mat: 'stone', label: 'Pasangan batu kali', value: total > 0 ? fmtVol(area * total) : `${fmtVol(area)}/m'` }];
  if (aan > 0) {
    const aanStones = [];
    for (const x of spread(Math.max(2, Math.round(Ls / 0.12)), 0.05, Ls - 0.05)) {
      for (const z of spread(Math.max(2, Math.round(bB / 0.12)), -bB / 2 + 0.05, bB / 2 - 0.05)) {
        aanStones.push({ at: [x + (random() - 0.5) * 0.02, urug + aan / 2, z], size: [0.07 + random() * 0.03, aan * 0.47, 0.06 + random() * 0.03], rot: [0, random() * Math.PI, (random() - 0.5) * 0.3], shade: 0.75 + random() * 0.35 });
      }
    }
    parts.push({ id: 'aan', kind: 'stones', items: aanStones, mat: 'aan', layer: 'ground', info: { title: `Aanstamping ${fmtCm(aan)}`, lines: ['Batu kosong berdiri di bawah pasangan'] } });
    legend.push({ mat: 'aan', label: 'Aanstamping', value: fmtCm(aan) });
  }
  if (urug > 0) {
    parts.push({ id: 'sand', kind: 'box', size: [Ls, urug, bB], at: [Ls / 2, urug / 2, 0], mat: 'sand', layer: 'ground', info: { title: `Pasir urug ${fmtCm(urug)}`, lines: [] } });
    legend.push({ mat: 'sand', label: 'Pasir urug', value: fmtCm(urug) });
  }
  const galianDalam = params.bkTGalian ? parseNum(params.bkGalianDalam) : 0;
  if (galianDalam > 0) {
    const lebar = Math.max(bB, parseNum(params.bkGalianLebar) || bB + 0.2);
    const soilW = 0.5;
    parts.push({ id: 'trench', kind: 'box', size: [Ls, galianDalam, soilW], at: [Ls / 2, galianDalam / 2, 0], offsets: [[0, 0, lebar / 2 + soilW / 2], [0, 0, -(lebar / 2 + soilW / 2)]], mat: 'soil', layer: 'ground', edges: true, info: { title: `Galian ${fmtLen(lebar)} × ${fmtLen(galianDalam)}`, lines: ['Dinding galian (tanah asli)'] } });
    legend.push({ mat: 'soil', label: 'Galian', value: `${fmtLen(lebar)} × ${fmtLen(galianDalam)}` });
  }
  return finalize({
    type: 'batukali',
    title: `Batu kali atas ${fmtCm(bT)} · bawah ${fmtCm(bB)} · tinggi ${fmtLen(H)}`,
    parts,
    dims: [
      dim([Ls, y0 + H, -bT / 2], [Ls, y0 + H, bT / 2], [0, 1, 0], 0.18, fmtCm(bT)),
      dim([Ls, y0, -bB / 2], [Ls, y0, bB / 2], [1, 0, 0], 0.25, fmtCm(bB)),
      dim([0, y0, bB / 2], [0, y0 + H, bB / 2], [0, 0, 1], 0.25 + (bB - bT) / 2, fmtLen(H)),
      dim([0, 0, bB / 2], [Ls, 0, bB / 2], [0, -1, 0], 0.2, total > Ls ? `${fmtLen(Ls)} (dari ${fmtLen(total)})` : fmtLen(Ls)),
    ],
    cut: { axis: 'x', from: 'min' },
    legend,
    stats: { area, shownLength: Ls, stones: stones.length, volume },
    note: total > Ls ? `Ditampilkan potongan ${fmtLen(Ls)} dari total ${fmtLen(total)}.` : '',
  });
}

/* ================================================================== bore pile */

/** Bore pile — jumlah lilitan spiral sama dengan kalkulator (⌈kedalaman / jarak⌉, selimut 7,5 cm). */
export function borepileModel(params = {}) {
  const D = num(params.bpDiameter, 30) / 100;
  const depth = num(params.bpKedalaman, 4);
  const nMain = int(params.bpJmlUtama, 6);
  const dmMm = num(params.bpDiaUtama, 16);
  const dm = dmMm / 1000;
  const lenMain = num(params.bpPanjangUtama, depth);
  const dsMm = num(params.bpDiaSpiral, 8);
  const ds = dsMm / 1000;
  const pitch = num(params.bpJarakSpiral, 200) / 1000;
  const cover = 0.075;
  const rs = Math.max(0.03, D / 2 - cover);
  const rm = Math.max(0.015, rs - ds / 2 - dm / 2);
  const turns = ceilQty(depth / pitch);
  const y0 = -depth + cover;
  const yTop = Math.min(-0.05, y0 + lenMain);
  const helix = [];
  const steps = Math.max(8, ceilQty(((yTop - y0) / pitch) * 20));
  for (let i = 0; i <= steps; i += 1) {
    const f = i / steps;
    const angle = (((yTop - y0) / pitch) * f) * Math.PI * 2;
    helix.push([rs * Math.cos(angle), y0 + (yTop - y0) * f, rs * Math.sin(angle)]);
  }
  const volume = Math.PI * (D / 2) ** 2 * depth;
  const parts = [
    { id: 'pile', kind: 'cylinder', radius: D / 2, length: depth, axis: 'y', at: [0, -depth / 2, 0], mat: 'concrete', layer: 'concrete', info: { title: `Bore pile Ø${fmtCm(D)}`, lines: [`Kedalaman ${fmtLen(depth)}`, `Volume ${fmtVol(volume)} per titik`] } },
    { id: 'main', kind: 'bar', path: [[0, y0, 0], [0, y0 + lenMain, 0]], radius: dm / 2, bend: 0, mat: 'rebar', layer: 'rebar', offsets: Array.from({ length: nMain }, (_, k) => [rm * Math.cos((k / nMain) * Math.PI * 2), 0, rm * Math.sin((k / nMain) * Math.PI * 2)]), info: { title: `Tulangan utama ${nMain} ${barName(dmMm, true)}`, lines: [`Panjang ${fmtLen(lenMain)}`] } },
    { id: 'spiral', kind: 'bar', path: helix, smooth: true, radius: ds / 2, bend: 0, mat: 'rebarPlain', layer: 'rebar', info: { title: `Spiral Ø${dsMm}-${Math.round(pitch * 1000)}`, lines: [`${turns} lilitan × keliling ${fmtLen(Math.PI * Math.max(0, D - 0.15))}`] } },
    { id: 'soil', kind: 'box', size: [D + 1.2, depth + 0.3, D + 1.2], at: [0, -(depth + 0.3) / 2, 0], mat: 'soil', layer: 'ground', edges: true, info: { title: 'Tanah', lines: [`Pengeboran ${fmtLen(depth)}`] } },
  ];
  return finalize({
    type: 'borepile',
    title: `Bore pile Ø${fmtCm(D)} · kedalaman ${fmtLen(depth)}`,
    parts,
    dims: [
      dim([-D / 2, 0, D / 2 + 0.6], [D / 2, 0, D / 2 + 0.6], [0, 1, 0], 0.2, fmtCm(D)),
      dim([-(D / 2 + 0.6), -depth, D / 2 + 0.6], [-(D / 2 + 0.6), 0, D / 2 + 0.6], [-1, 0, 0], 0.25, fmtLen(depth)),
    ],
    cut: { axis: 'z', from: 'max' },
    display: { shell: 'transparent' },
    legend: [
      { mat: 'concrete', label: 'Beton', value: fmtVol(volume) },
      { mat: 'rebar', label: `Utama ${nMain} ${barName(dmMm, true)}`, value: fmtLen(lenMain) },
      { mat: 'rebarPlain', label: `Spiral Ø${dsMm}-${Math.round(pitch * 1000)}`, value: `${turns} lilitan` },
    ],
    stats: { turns, mainBars: nMain, volume },
  });
}

/* ================================================================== rangka tulangan (Kalkulator Tulangan Besi) */

/** Rangka tulangan satu elemen — panjang potong & jumlah memakai rumus kalkulator Tulangan Besi. */
export function rebarCageModel(params = {}) {
  const tipe = params.tipeStruktur || 'kolom';
  const vertical = tipe === 'kolom';
  const L = num(params.panjangElemen, vertical ? 3.5 : 4);
  const n = int(params.pokokQty, 4);
  const dmMm = num(params.pokokDia, 13);
  const dm = dmMm / 1000;
  const ulir = params.pokokTipe !== 'polos';
  const kait = parseNum(params.pokokKait);
  const hasStirrup = params.hasSengkang !== false;
  const sp = num(params.sengkangP, 15) / 100;
  const sl = num(params.sengkangL, 20) / 100;
  const jarak = num(params.sengkangJarak, 15) / 100;
  const dsMm = num(params.sengkangDia, 8);
  const ds = dsMm / 1000;
  const stirrupUlir = params.sengkangTipe === 'ulir';
  const anchor = vertical && params.hasAnchor !== false
    ? { tanam: (num(params.anchorFaktorTanam, 40) * dmMm) / 1000, lewat: (num(params.anchorFaktorLewatan, 40) * dmMm) / 1000 }
    : null;

  // Rumus kalkulator Tulangan Besi (RebarCalculator.handleAddElement)
  const lenMain = L + kait;
  const nStir = hasStirrup ? countBySpacing(L, jarak) : 0;
  const lenStir = 2 * (sp + sl) + 2 * ((10 * dsMm) / 1000);
  const lenAnchor = anchor ? anchor.tanam + anchor.lewat : 0;

  const cover = 0.025;
  const a = sp + 2 * cover + ds;
  const b = sl + 2 * cover + ds;
  const hu = sp / 2;
  const hv = sl / 2;
  const mhu = Math.max(0.01, hu - ds / 2 - dm / 2);
  const mhv = Math.max(0.01, hv - ds / 2 - dm / 2);
  const typeName = { kolom: 'Kolom', balok: 'Balok', sloof: 'Sloof', lainnya: 'Elemen' }[tipe] || 'Elemen';
  const mainInfo = { title: `Tulangan pokok ${n} ${barName(dmMm, ulir)} (${ulir ? 'ulir' : 'polos'})`, lines: [`Panjang potong ${fmtLen(lenMain)} = ${fmtLen(L)} + kait/sambungan ${fmtLen(kait)}`] };
  const parts = [
    concreteBox({ vertical, L, a, b, info: { title: `Selimut beton (perkiraan ${fmtCm(a)} × ${fmtCm(b)})`, lines: ['Ukuran sengkang + selimut 2,5 cm'] } }),
    ...mainBarParts({ vertical, b, hu: mhu, hv: mhv, dm, count: n, layout: vertical ? 'column' : 'beam', s0: vertical ? 0.02 : 0.01, s1: vertical ? L + kait : L - 0.01, hook: vertical ? 0 : kait / 2, ulir, info: mainInfo }),
  ];
  const legend = [{ mat: ulir ? 'rebar' : 'rebarPlain', label: `Pokok ${n} ${barName(dmMm, ulir)}`, value: `${fmtLen(lenMain)}/btg` }];
  if (nStir > 0) {
    parts.push(stirrupPart({ vertical, L, b, hu, hv, ds, count: nStir, ulir: stirrupUlir, start: cover, end: L - cover, info: { title: `Sengkang ${barName(dsMm, stirrupUlir)} jarak ${fmtCm(jarak)}`, lines: [`${nStir} buah = ⌊${fmtLen(L)} / ${fmtCm(jarak)}⌋ + 1`, `Panjang potong ${fmtLen(lenStir)} (keliling + 2 × 10D)`] } }));
    legend.push({ mat: stirrupUlir ? 'rebar' : 'rebarPlain', label: `Sengkang ${barName(dsMm, stirrupUlir)}-${Math.round(jarak * 1000)}`, value: `${nStir} bh · ${fmtLen(lenStir)}` });
  }
  if (anchor) {
    const inward = (x) => x - Math.sign(x) * dm * 1.15;
    parts.push({
      id: 'stek',
      kind: 'bar',
      path: [[0, -anchor.tanam, 0], [0, anchor.lewat, 0]],
      radius: dm / 2,
      bend: 0,
      mat: 'stek',
      layer: 'rebar',
      offsets: sectionBars(n, mhu, mhv, 'column').map(({ u, v }) => [inward(u), 0, inward(v)]),
      info: { title: `Stek / anchor ${n} ${barName(dmMm, ulir)}`, lines: [`Tanam ${fmtLen(anchor.tanam)} + lewatan ${fmtLen(anchor.lewat)} = ${fmtLen(lenAnchor)}`] },
    });
    parts.push({ id: 'base', kind: 'box', size: [a + 0.4, anchor.tanam + 0.1, b + 0.4], at: [0, -(anchor.tanam + 0.1) / 2, 0], mat: 'lean', layer: 'context', edges: true, info: { title: 'Pondasi / sloof di bawah kolom (konteks)', lines: [`Stek ditanam ${fmtLen(anchor.tanam)}`] } });
    legend.push({ mat: 'stek', label: `Stek ${n} ${barName(dmMm, ulir)}`, value: `${fmtLen(lenAnchor)}/btg` });
  }
  const dims = vertical
    ? [
        dim([-a / 2, 0, b / 2], [-a / 2, L, b / 2], [-1, 0, 0], 0.12 + a * 0.5, fmtLen(L)),
        dim([-hu, L, b / 2], [hu, L, b / 2], [0, 1, 0], 0.15, fmtCm(sp)),
        dim([hu, L, -hv], [hu, L, hv], [1, 1, 0], 0.15, fmtCm(sl)),
      ]
    : [
        dim([0, 0, a / 2], [L, 0, a / 2], [0, -1, 0], 0.12 + b * 0.5, fmtLen(L)),
        dim([L, b / 2 - hv, -hu], [L, b / 2 - hv, hu], [1, 0, 0], 0.15, fmtCm(sp)),
        dim([L, b / 2 - hv, hu], [L, b / 2 + hv, hu], [1, 0, 0], 0.15, fmtCm(sl)),
      ];
  return finalize({
    type: 'rebar',
    title: `Rangka ${typeName.toLowerCase()} ${n} ${barName(dmMm, ulir)} · ${nStir > 0 ? `${barName(dsMm, stirrupUlir)}-${Math.round(jarak * 1000)}` : 'tanpa sengkang'} · ${fmtLen(L)}`,
    parts,
    dims,
    cut: vertical ? { axis: 'y', from: 'max' } : { axis: 'x', from: 'min' },
    display: { shell: 'transparent' },
    legend,
    stats: { mainBars: n, mainLength: lenMain, stirrups: nStir, stirrupLength: lenStir, anchors: anchor ? n : 0, anchorLength: lenAnchor },
  });
}

/* ================================================================== atap: studio kuda-kuda */

/**
 * Rangka atap 3D dari studio kuda-kuda: `geometry` = roofTrussGeometry, `takeoff` = roofTrussTakeoff.
 * Kuda-kuda profil C75 dipasang tiap S sepanjang P lengkap dengan ikatan angin, reng, penutup (bawaan tembus pandang
 * agar rangka terlihat), nok, lisplang, talang, serta ring balok + dinding sebagai konteks — mengikuti hitungan studio.
 */
export function roofTrussModel(params = {}) {
  const { geometry, takeoff } = params;
  if (!geometry || !takeoff) return null;
  const L = num(params.L, 8);
  const O = parseNum(params.O);
  const P = num(params.P, 12);
  const S = num(params.S, 1.2);
  const mono = params.trussType === 'monopitch';
  const rad = geometry.rad;
  const pitch = (rad * 180) / Math.PI;
  const H = geometry.H;
  const drop = O * Math.tan(rad);
  const zs = Array.from({ length: takeoff.trussCount }, (_, k) => Math.min(P, k * S));
  const zEnd = zs[zs.length - 1] || P;
  const offsets = zs.map((z) => [0, 0, z]);
  const C75 = [0.075, 0.035];
  const roleName = { top: 'Batang atas (top chord)', bottom: 'Batang bawah (bottom chord)', web: 'Batang pengisi (web)' };
  const parts = ['top', 'bottom', 'web'].map((role) => {
    const members = geometry.members.filter((m) => m.role === role);
    const perTruss = members.reduce((sum, m) => sum + m.len, 0);
    return {
      id: `truss-${role}`,
      kind: 'beams',
      profile: 'C',
      items: members.map((m) => ({ from: [m.x1, m.y1, 0], to: [m.x2, m.y2, 0] })),
      size: C75,
      mat: 'truss',
      layer: 'frame',
      offsets,
      info: { title: `${roleName[role]} · C75`, lines: [`${fmtLen(perTruss)} per kuda-kuda × ${takeoff.trussCount} kuda-kuda`, `Total C75 ${takeoff.c75Batang} batang 6 m (termasuk ikatan angin)`] },
    };
  });

  const slopes = (mono
    ? [{ from: [-O, -drop], to: [L + O, H + drop] }]
    : [
        { from: [-O, -drop], to: [L / 2, H] },
        { from: [L + O, -drop], to: [L / 2, H] },
      ]
  ).map((slope) => {
    const dx = slope.to[0] - slope.from[0];
    const dy = slope.to[1] - slope.from[1];
    const length = Math.hypot(dx, dy);
    const dir = [dx / length, dy / length];
    const normal = dir[0] >= 0 ? [-dir[1], dir[0]] : [dir[1], -dir[0]];
    const at = (s, k = 0) => [slope.from[0] + dir[0] * s + normal[0] * k, slope.from[1] + dir[1] * s + normal[1] * k];
    return { ...slope, length, normal, at };
  });

  // Ikatan angin: 4 lajur memanjang + X-bracing di bentang pertama (takeoff studio: 4 × P + 4 diagonal).
  const under = -(C75[0] / 2 + C75[1] / 2);
  const bracing = [];
  const longitudinal = mono
    ? [slopes[0].at(slopes[0].length / 3, under), slopes[0].at((slopes[0].length * 2) / 3, under)]
    : slopes.map((slope) => slope.at(slope.length / 2, under));
  longitudinal.push([L / 3, -under], [(L * 2) / 3, -under]);
  for (const [x, y] of longitudinal) bracing.push({ from: [x, y, 0], to: [x, y, zEnd], up: [0, 1, 0] });
  const bay = Math.min(S, zEnd);
  const xPairs = mono ? [[0.15, 0.5], [0.5, 0.85]] : [[0.2, 0.8]];
  for (const slope of slopes) {
    for (const [f1, f2] of xPairs) {
      const a = slope.at(slope.length * f1, under);
      const b = slope.at(slope.length * f2, under);
      const up = [slope.normal[0], slope.normal[1], 0];
      bracing.push({ from: [a[0], a[1], 0], to: [b[0], b[1], bay], up }, { from: [b[0], b[1], 0], to: [a[0], a[1], bay], up });
    }
  }
  parts.push({ id: 'bracing', kind: 'beams', profile: 'C', items: bracing, size: C75, mat: 'truss', layer: 'frame', info: { title: 'Ikatan angin & pengaku · C75', lines: [`4 lajur × ${fmtLen(zEnd)} + X-bracing di bentang ujung`] } });

  const zA = -0.6;
  const zB = P + 0.6;
  const rengItems = [];
  const panels = [];
  const fascia = [];
  for (const slope of slopes) {
    const lines = ceilQty(takeoff.slopeLength / takeoff.rengSpacing) + 1;
    for (let j = 0; j < lines; j += 1) {
      const [x, y] = slope.at(Math.min(j * takeoff.rengSpacing, slope.length - 0.02), 0.06);
      rengItems.push({ from: [x, y, zA], to: [x, y, zB], up: [slope.normal[0], slope.normal[1], 0] });
    }
    const [x0, y0] = slope.at(0, 0.095);
    const [x1, y1] = slope.at(slope.length, 0.095);
    panels.push([[x0, y0, zA], [x0, y0, zB], [x1, y1, zB], [x1, y1, zA]]);
    const [fx, fy] = slope.at(0, 0.02);
    fascia.push({ from: [fx, fy, zA], to: [fx, fy, zB], up: [0, 1, 0] });
    for (const z of [zA, zB]) fascia.push({ from: [...slope.at(0, 0.02), z], to: [...slope.at(slope.length, 0.02), z], up: [slope.normal[0], slope.normal[1], 0] });
  }
  parts.push({ id: 'reng', kind: 'beams', items: rengItems, size: [0.032, 0.045], mat: 'reng', layer: 'frame', info: { title: `Reng R32 jarak ${fmtCm(takeoff.rengSpacing)}`, lines: [`${takeoff.totalRengLines} jalur × ${fmtLen(takeoff.effectiveRoofLength)}`, `${takeoff.rengBatang} batang (6 m)`] } });
  const cover = COVERINGS[params.coveringType] || 'roofMetal';
  panels.forEach((points, i) => parts.push({ id: `cover-${i}`, kind: 'panel', points, thickness: 0.012, mat: cover, layer: 'covering', info: { title: MATERIALS[cover].label, lines: [`Luas penutup ${fmtArea(takeoff.roofArea)}`] } }));
  const legend = [
    { mat: 'truss', label: 'C75 kuda-kuda + ikatan', value: `${takeoff.c75Batang} btg` },
    { mat: 'reng', label: 'Reng R32', value: `${takeoff.rengBatang} btg` },
    { mat: cover, label: MATERIALS[cover].label, value: fmtArea(takeoff.roofArea) },
  ];
  if (!mono && takeoff.ridgeMeters > 0) {
    const half = Math.min(takeoff.ridgeMeters, zB - zA) / 2;
    parts.push({ id: 'ridge', kind: 'cylinder', radius: 0.09, length: half * 2, axis: 'z', at: [L / 2, H + 0.115, (zA + zB) / 2], mat: 'ridge', layer: 'accessories', info: { title: `Nok ${takeoff.nokTypeName || ''}`.trim(), lines: [`${fmtLen(takeoff.ridgeMeters)} → ${takeoff.nokPieces} ${takeoff.nokUnitLabel || 'buah'}`] } });
    legend.push({ mat: 'ridge', label: 'Nok', value: `${takeoff.nokPieces} ${takeoff.nokUnitLabel || 'bh'}` });
  }
  if (takeoff.lisplangLembar > 0) {
    parts.push({ id: 'fascia', kind: 'beams', items: fascia, size: [0.2, 0.02], mat: 'fascia', layer: 'accessories', info: { title: `Lisplang ${takeoff.lisplangTypeName || ''}`.trim(), lines: [`${fmtLen(takeoff.lisplangMeters)} → ${takeoff.lisplangLembar} ${takeoff.lisplangUnitLabel || 'lembar'}`] } });
    legend.push({ mat: 'fascia', label: 'Lisplang', value: `${takeoff.lisplangLembar} ${takeoff.lisplangUnitLabel || 'lbr'}` });
  }
  if (takeoff.talangMeters > 0) {
    const eaves = slopes.map((slope) => [slope.from[0] + (slope.from[0] < L / 2 ? -0.07 : 0.07), slope.from[1] - 0.06]);
    const sides = params.talangLoc === 'front_only' || params.talangLoc === 'back_only' || mono ? eaves.slice(0, 1) : eaves;
    const each = Math.min(zB - zA, takeoff.talangMeters / sides.length);
    parts.push({ id: 'gutter', kind: 'beams', items: sides.map(([x, y]) => ({ from: [x, y, zA], to: [x, y, zA + each], up: [0, 1, 0] })), size: [0.1, 0.12], mat: 'gutter', layer: 'accessories', info: { title: `Talang ${takeoff.talangTypeName || ''}`.trim(), lines: [`${fmtLen(takeoff.talangMeters)} → ${takeoff.talangBatang} batang`] } });
    legend.push({ mat: 'gutter', label: 'Talang', value: `${takeoff.talangBatang} btg` });
  }
  parts.push({ id: 'ringbalk', kind: 'box', size: [0.15, 0.2, P + 0.15], at: [0, -0.1, P / 2], offsets: [[0, 0, 0], [L, 0, 0]], mat: 'concrete', layer: 'context', info: { title: 'Ring balok (tumpuan kuda-kuda)', lines: ['Konteks — tidak dihitung di studio'] } });
  parts.push({ id: 'walls', kind: 'box', size: [L, 2.8, P], at: [L / 2, -1.6, P / 2], mat: 'wall', layer: 'context', edges: true, info: { title: 'Bangunan (konteks)', lines: [`Bentang ${fmtLen(L)} × panjang ${fmtLen(P)}`] } });
  const typeName = { fink: 'Fink', howe: 'Howe', pratt: 'Pratt', king_post: 'King post', queen_post: 'Queen post', monopitch: 'Monopitch (sandar)' }[params.trussType] || 'kuda-kuda';
  return finalize({
    type: 'roofTruss',
    title: `Rangka ${typeName} · bentang ${fmtLen(L)} · ${formatNumber(pitch, 0)}° · ${takeoff.trussCount} kuda-kuda @ ${fmtLen(S)}`,
    parts,
    dims: [
      // Bentang, tinggi & sudut di gevel depan (menghadap kamera pada tampilan awal).
      dim([0, 0, zB], [L, 0, zB], [0, 0, 1], 0.6, `bentang ${fmtLen(L)}`),
      dim([L + O, -drop, 0], [L + O, -drop, P], [1, 0, 0], 0.6, `panjang ${fmtLen(P)}`),
      dim([mono ? L : L / 2, 0, zB], [mono ? L : L / 2, H, zB], [0, 0, 1], 0.9, `tinggi ${fmtLen(H)}`),
    ],
    labels: [{ at: [mono ? L : L / 2, H + 0.55, zB], text: `${formatNumber(pitch, 0)}°` }],
    cut: { axis: 'z', from: 'min' },
    shell: { layer: 'covering', label: 'Penutup' },
    display: { shell: 'transparent', context: true },
    legend,
    stats: { trusses: takeoff.trussCount, rengLines: rengItems.length, c75: takeoff.c75Batang, bracing: bracing.length },
  });
}

/* ================================================================== atap: mode standar */

/** Massa atap pelana / limasan / miring / datar dari kalkulator atap standar (`calc` = roofQuantities). */
export function roofModel(params = {}) {
  const l = num(params.lVal, 12);
  const w = num(params.wVal, 8);
  const o = parseNum(params.oVal);
  const pitch = Math.min(60, Math.max(0, parseNum(params.pVal)));
  const type = params.roofType || 'pelana';
  const t = Math.tan((pitch * Math.PI) / 180);
  const X = l / 2 + o;
  const Z = w / 2 + o;
  const ye = -o * t;
  const cover = COVERINGS[params.coveringType] || 'roofMetal';
  const calc = params.calc || {};
  const units = Math.max(1, Math.round(parseNum(params.units)) || 1);
  const parts = [{ id: 'walls', kind: 'box', size: [l, 3, w], at: [0, -1.5, 0], mat: 'wall', layer: 'context', edges: true, info: { title: 'Bangunan (konteks)', lines: [`${fmtLen(l)} × ${fmtLen(w)}`] } }];
  const coverInfo = { title: calc.coveringDesc || MATERIALS[cover].label, lines: [`Luas miring ${fmtArea(calc.slopedArea || 0)}`, calc.coveringQty ? `${formatNumber(calc.coveringQty, 0)} ${calc.coveringUnit || ''}`.trim() : ''].filter(Boolean) };
  const panel = (id, points) => parts.push({ id, kind: 'panel', points, thickness: 0.02, mat: cover, layer: 'covering', info: coverInfo });
  const ridgeItems = [];
  const fasciaItems = [];
  const eave = (a, b) => fasciaItems.push({ from: a, to: b, up: [0, 1, 0] });
  let ridgeY = 0;
  if (type === 'pelana') {
    ridgeY = (w / 2) * t;
    panel('roof-front', [[-X, ye, Z], [X, ye, Z], [X, ridgeY, 0], [-X, ridgeY, 0]]);
    panel('roof-back', [[-X, ye, -Z], [-X, ridgeY, 0], [X, ridgeY, 0], [X, ye, -Z]]);
    ridgeItems.push({ from: [-X, ridgeY + 0.04, 0], to: [X, ridgeY + 0.04, 0] });
    eave([-X, ye - 0.08, Z], [X, ye - 0.08, Z]);
    eave([-X, ye - 0.08, -Z], [X, ye - 0.08, -Z]);
    for (const x of [-X, X]) {
      fasciaItems.push({ from: [x, ye - 0.08, Z], to: [x, ridgeY - 0.08, 0], up: [0, 1, 0] });
      fasciaItems.push({ from: [x, ye - 0.08, -Z], to: [x, ridgeY - 0.08, 0], up: [0, 1, 0] });
      parts.push({ id: `gable${x > 0 ? 'R' : 'L'}`, kind: 'panel', points: [[x > 0 ? l / 2 : -l / 2, 0, -w / 2], [x > 0 ? l / 2 : -l / 2, 0, w / 2], [x > 0 ? l / 2 : -l / 2, ridgeY, 0]], thickness: 0.15, mat: 'wall', layer: 'context', info: { title: 'Dinding gevel (konteks)', lines: [] } });
    }
  } else if (type === 'limasan') {
    ridgeY = ye + Z * t;
    const xr = Math.max(0, X - Z);
    panel('roof-front', [[-X, ye, Z], [X, ye, Z], [xr, ridgeY, 0], [-xr, ridgeY, 0]]);
    panel('roof-back', [[X, ye, -Z], [-X, ye, -Z], [-xr, ridgeY, 0], [xr, ridgeY, 0]]);
    panel('roof-left', [[-X, ye, -Z], [-X, ye, Z], [-xr, ridgeY, 0]]);
    panel('roof-right', [[X, ye, Z], [X, ye, -Z], [xr, ridgeY, 0]]);
    if (xr > 0) ridgeItems.push({ from: [-xr, ridgeY + 0.04, 0], to: [xr, ridgeY + 0.04, 0] });
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) ridgeItems.push({ from: [sx * X, ye + 0.04, sz * Z], to: [sx * xr, ridgeY + 0.04, 0] });
    eave([-X, ye - 0.08, Z], [X, ye - 0.08, Z]);
    eave([-X, ye - 0.08, -Z], [X, ye - 0.08, -Z]);
    eave([-X, ye - 0.08, -Z], [-X, ye - 0.08, Z]);
    eave([X, ye - 0.08, -Z], [X, ye - 0.08, Z]);
  } else if (type === 'miring') {
    const yb = ye + 2 * Z * t;
    ridgeY = yb;
    panel('roof', [[-X, ye, Z], [X, ye, Z], [X, yb, -Z], [-X, yb, -Z]]);
    eave([-X, ye - 0.08, Z], [X, ye - 0.08, Z]);
    eave([-X, yb - 0.08, -Z], [X, yb - 0.08, -Z]);
  } else {
    parts.push({ id: 'roof', kind: 'box', size: [2 * X, 0.12, 2 * Z], at: [0, 0.06, 0], mat: 'concrete', layer: 'covering', edges: true, info: { title: 'Atap datar (dak beton)', lines: [`${fmtArea(4 * X * Z)}`] } });
  }
  if (ridgeItems.length) parts.push({ id: 'ridge', kind: 'beams', items: ridgeItems, size: [0.09, 0.16], mat: 'ridge', layer: 'accessories', info: { title: 'Nok / bubungan', lines: [calc.nokQty ? `${formatNumber(calc.nokQty, 0)} keping` : ''].filter(Boolean) } });
  if (fasciaItems.length) parts.push({ id: 'fascia', kind: 'beams', items: fasciaItems, size: [0.2, 0.02], mat: 'fascia', layer: 'accessories', info: { title: 'Lisplang', lines: [calc.lisplangQty ? `${formatNumber(calc.lisplangQty, 0)} lembar` : ''].filter(Boolean) } });
  const typeName = { pelana: 'pelana', limasan: 'limasan', miring: 'miring (sandar)', datar: 'datar' }[type] || type;
  return finalize({
    type: 'roof',
    title: `Atap ${typeName} ${fmtLen(l)} × ${fmtLen(w)} · ${formatNumber(pitch, 0)}° · tritisan ${fmtLen(o)}`,
    parts,
    dims: [
      dim([-l / 2, -3, w / 2], [l / 2, -3, w / 2], [0, 0, 1], 0.6, fmtLen(l)),
      dim([l / 2, -3, -w / 2], [l / 2, -3, w / 2], [1, 0, 0], 0.6, fmtLen(w)),
      ...(o > 0 ? [dim([l / 2, ye, w / 2], [l / 2, ye, Z], [0, -1, 0], 0.3, `tritisan ${fmtLen(o)}`)] : []),
    ],
    labels: type === 'datar' ? [] : [{ at: [0, ridgeY + 0.5, 0], text: `${formatNumber(pitch, 0)}°` }],
    cut: { axis: 'x', from: 'min' },
    shell: { layer: 'covering', label: 'Penutup' },
    legend: [
      { mat: cover, label: calc.coveringDesc || MATERIALS[cover].label, value: calc.coveringQty ? `${formatNumber(calc.coveringQty, 0)} ${calc.coveringUnit || ''}`.trim() : fmtArea(calc.slopedArea || 0) },
      ...(calc.nokQty ? [{ mat: 'ridge', label: 'Nok', value: `${formatNumber(calc.nokQty, 0)} keping` }] : []),
      ...(calc.lisplangQty ? [{ mat: 'fascia', label: 'Lisplang', value: `${formatNumber(calc.lisplangQty, 0)} lembar` }] : []),
    ],
    stats: { slopedArea: calc.slopedArea || 0, ridgeHeight: ridgeY },
    note: units > 1 ? `Jumlah bahan untuk ${units} unit cluster; pratinjau menampilkan 1 unit.` : '',
  });
}

/* ================================================================== pintu masuk */

/** Model untuk jenis pratinjau tertentu; null bila jenis tidak dikenal. */
export function buildStructureModel(type, params = {}) {
  switch (type) {
    case 'sloof':
    case 'balok':
      return concreteBeamModel(type, params);
    case 'kolom':
      return concreteColumnModel(params);
    case 'pelat':
      return slabModel(params);
    case 'tangga':
      return stairsModel(params);
    case 'footplat':
      return footplatModel(params);
    case 'batukali':
      return stripFootingModel(params);
    case 'borepile':
      return borepileModel(params);
    case 'rebar':
      return rebarCageModel(params);
    case 'roofTruss':
      return roofTrussModel(params);
    case 'roof':
      return roofModel(params);
    default:
      return null;
  }
}
