import { describe, expect, it } from 'vitest';
import { captureInputs } from '../calcTrace.js';
import { parseDxf } from './dxf.js';
import { defaultMapping, findArchitecture, importPlan, inventory, mergeImport } from './dxfMep.js';
import { sampleWallDxf } from './dxfSample.js';
import { emptyLayout, normalizeLayout } from './mepLayout.js';
import * as R from './planRooms.js';
import * as W from './planWalls.js';

const room = (i, x, y, w, d) => ({ i, n: i, x, y, w, d });
const make = (...rooms) => rooms.reduce((layout, r) => W.addRoom(layout, r), emptyLayout());

describe('ruang denah: luas & keliling', () => {
  it('ruang 4 × 3 m (as) dengan dinding 15 cm: 3,85 × 2,85 m di muka dalam', () => {
    const [a] = R.findRooms(make(room('Kamar', 0, 0, 4, 3)));
    expect(a).toMatchObject({ n: 'Kamar', floor: true, ceiling: true });
    expect(a.area).toBeCloseTo(3.85 * 2.85);
    expect(a.perimeter).toBeCloseTo(2 * (3.85 + 2.85));
  });

  it('dua ruang bersebelahan dan ruang berbentuk L', () => {
    const rooms = R.findRooms(make(room('a', 0, 0, 4, 3), room('b', 4, 0, 2, 2)));
    expect(rooms.map((r) => r.n).sort()).toEqual(['a', 'b']);
    expect(rooms.find((r) => r.n === 'b').area).toBeCloseTo(1.85 * 1.85);
    const L = W.addWallPath(emptyLayout(), [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4], [0, 0]]);
    const [l] = R.findRooms(L);
    expect(l.area).toBeCloseTo(3.85 * 1.85 + 1.85 * 2);
    expect(l.perimeter).toBeCloseTo(2 * (3.85 + 3.85));
    expect(W.wallResult(L).length).toBeCloseTo(16);
  });

  it('pintu mengurangi plint di kedua sisi, jendela tidak; area basah tanpa plint', () => {
    let layout = make(room('a', 0, 0, 4, 3), room('b', 4, 0, 2, 3));
    layout = W.addOpening(W.addOpening(layout, 'pintu', 4, 1.5), 'jendela', 2, 0);
    let [a, b] = R.findRooms(layout).sort((p, q) => p.n.localeCompare(q.n));
    expect([a.doors, b.doors]).toEqual([0.9, 0.9]);
    expect(a.plint).toBeCloseTo(13.4 - 0.9);
    layout = R.updateRoomTag(layout, b, { b: 1, n: 'KM' });
    b = R.findRooms(layout).find((r) => r.n === 'KM');
    expect(b).toMatchObject({ wet: true, plint: 0 });
    expect(R.roomTotals(R.findRooms(layout), 'floor')).toMatchObject({ count: 2, wet: b.area });
  });

  it('tembok pendek di dalam ruang dan kolom dinding yang berdiri sendiri mengurangi luas', () => {
    const stub = W.addWallPath(make(room('a', 0, 0, 4, 3)), [[2, 0], [2, 1]]);
    expect(R.findRooms(stub)[0].area).toBeCloseTo(3.85 * 2.85 - 0.15 * (1 - 0.075));
    const island = W.addWallPath(make(room('a', 0, 0, 6, 6)), [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]]);
    const rooms = R.findRooms(island).sort((p, q) => q.area - p.area);
    expect(rooms).toHaveLength(2);
    expect(rooms[0].area).toBeCloseTo(5.85 ** 2 - 2.15 ** 2);
    expect(rooms[1].area).toBeCloseTo(1.85 ** 2);
  });

  it('garis batas menutup teras dan membagi ruang, tanpa menambah dinding, plint, atau lis', () => {
    const open = W.addWallPath(emptyLayout(), [[0, 3], [0, 0], [4, 0], [4, 3]]);
    expect(R.findRooms(open)).toEqual([]);
    const closed = R.addBoundary(open, [[0, 3], [4, 3]]);
    const [teras] = R.findRooms(closed);
    expect(teras.area).toBeCloseTo(3.85 * 2.925);
    expect(teras.perimeter).toBeCloseTo(3.85 + 2 * 2.925);
    expect(W.wallResult(closed).length).toBeCloseTo(W.wallResult(open).length);
    const split = R.findRooms(R.addBoundary(make(room('a', 0, 0, 4, 3)), [[2, 0], [2, 3]]));
    expect(split).toHaveLength(2);
    expect(split[0].area + split[1].area).toBeCloseTo(3.85 * 2.85);
  });

  it('dinding yang dikecualikan dari hitungan bata tetap membatasi ruang', () => {
    const layout = make(room('a', 0, 0, 4, 3));
    expect(R.findRooms(W.updateWall(layout, layout.wl[0].i, { n: 1 }))).toHaveLength(1);
  });
});

