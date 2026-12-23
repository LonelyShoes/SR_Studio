/**
 * Pembaca DXF ASCII ringan (murni, tanpa pustaka & tanpa eval): cukup untuk denah — garis, polyline, busur, lingkaran,
 * blok, dan teks. Dibaca bertahap per potongan supaya berkas ratusan MB tidak perlu dimuat utuh ke memori.
 */

const KEEP = new Set(['LINE', 'LWPOLYLINE', 'POLYLINE', 'VERTEX', 'ARC', 'CIRCLE', 'INSERT', 'TEXT', 'MTEXT', 'ATTRIB']);
/** Kode grup yang dipakai; sisanya dilewati sebelum diproses. */
const CODES = new Set([1, 2, 3, 8, 10, 11, 20, 21, 40, 41, 42, 43, 50, 51, 62, 67, 70, 230]);
const REPEATED = new Set([10, 20, 42, 3]);
/** $INSUNITS → meter per satuan gambar. */
export const UNIT_SCALE = Object.freeze({ 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 14: 0.1 });

const cleanText = (text) =>
  String(text || '')
    .replace(/\\P/g, ' ')
    .replace(/\\[ACcFfHLlOoKkQTWpNn][^;\\{}]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%[cC]/g, 'Ø')
    .replace(/%%[dDpP]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Titik-titik busur antara dua verteks ber-bulge (ruas ≤ 22,5°), tanpa titik awal. */
function bulgePoints([x1, y1], [x2, y2], bulge) {
  const angle = 4 * Math.atan(bulge);
  const steps = Math.max(1, Math.ceil(Math.abs(angle) / (Math.PI / 8)));
  if (steps === 1) return [[x2, y2]];
  const k = (1 - bulge * bulge) / (4 * bulge);
  const cx = (x1 + x2) / 2 - (y2 - y1) * k;
  const cy = (y1 + y2) / 2 + (x2 - x1) * k;
  const r = Math.hypot(x1 - cx, y1 - cy);
  const a0 = Math.atan2(y1 - cy, x1 - cx);
  const out = [];
  for (let i = 1; i < steps; i += 1) out.push([cx + r * Math.cos(a0 + (angle * i) / steps), cy + r * Math.sin(a0 + (angle * i) / steps)]);
  out.push([x2, y2]);
  return out;
}

function polyPath(vertices, closed) {
  if (vertices.length < 2) return null;
  const path = [[vertices[0][0], vertices[0][1]]];
  const last = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < last; i += 1) {
    const from = vertices[i];
    const to = vertices[(i + 1) % vertices.length];
    if (from[2]) path.push(...bulgePoints(from, to, from[2]));
    else path.push([to[0], to[1]]);
  }
  return path;
}

function arcPath(cx, cy, r, start, end) {
  let sweep = ((end - start) * Math.PI) / 180;
  if (sweep <= 0) sweep += Math.PI * 2;
  const a0 = (start * Math.PI) / 180;
  const steps = Math.max(2, Math.ceil(sweep / (Math.PI / 8)));
  return Array.from({ length: steps + 1 }, (_, i) => [cx + r * Math.cos(a0 + (sweep * i) / steps), cy + r * Math.sin(a0 + (sweep * i) / steps)]);
}

const mirror = (path) => path.map(([x, y]) => [-x, y]);

/** Pembaca bertahap: `push(teks)` berulang lalu `end()`. */
export class DxfReader {
  constructor() {
    this.tail = '';
    this.code = null;
    this.section = null;
    this.entity = null;
    this.header = null;
    this.block = null;
    this.poly = null;
    this.insert = null;
    this.result = { units: 0, blocks: new Map(), entities: [] };
    this.sawSection = false;
  }

  push(text) {
    const chunk = this.tail + text;
    let start = 0;
    let index = chunk.indexOf('\n', start);
    while (index >= 0) {
      const end = index > start && chunk.charCodeAt(index - 1) === 13 ? index - 1 : index;
      this.line(chunk.slice(start, end));
      start = index + 1;
      index = chunk.indexOf('\n', start);
    }
    this.tail = chunk.slice(start);
  }

