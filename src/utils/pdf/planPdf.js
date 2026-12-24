/**
 * PDF denah per lantai berskala: dinding & ruang, instalasi listrik, dan instalasi air. Satu lembar per lantai dan jenis;
 * semua lembar sejenis memakai skala dan letak yang sama supaya bisa ditumpuk.
 */
import { formatNumber } from '../formatters.js';
import { CABLES, PIPES, PIPE_IDS, POINT_TYPES, layoutBounds, layoutResult, lineColor, wallSegments } from '../calc/mepLayout.js';
import { SLAB } from '../calc/planFloors.js';
import { findRooms, innerPoint, netRoom } from '../calc/planRooms.js';
import { openingIn, stairRect, stairTreads } from '../calc/planStairs.js';
import { OPENING_TYPES, hostOf, project as along } from '../calc/planWalls.js';
import { drawImageFit, longDateId, pdfText } from './pdfBase.js';

export const PAPERS = Object.freeze({ a4: { name: 'A4', width: 297, height: 210 }, a3: { name: 'A3', width: 420, height: 297 } });
export const PLAN_SHEETS = Object.freeze({ denah: 'Dinding & ruang', listrik: 'Listrik', air: 'Air' });
const TITLES = { denah: 'Denah', listrik: 'Instalasi Listrik', air: 'Instalasi Air' };
const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000, 2000, 5000];
const MARGIN = 10;
const SIDE = 62;
const GAP = 4;
/** Ruang untuk dua baris garis ukuran di bawah dan kiri denah (mm). */
const DIMS = 18;
const INK = [15, 23, 42];
const GREY = [100, 116, 139];
const WALL = [71, 85, 105];
const WHITE = [255, 255, 255];
const rgb = (hex) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const metres = (value) => `${formatNumber(value, 2)} m`;

/** Jenis lembar yang ada isinya di lantai ini. */
export function sheetsOf({ layout }) {
  const has = (group) => layout.pts.some((p) => POINT_TYPES[p.t].group === group) || layout.runs.some((r) => Boolean(PIPES[r.s]) === (group === 'air'));
  return ['denah', 'listrik', 'air'].filter((kind) => (kind === 'denah' ? wallSegments(layout).length > 0 : has(kind)));
}

/** Skala baku terbesar yang memuat w × h meter di dalam bidang (mm). */
export const planScale = (w, h, width, height) => SCALES.find((n) => (w * 1000) / n <= width && (h * 1000) / n <= height) || Math.ceil(Math.max((w * 1000) / width, (h * 1000) / height) / 1000) * 1000;

/** Kode bukaan per ukuran (P1, J1, …), sama di semua lantai. */
export function openingCodes(floors) {
  const groups = new Map();
  for (const { layout } of floors) for (const { k, l, h } of layout.op) {
    const key = `${k}|${l}|${h}`;
    groups.set(key, { key, k, l, h, count: (groups.get(key)?.count || 0) + 1 });
  }
  const next = {};
  return [...groups.values()].sort((a, b) => a.k.localeCompare(b.k) || b.l * b.h - a.l * a.h).map((group) => {
    next[group.k] = (next[group.k] || 0) + 1;
    return { ...group, code: `${OPENING_TYPES[group.k].short}${next[group.k]}` };
  });
}

/** Letak dinding tegak lurus sumbu (0 = x, 1 = y) untuk garis ukuran; dinding yang berdekatan digabung. */
export function dimensionStops(layout, axis) {
  const found = layout.wl
    .filter(({ p }) => Math.abs(p[axis] - p[axis + 2]) < 0.02 && Math.abs(p[1 - axis] - p[3 - axis]) >= 0.8)
    .map(({ p }) => (p[axis] + p[axis + 2]) / 2)
    .sort((a, b) => a - b);
  return found.filter((value, k) => k === 0 || value - found[k - 1] > 0.15);
}

