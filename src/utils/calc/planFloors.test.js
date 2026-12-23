import { describe, expect, it } from 'vitest';
import { captureInputs, createTrace, restoredInputs } from '../calcTrace.js';
import { concreteElement } from './concrete.js';
import { shiftLayout } from './dxfMep.js';
import { addPoint, emptyLayout, layoutResult, normalizeLayout } from './mepLayout.js';
import { addColumn } from './planColumns.js';
import * as F from './planFloors.js';
import { addLine, setLine } from './planLines.js';
import { findRooms, updateRoomTag } from './planRooms.js';
import { addRoom, removeWall } from './planWalls.js';

const house = () => addRoom(emptyLayout(), { i: 'a', n: 'Kamar', x: 0, y: 0, w: 6, d: 4 });
const withColumn = () => addColumn(house(), 0, 0, { w: 0.2, d: 0.2 });
/** Lantai 1 + salinannya; `edit` mengubah lantai 2. */
const two = (ground = house(), edit = (l) => l) => {
  const upper = F.addFloor(F.buildFloors(ground, null), 'b');
  return F.buildFloors(ground, F.updateFloor(upper, 'b', edit(upper.f[0].l)));
};

describe('susunan lantai', () => {
  it('denah lama tetap menjadi Lantai 1; data rusak diabaikan', () => {
    const ground = house();
    const floors = F.buildFloors(ground, { v: 1, f: [null, { i: 'x' }, { i: 'b', l: ground }] });
    expect(floors.map((f) => [f.id, f.name, f.z])).toEqual([['1', 'Lantai 1', 0], ['b', 'Lantai 2', 3.12]]);
    expect(floors[0].raw).toBe(ground);
    expect(F.buildFloors(null, 'rusak')).toHaveLength(1);
  });

  it('lantai baru menyalin dinding dan kolom teratas tanpa instalasi', () => {
    const [, second] = two(addPoint(withColumn(), 'lampu', 3, 2));
    expect(second.layout.wl).toHaveLength(4);
    expect(second.layout.co).toHaveLength(1);
    expect(second.layout.pts).toHaveLength(0);
  });

  it('hapus dan ubah hanya menyentuh lantai itu; jumlah lantai dibatasi', () => {
    let upper = null;
    for (let k = 0; k < 12; k += 1) upper = F.addFloor(F.buildFloors(house(), upper), `f${k}`);
    expect(upper.f).toHaveLength(F.MAX_UPPER);
    expect(F.removeFloor(upper, 'f0').f.map((f) => f.i)).not.toContain('f0');
    const changed = F.updateFloor(upper, 'f1', emptyLayout());
    expect(changed.f[0]).toBe(upper.f[0]);
    expect(changed.f[1].l.wl).toHaveLength(0);
  });

  it('impor lantai atas ditumpuk ke dinding di bawahnya', () => {
    const bg = { w: [0, 0, 600, 0, 600, 0, 600, 400, 600, 400, 0, 400, 0, 400, 0, 0], d: [] };
    const base = normalizeLayout({ ...house(), bg });
    const moved = F.alignToFloor(normalizeLayout(shiftLayout(base, 2, 1)), base);
    expect(moved.aligned).toBe(true);
    expect(moved.layout.wl[0].p).toEqual(base.wl[0].p);
    const other = normalizeLayout({ ...house(), bg: { w: [0, 0, 111, 0, 7, 7, 7, 230, 9, 9, 180, 9], d: [] } });
    expect(F.alignToFloor(other, base)).toEqual({ layout: other, aligned: false });
  });
});

describe('jumlah beberapa lantai', () => {
  it('dinding, ruang, dan pelat', () => {
    const floors = two();
    const one = F.wallsOf(floors.slice(0, 1)).net;
    expect(F.wallsOf(floors).net).toBeCloseTo(one * 2);
    expect(F.roomsOf(floors, 'ceiling').map((r) => r.n)).toEqual(['Lt 1 Kamar', 'Lt 2 Kamar']);
    expect(F.roomsOf(floors.slice(0, 1), 'ceiling')[0].n).toBe('Kamar');
    // (6 − 0,15) × (4 − 0,15)
    expect(F.roomTotalsOf(floors.slice(1), 'slab').area).toBeCloseTo(22.52, 1);
    const hole = two(house(), (l) => updateRoomTag(l, findRooms(l)[0], { np: 1 }));
    expect(F.roomTotalsOf(hole.slice(1), 'slab').area).toBe(0);
    expect(F.roomTotalsOf(hole.slice(1), 'floor').area).toBeGreaterThan(22);
  });

  it('kolom dipisah menurut tinggi lantai', () => {
    const floors = two(withColumn(), (l) => ({ ...l, wh: 3.5 }));
    expect(F.columnsOf(floors).groups.map((g) => [g.h, g.count])).toEqual([[3, 1], [3.5, 1]]);
    expect(F.columnsOf(floors, 4).groups.map((g) => [g.h, g.count])).toEqual([[4, 2]]);
  });

  it('balok punya pilihan sendiri, terpisah dari sloof', () => {
    const ground = house();
    const wall = { kind: 'wall', id: ground.wl[0].i };
    const skip = normalizeLayout(setLine(ground, 'balok', wall, false));
    const floors = F.buildFloors(skip, null);
    expect(F.linesOf(floors, 'balok').axis).toBeCloseTo(20 - Math.hypot(ground.wl[0].p[2] - ground.wl[0].p[0], ground.wl[0].p[3] - ground.wl[0].p[1]));
    expect(F.linesOf(floors, 'sloof').axis).toBeCloseTo(20);
    const free = F.buildFloors(normalizeLayout(addLine(ground, [[3, 0], [3, 4]], 'balok')), null);
    expect(F.linesOf(free, 'balok').axes).toHaveLength(5);
    expect(F.linesOf(free, 'sloof').axes).toHaveLength(4);
    expect(F.linesOf(two(), 'balok').axes).toHaveLength(8);
  });

  it('cor pelat dari luas denah', () => {
    const slab = concreteElement({ currentType: 'pelat', inPelatLuas: 22.5, inPelatTebal: '12', inPelatMetode: 'bondek', inPelatJumlah: '3' });
    expect(slab).toMatchObject({ qty: 1, bondek: 22.5, wiremesh: 3, dimText: '22,50 m² × 12cm (BONDEK)' });
    expect(slab.volume).toBeCloseTo(2.7);
  });
});

