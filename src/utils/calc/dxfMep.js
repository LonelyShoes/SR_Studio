/**
 * DXF → denah MEP (murni): mengenali blok simbol & layer jalur, memisahkan denah yang berjajar dalam satu berkas,
 * lalu menyusun titik, sirkuit, garis terukur, tinggi pasang (dari teks di dekat simbol), dan latar dinding.
 */
import { UNIT_SCALE, walkDxf } from './dxf.js';
import { findWallPlans, wallsAround } from './dxfWalls.js';
import { columnsFromPaths } from './planColumns.js';
import { tagsFromTexts } from './planRooms.js';
import { POINT_TYPES, PIPES, cm, emptyLayout, nearestOnSegment, newId, normalizeLayout } from './mepLayout.js';

const PLUMBING = /^P[-_]|PLUMB|SANIT|AIR|PIPA/i;
const word = (pattern) => new RegExp(`(^|[^A-Z])(${pattern})(?![A-Z])`, 'i');

const BLOCK_RULES = [
  [/KWH|TIANG|ARDE|GROUND|PANAH|ARROW|NORTH|UTARA/i, ''],
  [/SAKLAR|SWITCH/i, (name) => (/3|TRIPLE/i.test(name) ? 'saklar3' : /2|GANDA|DOBEL|DOUBLE|SERI/i.test(name) ? 'saklar2' : 'saklar1')],
  [/LAMPU|LAMP|DOWNLIGHT|LIGHT|LUMINAIRE/i, 'lampu'],
  [/PANEL|MDP|SDP/i, 'panel'],
  [word('PHB|MCB|DB'), 'panel'],
];
const POWER_RULES = [
  [/(KONTAK|SOCKET|OUTLET|KK|SK).*AC(?![A-Z])/i, 'skAc'],
  [/KONTAK|SOCKET|OUTLET/i, 'sk'],
  [word('KK|SK|STK'), 'sk'],
];
const WATER_RULES = [
  [/MESIN.?CUCI|WASHING/i, 'mesinCuci'],
  [/KRAN|KERAN|FAUCET/i, 'kran'],
  [word('KR|TAP'), 'kran'],
  [/FLOOR.?DRAIN/i, 'floorDrain'],
  [word('FD'), 'floorDrain'],
  [/WASTAFEL|LAVATOR|BASIN/i, 'wastafel'],
  [/JONGKOK|SQUAT/i, 'closetJongkok'],
  [/KLOSET|CLOSET|TOILET/i, 'closetDuduk'],
  [word('WC'), 'closetDuduk'],
  [/SHOWER/i, 'shower'],
  [/SINK|BAK.?CUCI/i, 'sink'],
  [/SEPTIC|SEPTIK|BIOTANK|BIOFIL/i, 'septic'],
  [/BAK.?KONTROL/i, 'bakKontrol'],
  [word('BK'), 'bakKontrol'],
  [/METER|TOREN|TANDON|TANGKI|POMPA|PDAM/i, 'sumber'],
  [/TITIK/i, 'auto'],
];

/** Tebakan jenis titik dari nama blok & layernya; '' = abaikan. 'auto' = titik buangan (jenis dari pipanya). */
export function guessBlock(name, layer) {
  // Perabot arsitektur (mis. gambar mesin cuci) bukan titik instalasi.
  if (/FURN|PERABOT|MEBEL/i.test(layer)) return '';
  const plumbing = PLUMBING.test(name) || PLUMBING.test(layer);
  const rules = plumbing ? [BLOCK_RULES[0], ...WATER_RULES] : [...BLOCK_RULES, ...POWER_RULES, ...WATER_RULES.slice(0, -1)];
  for (const [pattern, type] of rules) if (pattern.test(name)) return typeof type === 'function' ? type(name) : type;
  return '';
}