const union = (boxes) => boxes.filter(Boolean).reduce((a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b), null);
function boundsOf({ layout }, kind) {
  const box = layoutBounds(kind === 'denah' ? { ...layout, pts: [], runs: [] } : layout);
  const pad = layout.wt / 2;
  return union([box && [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], ...layout.tg.map(stairRect), ...layout.co.map((c) => [c.x - c.w / 2, c.y - c.d / 2, c.x + c.w / 2, c.y + c.d / 2])]);
}

/** Alat gambar satu lembar: koordinat denah (meter) → kertas (mm). */
function pen(doc, X, Y, s) {
  const polygon = (rings, style) => {
    for (const ring of rings) ring.forEach(([x, y], k) => (k ? doc.lineTo(X(x), Y(y)) : doc.moveTo(X(x), Y(y))));
    doc.close();
    doc[style]();
  };
  const ink = (color, width = 0.18) => {
    doc.setDrawColor(...color);
    doc.setLineWidth(width);
  };
  return {
    ink,
    line: (x1, y1, x2, y2) => doc.line(X(x1), Y(y1), X(x2), Y(y2)),
    path: (points) => points.slice(1).forEach((p, k) => doc.line(X(points[k][0]), Y(points[k][1]), X(p[0]), Y(p[1]))),
    fill: (points, color) => {
      doc.setFillColor(...color);
      polygon([points], 'fill');
    },
    outline: (points) => polygon([points], 'stroke'),
    text: (value, x, y, size, { color = INK, style = 'normal', dy = 0, angle = 0 } = {}) => {
      doc.setFont('helvetica', style);
      doc.setFontSize(size);
      doc.setTextColor(...color);
      doc.text(pdfText(value), X(x), Y(y) + dy, { align: 'center', ...(angle ? { angle } : {}) });
    },
    size: (value) => value * s,
  };
}

/** Kotak searah garis (ux, uy): dari s0 ke s1 sepanjang garis dan setengah lebar `half`. */
const strip = (x, y, ux, uy, s0, s1, half) => [[s0, -half], [s1, -half], [s1, half], [s0, half]].map(([s, t]) => [x + ux * s - uy * t, y + uy * s + ux * t]);

function drawWalls(p, layout, color) {
  if (!layout.wl.length) {
    p.ink(color, 0.3);
    wallSegments(layout).forEach((segment) => p.line(...segment));
    return;
  }
  for (const wall of layout.wl) {
    const { ux, uy, len } = along(wall, 0, 0);
    p.fill(strip(wall.p[0], wall.p[1], ux, uy, -wall.t / 2, len + wall.t / 2, wall.t / 2), color);
  }
}

/** Bukaan memotong dinding: jendela bergaris kaca, pintu dan lubang bergaris putus. Arah daun tidak ada di data denah. */
function drawOpenings(doc, p, layout, codes) {
  for (const o of layout.op) {
    const host = hostOf(layout, o);
    if (!host) continue;
    const { ux, uy } = along(host.wall, 0, 0);
    const half = host.wall.t / 2;
    p.fill(strip(o.x, o.y, ux, uy, -o.l / 2, o.l / 2, half + 0.01), WHITE);
    p.ink(INK, 0.18);
    for (const s of [-o.l / 2, o.l / 2]) p.line(o.x + ux * s - uy * half, o.y + uy * s + ux * half, o.x + ux * s + uy * half, o.y + uy * s - ux * half);
    if (o.k !== 'jendela') doc.setLineDashPattern([0.8, 0.6], 0);
    for (const t of o.k === 'jendela' ? [-half, 0, half] : [0]) p.line(o.x - ux * (o.l / 2) - uy * t, o.y - uy * (o.l / 2) + ux * t, o.x + ux * (o.l / 2) - uy * t, o.y + uy * (o.l / 2) + ux * t);
    doc.setLineDashPattern([], 0);
    const code = codes.find((g) => g.key === `${o.k}|${o.l}|${o.h}`)?.code;
    if (!code) continue;
    // Kode ditulis di samping dinding.
    const upright = Math.abs(uy) > Math.abs(ux);
    const off = half + 2 / p.size(1);
    p.text(code, upright ? o.x + off : o.x, upright ? o.y : o.y + off, 5.5, { color: rgb(OPENING_TYPES[o.k].color), style: 'bold', dy: upright ? 0.7 : 0.4 });
  }
}