describe('instalasi antar lantai', () => {
  const lamp = (l) => addPoint(l, 'lampu', 2, 0);
  const ground = addPoint(house(), 'panel', 0, 0);

  it('satu lantai: sama dengan hasil denah biasa', () => {
    const layout = lamp(ground);
    const plain = layoutResult(layout);
    const all = F.buildingResult(F.buildFloors(layout, null));
    expect(all.circuits).toEqual(plain.circuits);
    expect(all.plumbing).toEqual({ dia: plain.plumbing.dia, qty: plain.plumbing.qty, measured: plain.plumbing.measured, has: plain.plumbing.has });
  });

  it('kabel naik: mendatar ke panel + beda tinggi', () => {
    const floors = two(ground, (l) => addPoint(lamp(l), 'naik', 2, 0));
    const { circuits, riser } = F.buildingResult(floors);
    const [line] = Object.values(riser.b);
    expect(line).toEqual({ length: 3.62, open: false }); // 2 + (3,12 − 1,5)
    const alone = layoutResult(floors[1].layout).circuits[0];
    const merged = circuits.find((c) => c.id.startsWith('b:'));
    expect(merged.nama).toMatch(/^Lt 2 /);
    expect(merged.panjangKabelRaw).toBeCloseTo(alone.panjangKabelRaw + 3.62 * 1.1);
    expect(F.buildingResult(floors, new Set(['1'])).circuits.every((c) => c.id.startsWith('1:'))).toBe(true);
  });

  it('tanpa panel di bawah: hanya setinggi lantainya dan ditandai', () => {
    const { riser } = F.buildingResult(two(house(), (l) => addPoint(lamp(l), 'naik', 2, 0)));
    expect(Object.values(riser.b)).toEqual([{ length: 3.12, open: true }]);
  });

  it('pipa: hanya jaringan yang dipakai lantai itu yang turun', () => {
    const wet = addPoint(addPoint(house(), 'sumber', 0, 0), 'kran', 3, 0);
    const { riser, plumbing } = F.buildingResult(two(wet, (l) => addPoint(addPoint(l, 'kran', 3, 1), 'naikAir', 3, 0)));
    expect(Object.keys(riser.b)).toEqual(['ab']);
    expect(riser.b.ab.length).toBeCloseTo(3.12);
    expect(plumbing.qty.kran).toBe(2);
  });
});

describe('jejak denah bertingkat', () => {
  const floors = (list) => JSON.stringify({ v: 1, f: list });
  const snapshot = { sr_calc_mep_layout: JSON.stringify({ wl: [{ i: 'a' }] }), sr_calc_mep_floors: floors([{ i: 'b', l: { wl: [{ i: 'c' }], pts: [{ i: 'p' }] } }]), sr_calc_wall_cara_luas: '"denah"' };

  it('lantai atas ikut dicatat; pondasi hanya Lantai 1', () => {
    expect(JSON.parse(captureInputs(snapshot, 'wall').sr_calc_mep_floors)).toEqual({ v: 1, f: [{ i: 'b', l: { wl: [{ i: 'c' }] } }] });
    expect(captureInputs({ ...snapshot, sr_calc_fd_bk_cara: '"denah"' }, 'foundation')).not.toHaveProperty('sr_calc_mep_floors');
  });

  it('pemulihan menjaga instalasi dan lantai yang dibuat belakangan', () => {
    const trace = createTrace({ calc: 'wall', inputs: captureInputs(snapshot, 'wall') });
    const now = { ...snapshot, sr_calc_mep_floors: floors([{ i: 'b', l: { wl: [], pts: [{ i: 'q' }] } }, { i: 'd', l: { wl: [] } }]) };
    const out = restoredInputs(trace, now);
    expect(JSON.parse(out.sr_calc_mep_floors).f).toEqual([{ i: 'b', l: { wl: [{ i: 'c' }], pts: [{ i: 'q' }] } }, { i: 'd', l: { wl: [] } }]);
    expect(JSON.parse(out.sr_calc_wall_lantai)).toEqual({ wall: ['d'] });
  });

  it('jejak MEP sebelum ada lantai atas: lantai itu tetap ada, tidak ikut dihitung', () => {
    const trace = createTrace({ calc: 'mep', inputs: { sr_calc_mep_layout: '{"wl":[]}' } });
    const out = restoredInputs(trace, snapshot);
    expect(out.sr_calc_mep_floors).toBe(snapshot.sr_calc_mep_floors);
    expect(JSON.parse(out.sr_calc_mep_lantai)).toEqual({ listrik: ['b'] });
  });

  it('dinding yang dihapus dari lantai atas tidak mengubah lantai 1', () => {
    const list = two(house(), (l) => removeWall(l, l.wl[0].i));
    expect(list.map((f) => f.layout.wl.length)).toEqual([4, 3]);
  });
});
