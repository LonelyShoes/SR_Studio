import { describe, expect, it } from 'vitest';
import { parseDxf } from './dxf.js';
import { arcsOf } from './dxfWalls.js';
import { defaultMapping, findArchitecture, importPlan, inventory, mergeImport } from './dxfMep.js';
import { sampleWallDxf } from './dxfSample.js';
import { emptyLayout, movePoint, normalizeLayout, wallSegments } from './mepLayout.js';
import * as W from './planWalls.js';

const room = (i, x, y, w, d) => ({ i, n: i, x, y, w, d });
const make = (...rooms) => rooms.reduce((layout, r) => W.addRoom(layout, r), emptyLayout());
const wallAt = (layout, x, y) => W.hostOf(layout, { x, y }).wall;

describe('dinding denah: ruang', () => {
  it('ruang 4 × 3 m setinggi 3 m = 42 m²', () => {
    const result = W.wallResult(make(room('a', 0, 0, 4, 3)));
    expect(result.length).toBeCloseTo(14);
    expect(result.net).toBeCloseTo(42);
    expect(result.warnings).toEqual([]);
  });

  it('dinding antara dua ruang tidak dihitung dua kali; sekat dihitung sampai muka dinding', () => {
    const layout = make(room('a', 0, 0, 4, 3), room('b', 4, 0, 2, 3));
    expect(layout.wl).toHaveLength(7);
    // Luar 2×(6+3) = 18, sekat 3 − 2 × 7,5 cm. Potongan 4 + 2 m di sisi yang sama tetap satu garis.
    const result = W.wallResult(layout);
    expect(result.warnings).toEqual([]);
    expect(result.length).toBeGreaterThan(20.8);
    expect(result.length).toBeLessThanOrEqual(21);
  });

  it('data lama (ruang tanpa dinding) mendapat dinding sekali saja', () => {
    const once = normalizeLayout({ rooms: [room('a', 0, 0, 4, 3)] });
    expect(once.wl).toHaveLength(4);
    expect(normalizeLayout(JSON.parse(JSON.stringify(once)))).toEqual(once);
    expect(wallSegments(once)).toHaveLength(4);
    // Dinding yang dihapus tidak muncul lagi.
    expect(normalizeLayout(W.removeWall(once, once.wl[0].i)).wl).toHaveLength(3);
  });

  it('mengubah ukuran ruang menggeser dindingnya; menghapus ruang menyisakan dinding bersama', () => {
    const layout = make(room('a', 0, 0, 4, 3), room('b', 4, 0, 2, 3));
    const wide = W.updateRoom(make(room('a', 0, 0, 4, 3)), 'a', { w: 5 });
    expect(W.wallResult(wide).length).toBeCloseTo(16);
    const left = W.removeRoom(layout, 'b');
    expect(left.rooms).toHaveLength(1);
    expect(W.wallResult(left).length).toBeCloseTo(14);
  });
});

describe('dinding denah: bukaan', () => {
  const base = make(room('a', 0, 0, 4, 3));

  it('pintu menempel ke dinding, tidak melewati ujungnya, dan memotong luas', () => {
    const layout = W.addOpening(base, 'pintu', 0.2, 0.1, 'p');
    expect(layout.op[0]).toMatchObject({ x: 0.45, y: 0, l: 0.9, h: 2.1, z: 0 });
    const result = W.wallResult(layout);
    expect(result.opening).toBeCloseTo(0.9 * 2.1);
    expect(result.net).toBeCloseTo(42 - 1.89);
    expect(W.addOpening(base, 'pintu', 2, 1.5)).toBe(base); // jauh dari dinding
  });

  it('bukaan lebih tinggi dari dinding dipotong setinggi dinding dan diperingatkan', () => {
    const layout = W.updateOpening(W.addOpening(base, 'jendela', 2, 0, 'j'), 'j', { z: 2, h: 2 });
    const result = W.wallResult(layout);
    expect(result.opening).toBeCloseTo(1.2 * 1);
    expect(result.warnings).toHaveLength(1);
  });

  it('bukaan ikut saat dindingnya digeser dan hilang saat dindingnya dihapus', () => {
    const layout = W.addOpening(base, 'pintu', 2, 0, 'p');
    const wall = wallAt(layout, 2, 0);
    const moved = W.moveWall(layout, wall.i, 0.7, -1); // hanya komponen tegak lurus yang dipakai
    expect(moved.op[0]).toMatchObject({ x: 2, y: -1 });
    expect(moved.rooms[0]).toMatchObject({ y: -1, d: 4 });
    expect(W.wallResult(moved).length).toBeCloseTo(16);
    expect(W.removeWall(layout, wall.i).op).toEqual([]);
  });

  it('dinding yang tidak dihitung melewatkan bukaannya juga', () => {
    const layout = W.addOpening(base, 'pintu', 2, 0, 'p');
    const result = W.wallResult(W.updateWall(layout, wallAt(layout, 2, 0).i, { n: 1 }));
    expect(result).toMatchObject({ skipped: 1, opening: 0 });
    expect(result.net).toBeCloseTo(30);
  });

  it('panel 3D mengelilingi bukaan dan luasnya sama dengan luas bersih', () => {
    const layout = W.addOpening(W.addOpening(base, 'pintu', 1, 0, 'p'), 'jendela', 3, 0, 'j');
    const wall = wallAt(layout, 2, 0);
    const area = W.wallPanels(layout, wall).reduce((sum, [a, b, z0, z1]) => sum + (b - a) * (z1 - z0), 0);
    expect(area).toBeCloseTo(12 - 0.9 * 2.1 - 1.2 * 1.2);
  });
});

