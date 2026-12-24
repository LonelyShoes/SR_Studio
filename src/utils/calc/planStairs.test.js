import { describe, expect, it } from 'vitest';
import { captureInputs } from '../calcTrace.js';
import { stairsModel } from '../structure3d/model.js';
import { concreteElement } from './concrete.js';
import { mergeImport, shiftLayout } from './dxfMep.js';
import { emptyLayout, normalizeLayout } from './mepLayout.js';
import { concreteFromPlan, rebuildList } from './planElements.js';
import * as F from './planFloors.js';
import { findRooms, netRoom } from './planRooms.js';
import { addStair, areaInRect, removeStair, stairSize, stairTreads, updateStair } from './planStairs.js';
import { addRoom } from './planWalls.js';

const house = () => addRoom(emptyLayout(), { i: 'a', n: 'Kamar', x: 0, y: 0, w: 6, d: 4 });
const STRAIGHT = { i: 't1', x: 1, y: 1, w: 4, d: 1, r: 0 };
const TURN = { i: 't2', x: 1, y: 0.5, w: 3, d: 2, r: 0, u: 1 };
const withStair = (stair = STRAIGHT) => normalizeLayout({ ...house(), tg: [stair] });
const two = (ground = withStair()) => F.buildFloors(ground, F.addFloor(F.buildFloors(ground, null), 'b'));
const planOf = (floors) => ({ floors, ground: floors[0], counted: (use, from = 1) => floors.filter((f) => f.no >= from) });

describe('ukuran tangga', () => {
  it('lurus: tinggi lantai menentukan jumlah tanjakan', () => {
    const size = stairSize(STRAIGHT, 3.12);
    expect(size).toMatchObject({ steps: 17, width: 1, run: 4, landing: 0, needed: 4 });
    expect(size.rise * size.steps).toBeCloseTo(3.12, 6);
    expect(size.going).toBeCloseTo(0.25, 6);
  });

  it('U: dua lajur dan bordes selebar kotak', () => {
    expect(stairSize(TURN, 3.12)).toMatchObject({ steps: 17, width: 1, run: 4, landing: 2, going: 0.25, needed: 3 });
  });

  it.each([STRAIGHT, TURN])('pijakan menutupi kotak, naik berurutan, dan berakhir satu tanjakan di bawah lantai atas', (base) => {
    for (const r of [0, 1, 2, 3]) {
      const stair = r % 2 ? { ...base, w: base.d, d: base.w, r } : { ...base, r };
      const { treads, path } = stairTreads(stair, 3.12);
      const { steps, rise } = stairSize(stair, 3.12);
      expect(treads).toHaveLength(steps - 1);
      treads.forEach((tread, k) => expect(tread.z).toBeCloseTo((k + 1) * rise, 6));
      expect(treads.reduce((sum, { p }) => sum + (p[2] - p[0]) * (p[3] - p[1]), 0)).toBeCloseTo(stair.w * stair.d, 6);
      for (const [x, y] of path) expect(x >= stair.x - 1e-9 && x <= stair.x + stair.w + 1e-9 && y >= stair.y - 1e-9 && y <= stair.y + stair.d + 1e-9).toBe(true);
    }
  });
});

describe('menyunting', () => {
  it('menempel ke muka dinding dan memilih bentuk dari lebarnya', () => {
    const layout = house();
    const rooms = findRooms(layout);
    const added = addStair(layout, [0.15, 0.2, 3.5, 1.2], rooms, 's').tg[0];
    expect([added.x, added.y]).toEqual([0.08, 0.08]);
    expect(added.r).toBe(0);
    expect(added.u).toBeUndefined();
    expect(addStair(layout, [1, 1, 3, 3.5], [], 's').tg[0]).toMatchObject({ r: 1, u: 1 });
    expect(addStair(layout, [1, 1, 1.3, 3], [], 's')).toBe(layout);
  });

  it('ubah, hapus, dan data rusak dibuang', () => {
    const layout = withStair(TURN);
    expect(updateStair(layout, 't2', { u: undefined }).tg[0]).not.toHaveProperty('u');
    expect(removeStair(layout, 't2').tg).toEqual([]);
    expect(normalizeLayout({ ...house(), tg: [null, { i: 'x', x: 0 }, { ...STRAIGHT, r: 9 }] }).tg).toEqual([STRAIGHT]);
    expect(normalizeLayout({}).tg).toEqual([]);
  });

  it('ikut bergeser bersama denah dan bertahan saat dinding diimpor ulang', () => {
    expect(shiftLayout(withStair(), 2, 1).tg[0]).toMatchObject({ x: 3, y: 2 });
    expect(mergeImport(withStair(), house(), ['dinding']).layout.tg).toHaveLength(1);
  });

  it('ikut terekam di jejak hitungan', () => {
    const inputs = captureInputs({ sr_calc_mep_layout: JSON.stringify(withStair()), sr_calc_cc_elements: '[{"id":1,"denah":1}]' }, 'concrete');
    expect(JSON.parse(inputs.sr_calc_mep_layout).tg).toEqual([STRAIGHT]);
  });
});