/** Peran layer garis: 'listrik' | 'ab' | 'ak' | 'abk' | 'dinding' | 'pintu' | 'jendela' | 'kolom' | 'latar' | ''. */
export function guessLayer(layer) {
  if (/ANNO|TEXT|TEKS|DIM|HATCH|SECT|DETL|DETAIL|GRID|TITLE|FOND|ELEV/i.test(layer)) return '';
  if (word('ABK').test(layer) || /BEKAS|GREY|GRAY|WASTE/i.test(layer)) return 'abk';
  if (word('AK').test(layer) || /KOTOR|TINJA|SOIL|BLACK.?WATER/i.test(layer)) return 'ak';
  if (word('AB|CW|DCW').test(layer) || /BERSIH|COLD.?WATER/i.test(layer)) return 'ab';
  if (/CIRC|SIRKUIT|KABEL|CABLE|WIR(E|ING)|INSTALASI.?LISTRIK|JALUR.?LISTRIK/i.test(layer)) return 'listrik';
  if (/WALL|DINDING|TEMBOK/i.test(layer)) return 'dinding';
  if (/DOOR|PINTU/i.test(layer)) return 'pintu';
  if (/WIND|JENDELA|GLAZ|ROSTER/i.test(layer)) return 'jendela';
  if (/COLS|KOLOM|COLUMN/i.test(layer) || word('COL').test(layer)) return 'kolom';
  return '';
}

export const defaultMapping = (items) => Object.fromEntries(items.map((item) => [item.key, item.guess]));

/** Isi gambar: blok/lingkaran per nama+layer dan garis per layer, dengan tebakan perannya. */
export function inventory(dxf) {
  const blocks = new Map();
  const layers = new Map();
  const symbols = [];
  const texts = [];
  walkDxf(dxf, (entity) => {
    if (entity.k === 'path') {
      const row = layers.get(entity.l) || { key: entity.l, name: entity.l, n: 0 };
      row.n += 1;
      layers.set(entity.l, row);
    } else if (entity.k === 'text') {
      texts.push(entity);
    } else {
      const circle = entity.k === 'circle';
      const name = circle ? 'Lingkaran' : entity.b;
      if (!circle && name.startsWith('*')) return;
      const key = `${name}|${entity.l}`;
      const guess = circle ? '' : guessBlock(name, entity.l);
      const row = blocks.get(key) || { key, name, layer: entity.l, n: 0, guess };
      row.n += 1;
      blocks.set(key, row);
      symbols.push({ key, x: entity.x, y: entity.y });
    }
  });
  const byCount = (a, b) => b.n - a.n || a.name.localeCompare(b.name);
  return {
    symbols,
    texts,
    blocks: [...blocks.values()].sort(byCount),
    layers: [...layers.values()].map((row) => ({ ...row, guess: guessLayer(row.name) })).sort(byCount),
    scale: UNIT_SCALE[dxf.units] || null,
  };
}

/** Satuan gambar tanpa keterangan: ditebak dari bentang isinya (rumah ± 5–100 m). */
export function guessScale(points) {
  if (points.length < 2) return 0.001;
  const xs = points.map((p) => p[0]).sort((a, b) => a - b);
  const span = xs[Math.floor(xs.length * 0.9)] - xs[Math.floor(xs.length * 0.1)];
  return span > 1000 ? 0.001 : span > 200 ? 0.01 : 1;
}

const LINE_ROLES = new Set(['listrik', 'ab', 'ak', 'abk']);

/** Garis per peran jaringan & latar, dalam meter. */
function collectPaths(dxf, layerMap, scale) {
  const lines = [];
  const backdrop = [];
  walkDxf(dxf, (entity) => {
    if (entity.k !== 'path') return;
    const role = layerMap[entity.l];
    if (!role) return;
    const path = entity.p.map(([x, y]) => [x * scale, y * scale]);
    if (LINE_ROLES.has(role)) lines.push({ role, layer: entity.l, p: path });
    else backdrop.push({ role, wall: role === 'dinding', p: path });
  });
  return { lines, backdrop };
}

const CELL = 3;