describe('ruang denah: keterangan', () => {
  it('nama dan pilihan tersimpan, bertahan setelah dinding digeser dan dimuat ulang', () => {
    const base = make(room('a', 0, 0, 4, 3));
    let layout = R.updateRoomTag(base, R.findRooms(base)[0], { n: 'Dapur', nc: 1 });
    layout = R.updateRoomTag(layout, R.findRooms(layout)[0], { nf: 1 });
    expect(layout.rm).toHaveLength(1);
    layout = normalizeLayout(JSON.parse(JSON.stringify(W.moveWall(layout, W.hostOf(layout, { x: 2, y: 0 }).wall.i, 0, -1))));
    const [r] = R.findRooms(layout);
    expect(r).toMatchObject({ n: 'Dapur', floor: false, ceiling: false });
    expect(r.area).toBeCloseTo(3.85 * 3.85);
    const back = R.updateRoomTag(layout, r, { nc: undefined, n: '' });
    expect(R.findRooms(back)[0]).toMatchObject({ n: 'a', ceiling: true });
  });

  it('garis batas ikut dinding yang digeser', () => {
    const layout = R.addBoundary(W.addWallPath(emptyLayout(), [[0, 3], [0, 0], [4, 0], [4, 3]]), [[0, 3], [4, 3]]);
    const moved = W.moveWall(layout, W.hostOf(layout, { x: 4, y: 1.5 }).wall.i, 1, 0);
    expect(moved.bl[0].p).toEqual([0, 3, 5, 3]);
    expect(R.findRooms(moved)).toHaveLength(1);
  });

  it('gambar CAD: ruang bernama dari teks, KM/WC menjadi area basah, kode lain diabaikan', () => {
    const dxf = parseDxf(sampleWallDxf());
    const inv = inventory(dxf);
    const { plans, backdrop } = findArchitecture(dxf, defaultMapping(inv.layers), inv.scale);
    const { layout } = mergeImport(emptyLayout(), importPlan(plans[0], backdrop, inv, { scale: inv.scale }).layout, ['dinding']);
    const rooms = R.findRooms(layout);
    expect(rooms.map((r) => [r.n, r.wet])).toEqual([['R. Tamu', false], ['KM/WC', true]]);
    expect(rooms[0].area).toBeCloseTo(3.35 * 3.85, 1);
    expect(rooms[1].area).toBeCloseTo(2.35 * 3.85, 1);
    expect(rooms[0].doors).toBeCloseTo(1.7, 1);
  });
});

it('jejak lantai & plafon mencatat denah hanya bila dipakai', () => {
  const layout = JSON.stringify({ v: 1, wl: [], bl: [], rm: [], pts: [{ i: 'p' }] });
  expect(JSON.parse(captureInputs({ sr_calc_fl_cara: '"denah"', sr_calc_mep_layout: layout }, 'floor').sr_calc_mep_layout)).toEqual({ v: 1, wl: [], bl: [], rm: [] });
  expect(captureInputs({ sr_calc_cl_rooms: '[{"id":1}]', sr_calc_mep_layout: layout }, 'plafond')).not.toHaveProperty('sr_calc_mep_layout');
  expect(captureInputs({ sr_calc_cl_rooms: '[]', sr_calc_mep_layout: layout }, 'plafond').sr_calc_cl_cara).toBe('"denah"');
});