  end() {
    if (this.tail) this.line(this.tail);
    this.tail = '';
    this.flush();
    this.closePoly();
    if (!this.sawSection) throw new Error('Berkas ini bukan DXF teks yang bisa dibaca.');
    return this.result;
  }

  line(value) {
    if (this.code === null) {
      this.code = parseInt(value, 10);
      return;
    }
    const code = this.code;
    this.code = null;
    if (code === 0) {
      this.flush();
      this.begin(value.trim());
      return;
    }
    if (this.expectSection && code === 2) {
      this.section = value.trim();
      this.sawSection = true;
      this.expectSection = false;
      return;
    }
    if (this.section === 'HEADER') {
      if (code === 9) this.header = value.trim();
      else if (this.header === '$INSUNITS' && code === 70) this.result.units = parseInt(value, 10) || 0;
      return;
    }
    if (!this.entity || !CODES.has(code)) return;
    const data = this.entity.d;
    if (REPEATED.has(code)) (data[code] ||= []).push(code === 3 ? value : parseFloat(value));
    // Lebar 40/41/43 per verteks LWPOLYLINE tidak dipakai; nilai pertama saja yang disimpan.
    else if (data[code] === undefined) data[code] = code === 1 || code === 2 || code === 8 ? value : parseFloat(value);
    if (code === 42 && this.entity.t === 'LWPOLYLINE') (data.bulge ||= {})[data[10].length - 1] = parseFloat(value);
  }

  begin(type) {
    this.entity = null;
    this.expectSection = type === 'SECTION';
    if (type === 'ENDSEC') this.section = null;
    if (this.section === 'BLOCKS' && type === 'BLOCK') this.entity = { t: 'BLOCK', d: {} };
    else if (type === 'ENDBLK') {
      this.closePoly();
      this.block = null;
    } else if ((this.section === 'BLOCKS' || this.section === 'ENTITIES') && KEEP.has(type)) this.entity = { t: type, d: {} };
    if (type === 'SEQEND') this.closePoly();
  }

  target() {
    return this.section === 'BLOCKS' ? this.block : this.result.entities;
  }

  closePoly() {
    if (!this.poly) return;
    const { layer, vertices, closed, flip, out } = this.poly;
    this.poly = null;
    const path = polyPath(vertices, closed);
    if (path) out?.push({ k: 'path', l: layer, p: flip ? mirror(path) : path });
  }

