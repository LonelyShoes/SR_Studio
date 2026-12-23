import { describe, expect, it } from 'vitest';
import { captureInputs } from '../calcTrace.js';
import { parseDxf } from './dxf.js';
import { defaultMapping, findArchitecture, importPlan, inventory, mergeImport, shiftLayout } from './dxfMep.js';
import { sampleWallDxf } from './dxfSample.js';
import { emptyLayout, movePoint, normalizeLayout } from './mepLayout.js';
import * as K from './planColumns.js';
import { lineResult } from './planLines.js';
import { addRoom, addWallPath, moveWall } from './planWalls.js';
import { buildRebarElement, buildRebarFromLengths } from './rebar.js';

const house = () => addRoom(emptyLayout(), { i: 'a', n: 'a', x: 0, y: 0, w: 6, d: 4 });
const box = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d], [x, y]];
const turn = (path, deg) => path.map(([x, y]) => {
  const r = (deg * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
});

describe('kolom dari gambar CAD', () => {
  it('garis tepi, arsiran segitiga, dan salinannya menjadi satu kolom', () => {
    const outline = box(1, 2, 0.15, 0.15);
    const hatch = [[1, 2], [1.15, 2.15], [1, 2.15], [1, 2]];
    const sliver = [[1, 2], [1.15, 2.1], [1.02, 2.14], [1, 2]];
    const columns = K.columnsFromPaths([hatch, sliver, outline, outline]);
    expect(columns).toHaveLength(1);
    expect(columns[0]).toMatchObject({ w: 0.15, d: 0.15 });
    expect(columns[0].x).toBeCloseTo(1.075);
    expect(columns[0].y).toBeCloseTo(2.075);
  });

  it('garis lepas digabung; ukuran yang bukan kolom diabaikan', () => {
    const lines = box(0, 0, 0.2, 0.3).slice(1).map((p, k) => [box(0, 0, 0.2, 0.3)[k], p]);
    const [column, ...rest] = K.columnsFromPaths([...lines, box(3, 0, 4, 0.3), box(8, 0, 0.02, 0.02), [[9, 9], [9.2, 9]]]);
    expect(rest).toHaveLength(0);
    expect([column.w, column.d].sort()).toEqual([0.2, 0.3]);
  });

  it('kolom miring tetap berukuran asli', () => {
    const [column] = K.columnsFromPaths([turn(box(2, 1, 0.3, 0.15), 30)]);
    expect(column).toMatchObject({ w: 0.3, d: 0.15, a: 30 });
  });

  it('rumah contoh: 6 kolom ikut masuk, ikut bergeser, dan diganti saat impor ulang', () => {
    const dxf = parseDxf(sampleWallDxf());
    const inv = inventory(dxf);
    const { plans, backdrop } = findArchitecture(dxf, defaultMapping(inv.layers), inv.scale);
    const { layout } = importPlan(plans[0], backdrop, inv, { scale: inv.scale });
    expect(K.columnResult(layout, 'kolom')).toMatchObject({ total: 6, count: 6, groups: [{ key: '0.15x0.15', count: 6 }] });
    expect(shiftLayout(layout, 1, 2).co[0].x).toBeCloseTo(layout.co[0].x + 1);
    const again = mergeImport(K.addColumn(layout, 1, 1), { ...layout }, ['dinding']);
    expect(again.layout.co).toHaveLength(6);
  });
});

describe('menyunting & menghitung kolom', () => {
  it('sudut dan pertemuan dinding; tidak menumpuk kolom yang ada', () => {
    const layout = addWallPath(house(), [[3, 0], [3, 4]]);
    expect(K.wallJunctions(layout)).toHaveLength(6);
    const once = K.addColumnsAtJunctions(layout);
    expect(once.co).toHaveLength(6);
    expect(K.addColumnsAtJunctions(once)).toBe(once);
    const cross = addWallPath(addWallPath(emptyLayout(), [[0, 2], [4, 2]]), [[2, 0], [2, 4]]);
    expect(K.wallJunctions(cross)).toHaveLength(5);
  });

  it('pilihan kolom dan footplat terpisah dan bertahan setelah disimpan', () => {
    const base = K.addColumnsAtJunctions(house());
    const [a, b] = base.co.map((c) => c.i);
    let layout = K.countColumns(base, 'footplat', [a, b], false);
    layout = K.updateColumns(layout, [a], { w: 0.3, d: 0.2 });
    layout = normalizeLayout(JSON.parse(JSON.stringify(layout)));
    expect(K.columnResult(layout, 'footplat')).toMatchObject({ total: 4, count: 2 });
    expect(K.columnResult(layout, 'kolom').groups.map((g) => [g.key, g.count])).toEqual([['0.2x0.3', 1], ['0.15x0.15', 3]]);
    expect(K.countColumns(layout, 'footplat', [a, b], true).co.every((c) => !('nf' in c))).toBe(true);
  });

  it('kolom ikut saat dindingnya digeser; data rusak dibuang', () => {
    const base = K.addColumnsAtJunctions(house());
    const wall = base.wl.find((w) => w.p[0] === 6 && w.p[2] === 6);
    const moved = moveWall(base, wall.i, 1, 0, movePoint);
    expect(moved.co.map((c) => c.x).sort()).toEqual([0, 0, 7, 7]);
    expect(normalizeLayout({ ...base, co: [{ i: 'x', x: 1 }, null, { i: 'y', x: 1, y: 1, w: 0, d: 1 }] }).co).toEqual([]);
    expect(normalizeLayout({ wl: [] }).co).toEqual([]);
  });
});

describe('tulangan dari denah', () => {
  const form = { elements: [], kode: '', tipeStruktur: 'sloof', jmlElemen: '1', panjangElemen: '', inIsBoundary: false, pokokQty: '4', pokokDia: '10', pokokTipe: 'polos', pokokKait: '0.4', hasSengkang: true, sengkangP: '10', sengkangL: '15', sengkangJarak: '15', sengkangDia: '6', sengkangTipe: 'polos', hasAnchor: true, anchorFaktorTanam: '40', anchorFaktorLewatan: '40' };

  it('tiap jalur sloof punya kait dan sengkang sendiri', () => {
    const lengths = lineResult(addWallPath(house(), [[3, 0], [3, 4]]), 'sloof').lines.map((l) => l.axis);
    const element = buildRebarFromLengths(form, lengths);
    expect(element).toMatchObject({ kode: 'SLOOF-1', panjangElemen: 24, jmlElemen: 5, hasAnchor: false });
    const main = element.cutPieces.filter((p) => p.role === 'Tulangan Pokok');
    expect(main.reduce((sum, p) => sum + p.length * p.qty, 0)).toBeCloseTo((24 + 5 * 0.4) * 4);
    const single = (length) => buildRebarElement({ ...form, panjangElemen: String(length) }).cutPieces[1].qty;
    const ties = element.cutPieces.filter((p) => p.role !== 'Tulangan Pokok').reduce((sum, p) => sum + p.qty, 0);
    expect(ties).toBe(2 * single(6) + 3 * single(4));
    expect(new Set(element.cutPieces.map((p) => p.id)).size).toBe(element.cutPieces.length);
    expect(buildRebarFromLengths(form, []).error).toBeTruthy();
  });

  it('jejak menyertakan denah hanya bila dipakai', () => {
    const layout = JSON.stringify(K.addColumnsAtJunctions(house()));
    const store = { sr_calc_mep_layout: layout, sr_calc_rb_elements: '[{"id":1,"denah":1}]', sr_calc_fd_active_sub: '"footplat"', sr_calc_fd_fp_list: '[{"id":1}]' };
    expect(JSON.stringify(captureInputs(store, 'rebar'))).toContain('\\"co\\"');
    expect(captureInputs(store, 'foundation')).not.toHaveProperty('sr_calc_mep_layout');
    expect(captureInputs({ ...store, sr_calc_fd_fp_list: '[{"id":1,"denah":1}]' }, 'foundation')).toHaveProperty('sr_calc_mep_layout');
  });
});