function drawStairs(p, floor) {
  p.ink(INK, 0.15);
  for (const stair of floor.layout.tg) {
    const { treads, path } = stairTreads(stair, floor.layout.wh + SLAB);
    treads.forEach(({ p: [x1, y1, x2, y2] }) => p.outline([[x1, y1], [x2, y1], [x2, y2], [x1, y2]]));
    p.path(path);
    const [from, to] = path.slice(-2);
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const [ux, uy] = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
    const a = 1.6 / p.size(1);
    for (const side of [-0.55, 0.55]) p.line(to[0], to[1], to[0] - ux * a - uy * a * side, to[1] - uy * a + ux * a * side);
    p.text('naik', path[0][0] + (path[1][0] - path[0][0]) * 0.12, path[0][1] + (path[1][1] - path[0][1]) * 0.12, 5, { dy: -0.6 });
  }
  // Lubang tangga dari lantai bawah.
  for (const stair of floor.below?.tg || []) {
    const [x1, y1, x2, y2] = stairRect(stair);
    p.fill([[x1, y1], [x2, y1], [x2, y2], [x1, y2]], WHITE);
    p.outline([[x1, y1], [x2, y1], [x2, y2], [x1, y2]]);
    p.line(x1, y1, x2, y2);
    p.line(x1, y2, x2, y1);
  }
}

function drawDimensions(doc, p, layout, box, X, Y) {
  p.ink(GREY, 0.13);
  const bottom = Y(box[1]);
  const left = X(box[0]);
  const chain = (stops, axis, offset) => {
    const place = axis ? (v) => [left - offset, Y(v)] : (v) => [X(v), bottom + offset];
    stops.forEach((stop) => {
      const [x, y] = place(stop);
      doc.line(x - 0.8, y + 0.8, x + 0.8, y - 0.8);
    });
    stops.slice(1).forEach((stop, k) => {
      const [a, b] = [place(stops[k]), place(stop)];
      doc.line(...a, ...b);
      const label = formatNumber(stop - stops[k], 2);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6);
      doc.setTextColor(...INK);
      if (doc.getTextWidth(label) + 0.6 > Math.hypot(b[0] - a[0], b[1] - a[1])) return;
      // Teks tegak: jsPDF memutar di titik jangkarnya, jadi digeser setengah panjangnya.
      if (axis) doc.text(label, a[0] - 0.9, (a[1] + b[1]) / 2 + doc.getTextWidth(label) / 2, { angle: 90 });
      else doc.text(label, (a[0] + b[0]) / 2, a[1] - 0.9, { align: 'center' });
    });
  };
  for (const axis of [0, 1]) {
    const stops = dimensionStops(layout, axis);
    if (stops.length < 2) continue;
    if (stops.length > 2) chain(stops, axis, 6);
    chain([stops[0], stops.at(-1)], axis, stops.length > 2 ? 12 : 6);
  }
}