describe('dinding denah: garis bebas', () => {
  it('menggeser dinding membawa titik MEP yang menempel', () => {
    const layout = { ...make(room('a', 0, 0, 4, 3)), pts: [{ i: 's', t: 'sk', x: 2, y: 0 }, { i: 'l', t: 'lampu', x: 2, y: 1.5 }] };
    const moved = W.moveWall(layout, wallAt(layout, 2, 0).i, 0, -0.5, movePoint);
    expect(moved.pts.map((p) => p.y)).toEqual([-0.5, 1.5]);
  });

  it('persilangan dikurangi sekali; tumpukan diperingatkan', () => {
    const cross = W.addWallPath(W.addWallPath(emptyLayout(), [[0, 1], [4, 1]]), [[2, 0], [2, 2]]);
    expect(W.wallResult(cross).length).toBeCloseTo(6 - 0.15);
    const twice = W.addWallPath(W.addWallPath(emptyLayout(), [[0, 0], [4, 0]]), [[1, 0], [3, 0]]);
    expect(W.wallResult(twice).warnings[0].text).toMatch(/bertumpuk/);
  });

  it('ujung gambar menempel ke dinding dan tetap lurus', () => {
    const layout = make(room('a', 0, 0, 4, 3));
    expect(W.snapWallPoint(layout, 2.03, 2.9, [2, 0])).toEqual([2, 3]);
    expect(W.snapWallPoint(layout, 3.9, 2.95)).toEqual([4, 3]);
    expect(W.moveWallEnd(W.addWallPath(layout, [[2, 0], [2, 2]]), 'x', 1, 0, 0).wl).toHaveLength(5);
  });
});

describe('dxfWalls: gambar CAD', () => {
  const dxf = parseDxf(sampleWallDxf());
  const inv = inventory(dxf);
  const { plans, backdrop } = findArchitecture(dxf, defaultMapping(inv.layers), inv.scale);
  const { layout } = importPlan(plans[0], backdrop, inv, { scale: inv.scale });

  it('denah berpintu didahulukan dari potongan', () => {
    expect(plans.map((p) => p.doors)).toEqual([2, 0]);
  });

  it('garis ganda menjadi satu dinding melewati kolom, pintu, dan jendela', () => {
    expect(layout.wl).toHaveLength(5);
    expect(layout.wl.every((w) => w.t === 0.15)).toBe(true);
    const result = W.wallResult(layout);
    expect(result.length).toBeCloseTo(20 + 4 - 0.15, 1);
    expect(result.gross).toBeCloseTo(23.85 * 3, 1);
  });

  it('pintu dari busur, jendela dari kotak di badan dinding', () => {
    const openings = layout.op.map(({ k, x, y, l }) => [k, x, y, l]).sort((a, b) => a[1] - b[1]);
    expect(openings).toEqual([['pintu', 1.53, 0.08, 0.9], ['jendela', 1.68, 4.08, 1.2], ['pintu', 3.58, 2.48, 0.8]].sort((a, b) => a[1] - b[1]).map(([k, x, y, l]) => [k, expect.closeTo(x, 1), expect.closeTo(y, 1), l]));
    expect(W.wallResult(layout).opening).toBeCloseTo((0.9 + 0.8) * 2.1 + 1.2 * 1.2);
  });

  it('gambar yang diputar 30° memberi hasil yang sama', () => {
    const [cos, sin] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const turned = { ...dxf, entities: dxf.entities.map((e) => (e.p ? { ...e, p: e.p.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]) } : e)) };
    const plan = findArchitecture(turned, defaultMapping(inv.layers), inv.scale).plans[0];
    const result = W.wallResult(importPlan(plan, [], inv, { scale: inv.scale }).layout);
    expect(result.openings).toEqual({ pintu: 2, jendela: 1, lubang: 0 });
    expect(result.length).toBeCloseTo(23.85, 1);
  });

  it('impor dinding mempertahankan titik MEP; impor MEP tidak menimpa dinding yang sudah diolah', () => {
    const withPoint = { ...normalizeLayout(layout), pts: [{ i: 'x', t: 'lampu', x: 2, y: 2, c: 'c1' }] };
    const again = mergeImport(withPoint, layout, ['dinding']);
    expect(again.aligned).toBe(true);
    expect(again.layout.pts).toHaveLength(1);
    const taller = { ...withPoint, op: withPoint.op.map((o) => ({ ...o, h: 1.9 })) };
    const merged = mergeImport(taller, { ...layout, pts: [{ i: 'y', t: 'sk', x: 1, y: 0, c: 'c1' }] }, ['listrik']);
    expect(merged.layout.op.every((o) => o.h === 1.9)).toBe(true);
  });

  it('busur seperempat lingkaran dikenali, lingkaran penuh dan lengkung kecil tidak', () => {
    const arc = (r, from, to, n = 6) => Array.from({ length: n + 1 }, (_, i) => [r * Math.cos(from + ((to - from) * i) / n), r * Math.sin(from + ((to - from) * i) / n)]);
    expect(arcsOf(arc(0.9, 0, Math.PI / 2))[0]).toMatchObject({ r: expect.closeTo(0.9, 3) });
    expect(arcsOf(arc(0.1, 0, Math.PI / 2))).toEqual([]);
    expect(arcsOf(arc(0.9, 0, Math.PI * 2, 24))).toEqual([]);
  });
});