  flush() {
    const entity = this.entity;
    this.entity = null;
    if (!entity) return;
    const { t, d } = entity;
    if (t === 'BLOCK') {
      this.block = [];
      this.result.blocks.set((d[2] || '').trim(), this.block);
      this.block.base = [d[10]?.[0] || 0, d[20]?.[0] || 0];
      return;
    }
    const out = this.target();
    if (!out || d[67] === 1) return;
    const layer = (d[8] || '0').trim();
    const flip = d[230] < 0;
    const x = d[10]?.[0];
    const y = d[20]?.[0];
    if (t === 'VERTEX') {
      if (this.poly && Number.isFinite(x)) this.poly.vertices.push([x, y, d[42]?.[0] || 0]);
      return;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (t === 'LINE') {
      if (Number.isFinite(d[11])) out.push({ k: 'path', l: layer, p: [[x, y], [d[11], d[21]]] });
    } else if (t === 'LWPOLYLINE') {
      const path = polyPath(d[10].map((px, i) => [px, d[20][i], d.bulge?.[i] || 0]), (d[70] & 1) === 1);
      if (path) out.push({ k: 'path', l: layer, p: flip ? mirror(path) : path });
    } else if (t === 'POLYLINE') {
      this.poly = { layer, vertices: [], closed: (d[70] & 1) === 1, flip, out };
    } else if (t === 'ARC') {
      const path = arcPath(x, y, d[40], d[50] || 0, d[51] || 0);
      out.push({ k: 'path', l: layer, p: flip ? mirror(path) : path });
    } else if (t === 'CIRCLE') {
      out.push({ k: 'circle', l: layer, x: flip ? -x : x, y, r: d[40] || 0 });
    } else if (t === 'INSERT') {
      const sx = (d[41] ?? 1) * (flip ? -1 : 1);
      out.push({ k: 'insert', l: layer, b: (d[2] || '').trim(), x: flip ? -x : x, y, sx, sy: d[42]?.[0] ?? 1, r: ((flip ? -1 : 1) * (d[50] || 0) * Math.PI) / 180 });
    } else {
      const text = cleanText(`${(d[3] || []).join('')}${d[1] || ''}`);
      if (text) out.push({ k: 'text', l: layer, x: flip ? -x : x, y, s: text });
    }
  }
}

export function parseDxf(text) {
  const reader = new DxfReader();
  reader.push(text);
  return reader.end();
}

/** Alasan berkas tidak bisa dibaca, dari 32 byte pertamanya; '' bila tampak seperti DXF teks. */
export function unreadableReason(head, name = '') {
  if (/^AC10\d\d/.test(head) || /\.dwg$/i.test(name)) return 'dwg';
  if (head.startsWith('AutoCAD Binary DXF')) return 'binary';
  return '';
}

/** Membaca File bertahap; `onProgress(0..1)`. */
export async function readDxfFile(file, { onProgress, signal } = {}) {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 32).arrayBuffer());
  const reason = unreadableReason(head, file.name);
  if (reason) throw Object.assign(new Error(reason), { reason });
  const reader = new DxfReader();
  const decoder = new TextDecoder();
  const step = 2 * 1024 * 1024;
  for (let at = 0; at < file.size; at += step) {
    if (signal?.aborted) throw Object.assign(new Error('batal'), { reason: 'aborted' });
    const last = at + step >= file.size;
    reader.push(decoder.decode(await file.slice(at, at + step).arrayBuffer(), { stream: !last }));
    onProgress?.(Math.min(1, (at + step) / file.size));
  }
  return reader.end();
}

/** Menelusuri isi gambar termasuk isi blok (koordinat gambar). Objek di layer 0 mengikuti layer bloknya. */
export function walkDxf(dxf, visit, { maxDepth = 5 } = {}) {
  const walk = (entities, matrix, layer, depth) => {
    for (const entity of entities) {
      const own = layer && entity.l === '0' ? layer : entity.l;
      const at = matrix ? ([x, y]) => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]] : (p) => p;
      if (entity.k === 'path') visit({ k: 'path', l: own, p: matrix ? entity.p.map(at) : entity.p }, depth);
      else {
        const [x, y] = at([entity.x, entity.y]);
        visit({ ...entity, l: own, x, y, ...(entity.k === 'circle' && matrix ? { r: entity.r * Math.hypot(matrix[0], matrix[1]) } : {}) }, depth);
        const block = entity.k === 'insert' && depth < maxDepth ? dxf.blocks.get(entity.b) : null;
        if (block?.length) {
          const cos = Math.cos(entity.r);
          const sin = Math.sin(entity.r);
          const local = [cos * entity.sx, sin * entity.sx, -sin * entity.sy, cos * entity.sy];
          const tx = entity.x - (local[0] * block.base[0] + local[2] * block.base[1]);
          const ty = entity.y - (local[1] * block.base[0] + local[3] * block.base[1]);
          const m = matrix || [1, 0, 0, 1, 0, 0];
          walk(block, [
            m[0] * local[0] + m[2] * local[1],
            m[1] * local[0] + m[3] * local[1],
            m[0] * local[2] + m[2] * local[3],
            m[1] * local[2] + m[3] * local[3],
            m[0] * tx + m[2] * ty + m[4],
            m[1] * tx + m[3] * ty + m[5],
          ], own, depth + 1);
        }
      }
    }
  };
  walk(dxf.entities, null, null, 0);
}