function drawPlan(doc, p, floor, codes, box, X, Y) {
  const { layout } = floor;
  drawStairs(p, floor);
  drawWalls(p, layout, WALL);
  drawOpenings(doc, p, layout, codes);
  for (const c of layout.co) {
    const angle = ((c.a || 0) * Math.PI) / 180;
    p.fill(strip(c.x, c.y, Math.cos(angle), Math.sin(angle), -c.w / 2, c.w / 2, c.d / 2), INK);
  }
  const rooms = findRooms(layout, floor.below).map((room) => netRoom(room, 'floor'));
  const stairs = [...layout.tg, ...(floor.below?.tg || [])].map((stair) => ({ stair, rect: stairRect(stair) }));
  for (const room of rooms) {
    // Nama ruang tidak menimpa tangga.
    const blocks = stairs.filter(({ stair }) => openingIn(room, [stair]) > 0).map(({ rect: [x1, y1, x2, y2] }) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]);
    const [lx, ly] = blocks.length ? innerPoint(room.poly, [...room.holes, ...blocks]) : [room.x, room.y];
    const xs = room.poly.map(([x]) => x);
    const space = p.size(Math.max(...xs) - Math.min(...xs)) - 2;
    const name = pdfText(room.n);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const size = Math.max(4.5, Math.min(7.5, (7.5 * space) / doc.getTextWidth(name)));
    p.text(name, lx, ly, size, { style: 'bold', dy: -0.4 });
    p.text(`${formatNumber(room.area, 2)} m²`, lx, ly, size * 0.85, { color: GREY, dy: size * 0.38 });
  }
  drawDimensions(doc, p, layout, box, X, Y);
  const own = codes.map((g) => ({ ...g, here: layout.op.filter((o) => `${o.k}|${o.l}|${o.h}` === g.key).length })).filter((g) => g.here > 0);
  return [
    { title: 'Bukaan di lantai ini', rows: own.map((g) => ({ code: g.code, color: rgb(OPENING_TYPES[g.k].color), label: `${OPENING_TYPES[g.k].name} ${formatNumber(g.l, 2)} × ${formatNumber(g.h, 2)}`, value: `${g.here}` })) },
    {
      title: 'Data lantai',
      rows: [
        { label: 'Tinggi dinding', value: metres(layout.wh) },
        ...(rooms.length ? [{ label: `Luas bersih ${rooms.length} ruang`, value: `${formatNumber(rooms.reduce((sum, r) => sum + r.area, 0), 2)} m²` }] : []),
        ...(layout.co.length ? [{ label: 'Kolom', value: `${layout.co.length}` }] : []),
        ...(layout.tg.length ? [{ label: 'Tangga naik', value: `${layout.tg.length}` }] : []),
      ],
    },
  ];
}

function drawMep(doc, p, { layout }, kind, X, Y) {
  drawWalls(p, layout, [203, 213, 225]);
  const result = layoutResult(layout);
  const ids = kind === 'air' ? PIPE_IDS : layout.circuits.map((c) => c.i);
  const lines = ids.map((id) => result.lines[id]).filter((line) => line.length > 0);
  for (const line of lines) {
    for (const run of line.runs) {
      p.ink(rgb(lineColor(layout, line.id)), run.u ? 0.7 : 0.35);
      p.path(run.p);
    }
  }
  const counts = {};
  for (const point of layout.pts) {
    const type = POINT_TYPES[point.t];
    if (type.group !== kind) continue;
    counts[point.t] = (counts[point.t] || 0) + 1;
    doc.setFillColor(...WHITE);
    p.ink(rgb(type.color), 0.3);
    doc.circle(X(point.x), Y(point.y), 1.7, 'FD');
    p.text(type.short, point.x, point.y, type.short.length > 2 ? 3.8 : 4.8, { style: 'bold', dy: 0.6 });
  }
  const diameter = { ab: `utama ${layout.dia.main}"`, ak: `${layout.dia.ak}"`, abk: `${layout.dia.abk}"` };
  return [
    {
      title: kind === 'air' ? 'Pipa, panjang tanpa cadangan' : 'Sirkuit, panjang tanpa cadangan',
      rows: lines.map((line) => {
        const circuit = layout.circuits.find((c) => c.i === line.id);
        return { line: rgb(lineColor(layout, line.id)), label: circuit ? circuit.n : PIPES[line.id].name, note: circuit ? `${CABLES[circuit.k]}, MCB ${circuit.mcb} A` : diameter[line.id], value: metres(line.length) };
      }),
    },
    { title: 'Titik', rows: Object.entries(counts).map(([t, n]) => ({ code: POINT_TYPES[t].short, color: rgb(POINT_TYPES[t].color), label: POINT_TYPES[t].name, value: `${n}` })) },
  ];
}