/** Denah-denah terpisah dalam satu berkas: kelompok simbol & jalur yang berjarak > ± 3 m satu sama lain. */
export function findPlans(inv, dxf, blockMap, layerMap, scale) {
  const { lines, backdrop } = collectPaths(dxf, layerMap, scale);
  const symbols = inv.symbols.filter((s) => blockMap[s.key]).map((s) => ({ type: blockMap[s.key], x: s.x * scale, y: s.y * scale }));
  const cells = new Map();
  const put = (x, y, item) => {
    const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    const cell = cells.get(key) || { items: new Set(), x: Math.floor(x / CELL), y: Math.floor(y / CELL) };
    cell.items.add(item);
    cells.set(key, cell);
  };
  symbols.forEach((s) => put(s.x, s.y, s));
  lines.forEach((line) => line.p.forEach((p, i) => {
    const from = line.p[i - 1] || p;
    const steps = Math.min(500, Math.max(1, Math.ceil(Math.hypot(p[0] - from[0], p[1] - from[1]))));
    for (let k = 1; k <= steps; k += 1) put(from[0] + ((p[0] - from[0]) * k) / steps, from[1] + ((p[1] - from[1]) * k) / steps, line);
  }));
  const plans = [];
  const seen = new Set();
  for (const key of cells.keys()) {
    if (seen.has(key)) continue;
    const items = new Set();
    const stack = [key];
    seen.add(key);
    while (stack.length) {
      const cell = cells.get(stack.pop());
      cell.items.forEach((item) => items.add(item));
      for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) {
        const next = `${cell.x + dx},${cell.y + dy}`;
        if (cells.has(next) && !seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    const all = [...items];
    const own = { symbols: all.filter((item) => item.type), lines: all.filter((item) => item.role) };
    if (own.symbols.length === 0) continue;
    const coords = [...own.symbols.map((s) => [s.x, s.y]), ...own.lines.flatMap((line) => line.p)];
    const box = coords.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
    plans.push({ ...own, box, groups: planGroups(own) });
  }
  plans.sort((a, b) => b.symbols.length - a.symbols.length);
  return { plans, backdrop };
}

function planGroups({ symbols, lines }) {
  const groups = new Set();
  symbols.forEach((s) => groups.add(s.type === 'auto' ? 'air' : POINT_TYPES[s.type].group));
  lines.forEach((line) => groups.add(line.role === 'listrik' ? 'listrik' : 'air'));
  return ['listrik', 'air'].filter((g) => groups.has(g));
}

/** Denah arsitektur (dinding, pintu, jendela) dalam gambar, untuk kalkulator dinding. */
export function findArchitecture(dxf, layerMap, scale) {
  const { backdrop } = collectPaths(dxf, layerMap, scale);
  return { plans: findWallPlans(backdrop), backdrop };
}

/** Memotong ruas ke kotak (Liang–Barsky); null bila di luar. */
function clipSegment([x1, y1], [x2, y2], [minX, minY, maxX, maxY]) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - minX], [dx, maxX - x1], [-dy, y1 - minY], [dy, maxY - y1]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  return t0 < t1 ? [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy] : null;
}

export const MAX_BACKDROP = 600;
const BACKDROP_MARGIN = 1.2;
/** Ruas yang menyentuh area diambil utuh sampai sejauh ini, supaya dinding dua denah yang sama tetap bisa dicocokkan. */
const BACKDROP_OVERHANG = 6;

function buildBackdrop(backdrop, box) {
  const grow = (by) => [box[0] - by, box[1] - by, box[2] + by, box[3] + by];
  const area = grow(BACKDROP_MARGIN);
  const outer = grow(BACKDROP_MARGIN + BACKDROP_OVERHANG);
  const seen = new Set();
  const segments = [];
  for (const { wall, p } of backdrop) {
    for (let i = 1; i < p.length; i += 1) {
      const clipped = clipSegment(p[i - 1], p[i], area) && clipSegment(p[i - 1], p[i], outer);
      if (!clipped) continue;
      const seg = clipped.map((v) => Math.round(v * 100));
      const length = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]);
      if (length < 5) continue;
      const key = [seg.slice(0, 2).join(), seg.slice(2).join()].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      segments.push({ wall, seg, length });
    }
  }
  segments.sort((a, b) => Number(b.wall) - Number(a.wall) || b.length - a.length);
  const kept = segments.slice(0, MAX_BACKDROP);
  return { w: kept.filter((s) => s.wall).flatMap((s) => s.seg), d: kept.filter((s) => !s.wall).flatMap((s) => s.seg) };
}

/** Tinggi pasang dari teks: "110" (cm), "+0.80" / "KR +0.80" (m). null bila bukan tinggi. */
export function heightFromText(text) {
  const match = /(?:^|\s)(\+)?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(m|cm)?$/i.exec(text.trim());
  if (!match) return null;
  const value = parseFloat(match[2].replace(',', '.'));
  const unit = match[3]?.toLowerCase();
  if (unit === 'cm' || (!unit && value >= 10)) return value >= 10 && value <= 400 ? cm(value / 100) : null;
  return (unit === 'm' || match[1] || /[.,]/.test(match[2])) && value <= 6 ? cm(value) : null;
}