describe('lubang tangga', () => {
  it('luas poligon di dalam kotak', () => {
    expect(areaInRect([[0, 0], [4, 0], [4, 4], [0, 4]], [3, 3, 6, 6])).toBeCloseTo(1, 9);
    expect(areaInRect([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]], [1, 1, 3, 3])).toBeCloseTo(3, 9);
    expect(areaInRect([[0, 0], [1, 0], [1, 1], [0, 1]], [5, 5, 6, 6])).toBe(0);
  });

  it('mengurangi pelat dan lantai di atas serta plafon di bawah, bukan lantai tempat tangganya berdiri', () => {
    const plain = two(house());
    const cut = two();
    const area = (floors, use, k) => F.roomTotalsOf([floors[k]], use).area;
    const full = area(plain, 'floor', 0);
    expect(area(cut, 'floor', 0)).toBeCloseTo(full, 6);
    expect(area(cut, 'ceiling', 0)).toBeCloseTo(full - 4, 3);
    expect(area(cut, 'slab', 1)).toBeCloseTo(area(plain, 'slab', 1) - 4, 3);
    expect(area(cut, 'floor', 1)).toBeCloseTo(full - 4, 3);
    expect(area(cut, 'ceiling', 1)).toBeCloseTo(full, 6);
    expect(F.roomsOf([cut[1]], 'slab')[0].area).toBeCloseTo(full - 4, 3);
  });

  it('tangga ke dak atap melubangi dak; bagian di luar ruang tidak dihitung', () => {
    const [room] = findRooms(withStair({ ...STRAIGHT, x: 4 }));
    expect(netRoom(room, 'dak').area).toBeCloseTo(room.area - (5.92 - 4), 1);
    expect(netRoom(room, 'floor').area).toBe(room.area);
  });

  it('lantai baru tidak menyalin tangga', () => {
    expect(two()[1].layout.tg).toEqual([]);
  });
});

describe('beton tangga dari denah', () => {
  it('tinggi = dinding + pelat, tangga lurus tanpa bordes', () => {
    const [element] = concreteFromPlan({ u: 'tangga', tebal: '12' }, planOf(two()), 5);
    const [h, w, run, n] = [3.12, 1, 4, 17];
    const slope = Math.hypot(run, h);
    expect(element.volume).toBeCloseTo(slope * w * 0.12 + (n * 0.5 * (h / n) * run) / n, 3);
    expect(element.bekisting).toBeCloseTo(slope * w + h * w, 3);
    expect(element.dimText).not.toContain('Bordes');
    expect(element).toMatchObject({ denah: 1, jumlah: 1 });
  });

  it('tangga sama digabung, ukuran lain terpisah, dan disusun ulang saat tinggi dinding berubah', () => {
    const ground = normalizeLayout({ ...house(), tg: [STRAIGHT, { ...STRAIGHT, i: 'x', y: 2.5 }, TURN] });
    const list = concreteFromPlan({ u: 'tangga', tebal: '12' }, planOf(two(ground)), 5);
    expect(list.map((e) => e.jumlah)).toEqual([2, 1]);
    const next = rebuildList('concrete', list, planOf(two({ ...ground, wh: 3.5 })));
    expect(next).toHaveLength(2);
    expect(next[0].volume).toBeGreaterThan(list[0].volume);
    expect(rebuildList('concrete', list, planOf(two(house())))).toEqual([]);
  });

  it('isian yang diketik tetap seperti sebelumnya: antrede 30 cm dan bordes bawaan 1 m²', () => {
    const typed = concreteElement({ currentType: 'tangga', inTanggaTinggi: '3.6', inTanggaLebar: '1', inTanggaTebalPelat: '12', inTanggaBordesArea: '', inTanggaJumlah: '1' });
    expect(typed.volume).toBeCloseTo(Math.hypot(6, 3.6) * 0.12 + 20 * 0.5 * 0.18 * 0.3 + 0.12, 6);
    expect(typed.dimText).toContain('+ Bordes');
  });

  it('gambar 3D struktur memakai volume yang sama', () => {
    const [group] = F.stairsOf(two());
    const [element] = concreteFromPlan({ u: 'tangga', tebal: '12' }, planOf(two()), 5);
    expect(stairsModel({ height: group.height, width: group.width, thick: '12', landing: group.landing, run: group.run }).stats.volume).toBeCloseTo(element.volume, 3);
  });
});