/** Lajur kanan: keterangan di atas, kop gambar di bawah. */
function drawSide(doc, paper, sections, { company, logoData, project, title, scale, no, total }) {
  const x = paper.width - MARGIN - SIDE;
  const right = paper.width - MARGIN - 3;
  const inner = x + 3;
  const top = paper.height - MARGIN - 62;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.35);
  doc.rect(MARGIN, MARGIN, paper.width - 2 * MARGIN, paper.height - 2 * MARGIN);
  doc.line(x, MARGIN, x, paper.height - MARGIN);
  doc.line(x, top, paper.width - MARGIN, top);
  const put = (value, tx, ty, size, { style = 'normal', color = INK, align = 'left' } = {}) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
    doc.text(pdfText(value), tx, ty, { align });
  };
  /** Teks satu baris yang muat selebar `width`. */
  const fit = (value, width, size, style = 'normal') => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    const text = pdfText(value);
    if (doc.getTextWidth(text) <= width) return text;
    let cut = text;
    while (cut.length > 1 && doc.getTextWidth(`${cut}...`) > width) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}...`;
  };

  let y = MARGIN + 7;
  let hidden = 0;
  for (const { title: heading, rows } of sections) {
    if (!rows.length) continue;
    if (y + 8 > top - 5) {
      hidden += rows.length;
      continue;
    }
    put(heading, inner, y, 7.5, { style: 'bold' });
    y += 4.6;
    for (const row of rows) {
      if (y + (row.note ? 3 : 0) > top - 5) {
        hidden += 1;
        continue;
      }
      const start = inner + (row.code ? 8 : row.line ? 8 : 0);
      if (row.code) put(row.code, inner, y, 6.5, { style: 'bold', color: row.color });
      if (row.line) {
        doc.setDrawColor(...row.line);
        doc.setLineWidth(0.7);
        doc.line(inner, y - 0.8, inner + 6, y - 0.8);
      }
      put(row.value, right, y, 6.5, { align: 'right' });
      put(fit(row.label, right - start - doc.getTextWidth(row.value) - 2, 6.5), start, y, 6.5);
      if (row.note) {
        y += 2.9;
        put(row.note, start, y, 5.8, { color: GREY });
      }
      y += 4;
    }
    y += 3;
  }
  if (hidden) put(`${hidden} baris lain tidak muat; pakai kertas A3.`, inner, top - 2, 5.8, { color: GREY });

  if (logoData) drawImageFit(doc, logoData, inner, top + 3, 11, 11);
  put(fit(company.name, SIDE - (logoData ? 20 : 6), 9, 'bold'), inner + (logoData ? 14 : 0), top + 9.5, 9, { style: 'bold' });
  const cell = (label, value, cy, size = 8) => {
    put(label, inner, cy, 5.5, { color: GREY });
    put(fit(value || '-', SIDE - 6, size, 'bold'), inner, cy + 3.8, size, { style: 'bold' });
  };
  cell('PROYEK', project?.name, top + 20);
  cell('LOKASI', project?.location, top + 28.5, 7);
  cell('GAMBAR', title, top + 37, 9);
  put('SKALA', inner, top + 46, 5.5, { color: GREY });
  put(`1 : ${scale}`, inner, top + 50.5, 10, { style: 'bold' });
  put('TANGGAL', inner + 24, top + 46, 5.5, { color: GREY });
  put(longDateId(project?.printedOn), inner + 24, top + 50.2, 7);
  put(`Lembar ${no} dari ${total}`, inner, top + 57.5, 6.5, { color: GREY });
  put(paper.name, right, top + 57.5, 6.5, { color: GREY, align: 'right' });
}

/** Mistar skala: tetap benar meskipun hasil cetak diperkecil. */
function drawRuler(doc, scale, x, y, note) {
  const unit = [0.5, 1, 2, 5, 10, 20, 50].find((m) => (m * 1000) / scale >= 8) || 100;
  const step = (unit * 1000) / scale;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(5.5);
  doc.setTextColor(...INK);
  for (let k = 0; k < 4; k += 1) {
    doc.setFillColor(...(k % 2 ? WHITE : INK));
    doc.rect(x + k * step, y, step, 1.2, 'FD');
  }
  for (let k = 0; k <= 4; k += 1) doc.text(`${formatNumber(k * unit, 1)}${k === 4 ? ' m' : ''}`, x + k * step, y - 0.8, { align: 'center' });
  if (note) doc.text(note, x + 4 * step + 8, y + 1);
}

/**
 * @param {{ jsPDF: Function }} lib
 * @param {object} input floors dari buildFloors; kinds: jenis lembar; paper: 'a4' | 'a3'; date: tanggal cetak ISO
 * @returns {jsPDF|null} null bila tidak ada yang bisa digambar
 */
export function buildPlanPdf({ jsPDF }, { company, logoData = null, project, floors, kinds = ['denah', 'listrik', 'air'], paper: size = 'a4', date }) {
  const paper = PAPERS[size] || PAPERS.a4;
  const sheets = ['denah', 'listrik', 'air'].filter((kind) => kinds.includes(kind)).flatMap((kind) => floors.filter((floor) => sheetsOf(floor).includes(kind)).map((floor) => ({ kind, floor })));
  if (!sheets.length) return null;
  const codes = openingCodes(floors);
  const frames = {};
  for (const kind of new Set(sheets.map((sheet) => sheet.kind))) {
    const box = union(sheets.filter((sheet) => sheet.kind === kind).map(({ floor }) => boundsOf(floor, kind)));
    const dims = kind === 'denah' ? DIMS : 0;
    const width = paper.width - 2 * MARGIN - SIDE - 2 * GAP - dims;
    const height = paper.height - 2 * MARGIN - 2 * GAP - 8 - dims;
    const scale = planScale(box[2] - box[0], box[3] - box[1], width, height);
    const s = 1000 / scale;
    const left = MARGIN + GAP + dims + (width - (box[2] - box[0]) * s) / 2;
    const top = MARGIN + GAP + (height - (box[3] - box[1]) * s) / 2;
    frames[kind] = { box, scale, s, X: (x) => left + (x - box[0]) * s, Y: (y) => top + (box[3] - y) * s };
  }
  const doc = new jsPDF({ unit: 'mm', format: [paper.height, paper.width], orientation: 'landscape' });
  doc.setProperties({ title: pdfText(`Denah ${project?.name || ''}`.trim()), subject: 'Gambar denah', author: pdfText(company.name), creator: 'SR Studio' });
  sheets.forEach(({ kind, floor }, k) => {
    if (k) doc.addPage([paper.height, paper.width], 'landscape');
    const { box, scale, s, X, Y } = frames[kind];
    const p = pen(doc, X, Y, s);
    const sections = kind === 'denah' ? drawPlan(doc, p, floor, codes, box, X, Y) : drawMep(doc, p, floor, kind, X, Y);
    drawRuler(doc, scale, MARGIN + GAP + 2, paper.height - MARGIN - GAP - 1, kind === 'denah' && dimensionStops(floor.layout, 0).length + dimensionStops(floor.layout, 1).length > 2 ? 'Garis ukuran dalam meter, dari as ke as dinding.' : '');
    drawSide(doc, paper, sections, { company, logoData, project: { ...project, printedOn: date }, title: `${TITLES[kind]} ${floor.name}`, scale, no: k + 1, total: sheets.length });
  });
  return doc;
}