/** Diameter dari teks pipa, mis. 'Ø1/2"', 'Ø1 1/2"', 'Ø4" (i 2%)' → inci. */
export function diameterFromText(text) {
  const match = /Ø?\s*(\d+)(?:\s*[- ]?\s*(\d)\/(\d))?\s*(?:"|''|inch|inci)|Ø?\s*(\d)\/(\d)\s*(?:"|''|inch|inci)/i.exec(text);
  if (!match) return null;
  // "1/2" terbaca lewat cabang pertama hanya bila diawali bilangan bulat; pecahan murni lewat cabang kedua.
  const pure = /(^|[^\d/ ])\s*(\d)\/(\d)\s*(?:"|''|inch|inci)/i.exec(text);
  if (pure) return Number(pure[2]) / Number(pure[3]);
  return Number(match[1] || 0) + (match[3] ? Number(match[2]) / Number(match[3]) : match[5] ? Number(match[4]) / Number(match[5]) : 0);
}

const distance = (p, x, y) => Math.hypot(p.x - x, p.y - y);
const pathDistance = (path, xy) => path.reduce((best, p, i) => (i ? Math.min(best, nearestOnSegment(xy, [...path[i - 1], ...p]).d) : best), Infinity);
const isLighting = (type) => type === 'lampu' || type.startsWith('saklar');
const LIGHT_LAYER = /LITE|LAMPU|LIGHT|PENERANGAN|LTG/i;
const POWER_LAYER = /POWR|POWER|KONTAK|DAYA|SOCKET/i;
const CIRCUIT_TEXT = /^(?:G|GR|GRUP|GROUP|C|R|S|T|MCB)?[-.\s]?\d{1,2}$/i;
const REACH = 0.35;

/** Garis satu layer listrik → sirkuit. Beberapa kode (G1, G3) pada layer sama memisahkan garis menurut kode terdekat. */
function splitCircuits(lines, texts) {
  const out = new Map();
  for (const layer of [...new Set(lines.map((line) => line.layer))]) {
    const own = lines.filter((line) => line.layer === layer);
    const codes = texts.filter((t) => t.l === layer && CIRCUIT_TEXT.test(t.s));
    const distinct = [...new Set(codes.map((t) => t.s.toUpperCase()))];
    // Kelompok garis yang saling bersambung; kode terdekat berlaku untuk satu kelompok.
    const group = own.map((_, i) => i);
    const root = (i) => (group[i] === i ? i : (group[i] = root(group[i])));
    if (distinct.length > 1) {
      own.forEach((a, i) => own.forEach((b, j) => {
        if (j > i && [a.p[0], a.p.at(-1)].some((p) => [b.p[0], b.p.at(-1)].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.25))) group[root(j)] = root(i);
      }));
    }
    const nameOf = (i) => {
      if (distinct.length < 2) return distinct[0] || '';
      const members = own.filter((_, j) => root(j) === root(i));
      return codes.reduce((best, t) => {
        const d = Math.min(...members.map((line) => pathDistance(line.p, [t.x, t.y])));
        return !best || d < best.d ? { d, s: t.s.toUpperCase() } : best;
      }, null).s;
    };
    own.forEach((line, i) => {
      const code = nameOf(i);
      const key = `${layer}|${code}`;
      const entry = out.get(key) || { layer, code, lines: [] };
      entry.lines.push(line);
      out.set(key, entry);
    });
  }
  return [...out.values()];
}

/**
 * Satu denah hasil findPlans → denah MEP. `texts` dari inventory (satuan gambar), `heights`: pakai tinggi dari teks.
 * `wallPlans` (dari findArchitecture) melengkapi denah instalasi dengan dinding & bukaan di tempat yang sama.
 * @returns {{layout, heights: number, groups: string[]}}
 */
