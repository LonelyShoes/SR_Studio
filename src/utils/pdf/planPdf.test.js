import { describe, expect, it } from 'vitest';
import { jsPDF } from 'jspdf';
import { DEFAULT_COMPANY, normalizeCompany } from '../company.js';
import { addPoint, emptyLayout, normalizeLayout } from '../calc/mepLayout.js';
import { addFloor, buildFloors } from '../calc/planFloors.js';
import { addRoom } from '../calc/planWalls.js';
import { buildPlanPdf, dimensionStops, openingCodes, planScale, sheetsOf } from './planPdf.js';

const company = normalizeCompany({ ...DEFAULT_COMPANY, name: 'CV CONTOH' });
const project = { name: 'Rumah Contoh', location: 'Kota Contoh' };
const textOf = (doc) => Buffer.from(doc.output('arraybuffer')).toString('latin1');
const house = () => normalizeLayout({
  ...addRoom(addRoom(emptyLayout(), { i: 'a', n: 'Kamar', x: 0, y: 0, w: 4, d: 4 }), { i: 'b', n: 'Dapur', x: 4, y: 0, w: 3, d: 4 }),
  op: [{ i: 'o1', k: 'pintu', x: 4, y: 2, l: 0.9, h: 2.1, z: 0 }, { i: 'o2', k: 'jendela', x: 2, y: 0, l: 1.2, h: 1.2, z: 0.9 }],
  tg: [{ i: 't', x: 0.1, y: 2.9, w: 3.8, d: 1, r: 0 }],
});
const twoFloors = () => {
  const ground = addPoint(addPoint(house(), 'panel', 0.1, 0.5), 'lampu', 2, 2);
  return buildFloors(ground, addFloor(buildFloors(ground, null), 'x'));
};
const build = (more = {}) => buildPlanPdf({ jsPDF }, { company, project, floors: twoFloors(), date: '2026-12-24', ...more });

describe('PDF denah', () => {
  it('skala baku terbesar yang muat', () => {
    expect(planScale(7, 4, 190, 160)).toBe(50);
    expect(planScale(12, 8, 190, 160)).toBe(75);
    expect(planScale(9000, 10, 190, 160) % 1000).toBe(0);
  });

  it('garis ukuran dari as dinding, kode bukaan per ukuran', () => {
    expect(dimensionStops(house(), 0)).toEqual([0, 4, 7]);
    expect(dimensionStops(house(), 1)).toEqual([0, 4]);
    expect(openingCodes(twoFloors()).map((g) => [g.code, g.count])).toEqual([['J1', 2], ['P1', 2]]);
  });

  it('satu lembar per lantai dan jenis yang ada isinya', () => {
    expect(twoFloors().map(sheetsOf)).toEqual([['denah', 'listrik'], ['denah']]);
    const doc = build();
    expect(doc.getNumberOfPages()).toBe(3);
    const raw = textOf(doc);
    for (const text of ['Denah Lantai 1', 'Denah Lantai 2', 'Instalasi Listrik Lantai 1', '1 : 50', 'CV CONTOH', 'Rumah Contoh', 'Dapur', 'Kamar', '7,00', 'Lembar 3 dari 3', '24 Desember 2026']) expect(raw).toContain(text);
    expect(raw).not.toContain('NaN');
    expect(build({ kinds: ['listrik'] }).getNumberOfPages()).toBe(1);
  });

  it('kertas A3 mendatar; tanpa denah tidak ada PDF', () => {
    const { width, height } = build({ paper: 'a3' }).internal.pageSize;
    expect([Math.round(width), Math.round(height)]).toEqual([420, 297]);
    expect(buildPlanPdf({ jsPDF }, { company, project, floors: buildFloors(null, null), date: '2026-12-24' })).toBeNull();
  });
});
