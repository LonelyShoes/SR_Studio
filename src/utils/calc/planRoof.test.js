import { describe, expect, it } from 'vitest';
import { normalizeLayout } from './mepLayout.js';
import { ridgeLines, roofFloor, roofPlan } from './planRoof.js';
import { findRooms } from './planRooms.js';
import { roofQuantities } from './roof.js';

const loop = (points, t = 0.15, prefix = 'w') => points.map((p, k) => ({ i: `${prefix}${k}`, p: [...p, ...points[(k + 1) % points.length]], t }));
const plan = (wl, more = {}) => normalizeLayout({ v: 1, wh: 3, wt: 0.15, op: [], rooms: [], pts: [], wl, ...more });
const RECT = [[0, 0], [10, 0], [10, 6], [0, 6]];
const quantities = (found, over = 0.8, type = 'pelana') => roofQuantities({ clusterApplyMode: 'single', roofType: type, coveringType: 'spandek', lisplangMode: 'auto', nokMode: 'auto', nokManualMeter: '', talangManualMeter: '', lVal: found.length, wVal: found.width, notch: found.notch, oVal: over, pVal: 0, clusterUnits: 1 });

describe('garis luar bangunan', () => {
  it('diukur di muka luar dinding, sekat dan ruang dalam tidak berpengaruh', () => {
    const plain = roofPlan(plan(loop(RECT)));
    expect(plain).toMatchObject({ length: 10.15, width: 6.15, notch: 0, others: 0 });
    expect(plain.area).toBeCloseTo(10.15 * 6.15, 4);
    expect(roofPlan(plan([...loop(RECT), { i: 's', p: [4, 0, 4, 6], t: 0.1 }]))).toMatchObject({ length: 10.15, width: 6.15, notch: 0 });
  });

  it('nok sejajar sisi pendek menukar panjang dan lebar', () => {
    expect(roofPlan(plan(loop(RECT)), true)).toMatchObject({ length: 6.15, width: 10.15 });
  });

  it('bangunan miring diukur searah dindingnya', () => {
    const turned = RECT.map(([x, y]) => [+(x * 0.8 - y * 0.6).toFixed(2), +(x * 0.6 + y * 0.8).toFixed(2)]);
    const found = roofPlan(plan(loop(turned)));
    expect(found.length).toBeCloseTo(10.15, 2);
    expect(found.width).toBeCloseTo(6.15, 2);
    expect(found.notch).toBeLessThan(0.05);
  });

  it('bentuk L: luas atap = garis luar yang digeser sejauh tritisan', () => {
    const found = roofPlan(plan(loop([[0, 0], [10, 0], [10, 3], [4, 3], [4, 6], [0, 6]])));
    expect(found).toMatchObject({ length: 10.15, width: 6.15 });
    expect(found.notch).toBeCloseTo(6 * 3, 4);
    const over = 0.8;
    const grown = (10.15 + 2 * over) * (6.15 + 2 * over) - (6 * 3);
    expect(quantities(found, over).flatArea).toBeCloseTo(grown, 1);
    expect(ridgeLines(found, 'pelana', over)).toEqual([]);
  });

  it('pagar berujung bebas dan bangunan terpisah tidak ikut; teras dengan garis batas ikut', () => {
    const fence = { i: 'p', p: [10, 0, 16, 0], t: 0.15 };
    const shed = loop([[20, 0], [22, 0], [22, 2], [20, 2]], 0.15, 'g');
    expect(roofPlan(plan([...loop(RECT), fence, ...shed]))).toMatchObject({ length: 10.15, width: 6.15, others: 1 });
    const porch = [[0, 0, 0, -2], [0, -2, 10, -2], [10, -2, 10, 0]].map((p, k) => ({ i: `b${k}`, p }));
    expect(roofPlan(plan(loop(RECT), { bl: porch })).width).toBeCloseTo(8.075, 2);
  });

  it('dinding yang belum menutup dan denah kosong → null', () => {
    expect(roofPlan(plan(loop(RECT).slice(0, 3)))).toBeNull();
    expect(roofPlan(plan([]))).toBeNull();
  });
});

describe('nok dan pilihan lantai', () => {
  it('ukuran kosong tetap menghasilkan semua kolom yang ditampilkan halaman', () => {
    const empty = quantities({ length: 0, width: 0, notch: 0 });
    expect(Object.keys(quantities({ length: 5, width: 4, notch: 0 })).filter((key) => !(key in empty))).toEqual([]);
  });

  it('panjang garis nok sama dengan hitungan kalkulator pada atap mendatar', () => {
    const found = roofPlan(plan(loop(RECT)));
    const total = (type) => ridgeLines(found, type, 0.8).reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
    for (const type of ['pelana', 'limasan', 'miring']) expect(total(type)).toBeCloseTo(quantities(found, 0.8, type).ridgeLength, 1);
    expect(ridgeLines(found, 'datar', 0.8)).toEqual([]);
  });

  it('bawaan lantai teratas; pilihan yang sudah dihapus kembali ke teratas', () => {
    const floors = [{ id: '1' }, { id: 'f2' }];
    expect([roofFloor(floors, '').id, roofFloor(floors, '1').id, roofFloor(floors, 'x').id]).toEqual(['f2', '1', 'f2']);
  });

  it('ruang yang dikecualikan dari dak tetap dihitung untuk pemakaian lain', () => {
    const [room] = findRooms(plan(loop(RECT), { rm: [{ i: 'm', x: 5, y: 3, nd: 1 }] }));
    expect([room.dak, room.slab, room.floor]).toEqual([false, true, true]);
  });
});