export function importPlan(plan, backdrop, inv, { scale, heights = true, wallPlans = [] } = {}) {
  const area = [plan.box[0] - 1, plan.box[1] - 1, plan.box[2] + 1, plan.box[3] + 1];
  const texts = inv.texts.map((t) => ({ ...t, x: t.x * scale, y: t.y * scale })).filter((t) => t.x >= area[0] && t.x <= area[2] && t.y >= area[1] && t.y <= area[3]);
  const layout = { ...emptyLayout(), circuits: [], bg: buildBackdrop(backdrop, plan.box) };
  const structure = plan.walls ? plan : wallsAround(wallPlans, plan.box);
  layout.wl = structure.walls.map((w) => ({ i: newId('w'), ...w, x: 1 }));
  layout.op = structure.openings.map((o) => ({ i: newId('o'), ...o }));
  layout.rm = tagsFromTexts(layout, texts);
  const within = ({ x, y }) => x >= plan.box[0] - 0.5 && x <= plan.box[2] + 0.5 && y >= plan.box[1] - 0.5 && y <= plan.box[3] + 0.5;
  layout.co = columnsFromPaths(backdrop.filter((b) => b.role === 'kolom' && within({ x: b.p[0][0], y: b.p[0][1] })).map((b) => b.p));

  /* Titik */
  const pipeLines = plan.lines.filter((line) => PIPES[line.role]);
  for (const symbol of plan.symbols) {
    let type = symbol.type;
    if (type === 'auto') {
      const nearest = pipeLines.filter((line) => line.role !== 'ab').map((line) => ({ role: line.role, d: pathDistance(line.p, [symbol.x, symbol.y]) })).sort((a, b) => a.d - b.d)[0];
      type = nearest?.d < 0.5 && nearest.role === 'ak' ? 'closetDuduk' : 'buangan';
    }
    if (layout.pts.some((p) => p.t === type && distance(p, symbol.x, symbol.y) < 0.02)) continue;
    layout.pts.push({ i: newId('p'), t: type, x: symbol.x, y: symbol.y });
  }

  /* Tinggi pasang dari teks terdekat */
  let heightCount = 0;
  if (heights) {
    const wanted = layout.pts.filter((p) => !['lampu', 'panel', 'floorDrain', 'buangan', 'septic', 'bakKontrol', 'keluar', 'sumber', 'closetDuduk', 'closetJongkok'].includes(p.t));
    const pairs = texts.flatMap((t) => {
      const z = heightFromText(t.s);
      return z === null ? [] : wanted.map((p) => ({ p, t, z, d: distance(p, t.x, t.y) })).filter((pair) => pair.d < 0.5);
    }).sort((a, b) => a.d - b.d);
    const used = new Set();
    for (const { p, t, z } of pairs) {
      if (used.has(p) || used.has(t)) continue;
      used.add(p).add(t);
      p.z = z;
      if (p.t === 'kran' && /\bMC\b/i.test(t.s)) p.t = 'mesinCuci';
      heightCount += 1;
    }
  }

  /* Sirkuit & garis */
  const attach = (line, id, allowed) => {
    const candidates = layout.pts.filter(allowed);
    const hit = ([x, y]) => candidates.map((p) => ({ p, d: distance(p, x, y) })).filter((c) => c.d <= REACH).sort((a, b) => a.d - b.d)[0]?.p;
    const path = line.p.map((p) => [...p]);
    const a = hit(path[0]);
    const b = hit(path.at(-1));
    if (a) path[0] = [a.x, a.y];
    if (b && b !== a) path[path.length - 1] = [b.x, b.y];
    const m = candidates.filter((p) => p !== a && p !== b && pathDistance(path, [p.x, p.y]) < 0.12).map((p) => p.i);
    return { i: newId('r'), s: id, p: path, ...(a ? { a: a.i } : {}), ...(b && b !== a ? { b: b.i } : {}), ...(m.length ? { m } : {}) };
  };

  const electric = layout.pts.filter((p) => POINT_TYPES[p.t].sys === 'listrik');
  const entries = splitCircuits(plan.lines.filter((line) => line.role === 'listrik'), texts);
  for (const entry of entries) {
    const light = LIGHT_LAYER.test(entry.layer);
    const power = !light && POWER_LAYER.test(entry.layer);
    const id = newId('c');
    const allowed = (p) => p.t === 'panel' || (POINT_TYPES[p.t].sys === 'listrik' && !p.c && (light ? isLighting(p.t) : power ? !isLighting(p.t) : true));
    const runs = entry.lines.map((line) => attach(line, id, allowed));
    layout.runs.push(...runs);
    layout.man[id] = 1;
    const linked = new Set(runs.flatMap((run) => [run.a, run.b, ...(run.m || [])]));
    electric.forEach((p) => {
      if (linked.has(p.i)) p.c = id;
    });
    const mostlyLight = light || (!power && electric.some((p) => p.c === id) && electric.filter((p) => p.c === id).every((p) => isLighting(p.t)));
    layout.circuits.push({ i: id, n: [entry.code, mostlyLight ? 'Penerangan' : 'Stop kontak'].filter(Boolean).join(': '), k: mostlyLight ? 'nym_2x1.5' : 'nym_3x2.5', mcb: mostlyLight ? 6 : 10, light: mostlyLight });
  }
  // Titik tanpa garis masuk sirkuit sejenis; bila gambar tidak memuat jalur kabel, sirkuit dibuat dan dirutekan otomatis.
  for (const light of [true, false]) {
    const loose = electric.filter((p) => !p.c && isLighting(p.t) === light);
    if (!loose.length) continue;
    let circuit = layout.circuits.find((c) => c.light === light);
    if (!circuit) {
      circuit = { i: newId('c'), n: light ? 'Penerangan' : 'Stop kontak', k: light ? 'nym_2x1.5' : 'nym_3x2.5', mcb: light ? 6 : 10, light };
      layout.circuits.push(circuit);
    }
    loose.forEach((p) => {
      p.c = circuit.i;
    });
  }
  layout.circuits = layout.circuits.map(({ light: _light, ...c }) => c);

  /* Pipa */
  const sizes = { ab: [], ak: [], abk: [] };
  for (const line of pipeLines) {
    const role = line.role;
    const run = attach(line, role, (p) => POINT_TYPES[p.t].sys === role || POINT_TYPES[p.t].drain === role || POINT_TYPES[p.t].root?.includes(role));
    const label = texts
      .map((t) => ({ inch: t.l === line.layer ? diameterFromText(t.s) : null, d: pathDistance(line.p, [t.x, t.y]) }))
      .filter((t) => t.inch && t.d < 0.6)
      .sort((a, b) => a.d - b.d)[0];
    if (label) sizes[role].push(label.inch);
    if (role === 'ab' && label?.inch >= 0.75) run.u = 1;
    layout.runs.push(run);
    layout.man[role] = 1;
  }
  if (sizes.ab.some((inch) => inch >= 1)) layout.dia = { ...layout.dia, main: '1' };
  if (sizes.ak.length && sizes.ak.every((inch) => inch <= 3)) layout.dia = { ...layout.dia, ak: '3' };
  if (sizes.abk.some((inch) => inch >= 3)) layout.dia = { ...layout.dia, abk: '3' };

  /* Pojok kiri bawah dinding (atau isi) menjadi titik nol */
  const wallX = layout.bg.w.filter((_, i) => i % 2 === 0);
  const wallY = layout.bg.w.filter((_, i) => i % 2 === 1);
  const minOf = (values) => values.reduce((a, b) => Math.min(a, b), Infinity);
  const origin = wallX.length ? [minOf(wallX) / 100, minOf(wallY) / 100] : [plan.box[0], plan.box[1]];
  return { layout: normalizeLayout(shiftLayout(layout, -origin[0], -origin[1])), heights: heightCount, groups: plan.groups };
}

