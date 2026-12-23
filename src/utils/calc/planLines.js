/**
 * Jalur pondasi batu kali, sloof, dan balok dari denah (murni). Jalurnya mengikuti as dinding dan menerus di pintu.
 *
 *  dinding: ikut dihitung kecuali ditandai  nb:1 (tanpa pondasi) / ns:1 (tanpa sloof) / nr:1 (tanpa balok di atasnya)
 *  garis batas (tanpa dinding, mis. tepi teras): dihitung hanya bila ditandai  f:1 (pondasi) / s:1 (sloof) / r:1 (balok)
 */
import { addBoundary } from './planRooms.js';
import { netLengths, overlapOn, updateWall, wallLength } from './planWalls.js';

export const LINE_USES = Object.freeze({
  foundation: { skip: 'nb', keep: 'f' },
  sloof: { skip: 'ns', keep: 's' },
  balok: { skip: 'nr', keep: 'r' },
});

/**
 * Panjang jalur. `width` = lebar (rata-rata) pondasi/sloof: jalur sekat dihitung sampai sisi jalur yang ditumpunya dan
 * persilangan dihitung sekali, supaya volume di pertemuan tidak dobel. Sudut tetap as ke as.
 */
export function lineResult(layout, use, width = 0) {
  const { skip, keep } = LINE_USES[use];
  const all = [
    ...layout.wl.map((w) => ({ id: w.i, kind: 'wall', p: w.p, t: w.t, counted: !w[skip], bare: Boolean(w.n) })),
    ...layout.bl.map((b) => ({ id: b.i, kind: 'bound', p: b.p, t: layout.wt, counted: Boolean(b[keep]), bare: false })),
  ];
  const counted = all.filter((line) => line.counted).map((line) => ({ ...line, i: line.id }));
  const lengths = netLengths(counted, Math.max(0, width));
  const stacked = counted.filter((a, i) => counted.some((b, j) => {
    const range = j < i && overlapOn(a.p, b, 0.06);
    return range && range[1] - range[0] > 0.2;
  }));
  return {
    lines: all.map((line) => ({ ...line, axis: wallLength(line), length: lengths.get(line.id) || 0 })),
    count: counted.length,
    skipped: layout.wl.filter((w) => w[skip]).length,
    axis: counted.reduce((sum, line) => sum + wallLength(line), 0),
    length: Math.round(counted.reduce((sum, line) => sum + lengths.get(line.id), 0) * 100) / 100,
    stacked: stacked.map(({ id, kind }) => ({ id, kind })),
    // Dikecualikan dari luas dinding, tetapi masih dihitung di sini.
    bare: counted.filter((line) => line.bare).length,
  };
}

/** Menandai satu jalur dihitung atau tidak. */
export function setLine(layout, use, { kind, id }, on) {
  const { skip, keep } = LINE_USES[use];
  if (kind === 'wall') return updateWall(layout, id, { [skip]: on ? undefined : 1 });
  return {
    ...layout,
    bl: layout.bl.map((b) => {
      if (b.i !== id) return b;
      const { [keep]: _old, ...rest } = b;
      return on ? { ...rest, [keep]: 1 } : rest;
    }),
  };
}

/** Menandai banyak jalur sekaligus; `pick(line)` → dihitung atau tidak. */
export const setLines = (layout, use, pick) => lineResult(layout, use).lines.reduce((next, line) => (pick(line) === line.counted ? next : setLine(next, use, line, pick(line))), layout);

/** Jalur baru tanpa dinding: tepi teras untuk pondasi dan sloof sekaligus, atau balok bentang bebas. */
export function addLine(layout, path, use = 'foundation') {
  const known = new Set(layout.bl.map((b) => b.i));
  const next = addBoundary(layout, path);
  return { ...next, bl: next.bl.map((b) => (known.has(b.i) ? b : { ...b, ...(use === 'balok' ? { r: 1 } : { f: 1, s: 1 }) })) };
}