export function shiftLayout(layout, dx, dy) {
  const flat = (values) => values.map((v, i) => Math.round(v + (i % 2 ? dy : dx) * 100));
  return {
    ...layout,
    rooms: layout.rooms.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })),
    wl: (layout.wl || []).map((w) => ({ ...w, p: w.p.map((v, i) => v + (i % 2 ? dy : dx)) })),
    op: (layout.op || []).map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })),
    bl: (layout.bl || []).map((b) => ({ ...b, p: b.p.map((v, i) => v + (i % 2 ? dy : dx)) })),
    rm: (layout.rm || []).map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })),
    co: (layout.co || []).map((c) => ({ ...c, x: c.x + dx, y: c.y + dy })),
    tg: (layout.tg || []).map((s) => ({ ...s, x: s.x + dx, y: s.y + dy })),
    bg: { w: flat(layout.bg.w), d: flat(layout.bg.d) },
    pts: layout.pts.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })),
    runs: layout.runs.map((run) => ({ ...run, p: run.p.map(([x, y]) => [x + dx, y + dy]) })),
  };
}

/** Geseran yang menumpuk dinding `next` di atas dinding `base` (suara terbanyak antar ruas sama panjang & arah); null bila tak cocok. */
export function alignOffset(base, next) {
  const segs = (values) => {
    const out = [];
    for (let i = 0; i + 3 < values.length; i += 4) {
      let [x1, y1, x2, y2] = values.slice(i, i + 4);
      if (x1 > x2 || (x1 === x2 && y1 > y2)) [x1, y1, x2, y2] = [x2, y2, x1, y1];
      if (Math.hypot(x2 - x1, y2 - y1) >= 60) out.push([x1, y1, x2 - x1, y2 - y1]);
    }
    return out;
  };
  const votes = new Map();
  const targets = segs(base);
  const sources = segs(next);
  for (const a of sources) for (const b of targets) {
    if (Math.abs(a[2] - b[2]) > 1 || Math.abs(a[3] - b[3]) > 1) continue;
    const key = `${Math.round((b[0] - a[0]) / 2)},${Math.round((b[1] - a[1]) / 2)}`;
    const entry = votes.get(key) || { n: 0, x: b[0] - a[0], y: b[1] - a[1] };
    entry.n += 1;
    votes.set(key, entry);
  }
  const best = [...votes.values()].sort((a, b) => b.n - a.n)[0];
  return best && best.n >= Math.max(3, Math.min(sources.length, targets.length) * 0.25) ? [best.x / 100, best.y / 100] : null;
}

/**
 * Memasukkan hasil impor ke denah yang ada: hanya instalasi yang ada di impor (listrik/air) yang diganti, sisanya tetap
 * dan ditumpuk memakai dinding yang sama. `aligned` false bila dindingnya tidak cocok sehingga posisinya perlu diperiksa.
 * Grup 'dinding' mengganti dinding & bukaan; impor instalasi hanya mengisinya bila denah belum punya dinding hasil kerja.
 */
export function mergeImport(current, imported, groups) {
  const keepGroup = (type) => !groups.includes(POINT_TYPES[type].group);
  const kept = current.pts.filter((p) => keepGroup(p.t));
  if (groups.includes('dinding')) {
    const offset = kept.length ? alignOffset(current.bg.w, imported.bg.w) : null;
    const moved = offset ? shiftLayout(imported, offset[0], offset[1]) : imported;
    return { aligned: Boolean(offset) || kept.length === 0, layout: normalizeLayout({ ...current, rooms: [], bg: moved.bg, wl: moved.wl, op: moved.op, bl: [], rm: moved.rm, co: moved.co }) };
  }
  // Dinding dari CAD, atau yang sudah punya bukaan / digambar sendiri, dipertahankan beserta ukurannya.
  const keepWalls = current.wl.length > 0 && (current.op.length > 0 || current.wl.some((w) => w.x || !current.rooms.some((r) => w.i.startsWith(`${r.i}-`))));
  if (kept.length === 0 && !keepWalls) {
    const next = { ...imported, h: current.h, lv: current.lv, wh: current.wh, wt: current.wt, tg: current.tg };
    return { layout: normalizeLayout(groups.includes('listrik') ? next : { ...next, circuits: current.circuits }), aligned: true };
  }
  const offset = alignOffset(current.bg.w, imported.bg.w);
  const moved = offset ? shiftLayout(imported, offset[0], offset[1]) : imported;
  const electric = groups.includes('listrik');
  const water = groups.includes('air');
  const isPipe = (id) => Boolean(PIPES[id]);
  const keepLine = (id) => (isPipe(id) ? !water : !electric);
  return {
    aligned: Boolean(offset),
    layout: normalizeLayout({
      ...current,
      bg: moved.bg.w.length ? moved.bg : current.bg,
      ...(keepWalls || !moved.wl.length ? {} : { wl: moved.wl, op: moved.op, bl: [], rm: moved.rm, co: moved.co, rooms: [] }),
      dia: water ? moved.dia : current.dia,
      circuits: electric ? moved.circuits : current.circuits,
      pts: [...kept, ...moved.pts],
      runs: [...current.runs.filter((run) => keepLine(run.s)), ...moved.runs],
      man: Object.fromEntries([...Object.keys(current.man).filter(keepLine), ...Object.keys(moved.man)].map((id) => [id, 1])),
    }),
  };
}
