import { describe, expect, it } from 'vitest';
import { captureInputs } from '../calcTrace.js';
import { emptyLayout, normalizeLayout } from './mepLayout.js';
import * as L from './planLines.js';
import { addRoom, addWallPath, updateWall, wallResult } from './planWalls.js';

const room = (i, x, y, w, d) => ({ i, n: i, x, y, w, d });
const make = (...rooms) => rooms.reduce((layout, r) => addRoom(layout, r), emptyLayout());

describe('jalur pondasi & sloof dari denah', () => {
  it('satu ruang: as ke as, sama dengan luas denah pondasinya', () => {
    const r = L.lineResult(make(room('a', 0, 0, 4, 3)), 'foundation', 0.45);
    expect(r).toMatchObject({ count: 4, length: 14, axis: 14, skipped: 0 });
    // luas cincin selebar 0,45 m = 4,45 × 3,45 − 3,55 × 2,55
    expect(r.length * 0.45).toBeCloseTo(4.45 * 3.45 - 3.55 * 2.55);
  });

  it('sekat dipotong setengah lebar pondasi di tiap ujungnya, persilangan sekali', () => {
    const T = addWallPath(make(room('a', 0, 0, 6, 4)), [[3, 0], [3, 4]]);
    expect(L.lineResult(T, 'foundation', 0.5).length).toBeCloseTo(24 - 0.5);
    expect(L.lineResult(T, 'sloof', 0.15).length).toBeCloseTo(24 - 0.15);
    expect(L.lineResult(T, 'sloof').length).toBeCloseTo(24);
    const X = addWallPath(addWallPath(emptyLayout(), [[0, 2], [4, 2]]), [[2, 0], [2, 4]]);
    expect(L.lineResult(X, 'foundation', 0.5).length).toBeCloseTo(8 - 0.5);
  });

  it('pilihan pondasi dan sloof terpisah, dan tidak mengubah luas dinding', () => {
    const base = make(room('a', 0, 0, 4, 3));
    const wall = { kind: 'wall', id: base.wl[0].i };
    let layout = L.setLine(base, 'foundation', wall, false);
    expect(L.lineResult(layout, 'foundation')).toMatchObject({ count: 3, length: 10, skipped: 1 });
    expect(L.lineResult(layout, 'sloof').length).toBe(14);
    expect(wallResult(layout).net).toBe(wallResult(base).net);
    layout = normalizeLayout(JSON.parse(JSON.stringify(layout)));
    expect(L.lineResult(layout, 'foundation').count).toBe(3);
    layout = L.setLines(layout, 'foundation', (l) => !l.counted);
    expect(L.lineResult(layout, 'foundation')).toMatchObject({ count: 1, length: 4 });
    expect(L.setLines(layout, 'foundation', () => true)).toEqual(normalizeLayout(base));
  });

  it('dinding yang dikecualikan dari luas dinding tetap dihitung, dan dilaporkan', () => {
    const base = make(room('a', 0, 0, 4, 3));
    expect(L.lineResult(updateWall(base, base.wl[0].i, { n: 1 }), 'sloof')).toMatchObject({ count: 4, bare: 1 });
  });

  it('jalur tanpa dinding dihitung setelah ditandai; garis batas biasa tidak', () => {
    const base = make(room('a', 0, 0, 4, 3));
    let layout = L.addLine(base, [[0, 0], [0, -2], [4, -2], [4, 0]]);
    expect(L.lineResult(layout, 'foundation')).toMatchObject({ count: 7, length: 22 });
    expect(L.lineResult(layout, 'sloof').count).toBe(7);
    layout = L.setLine(normalizeLayout(layout), 'sloof', { kind: 'bound', id: layout.bl[1].i }, false);
    expect(L.lineResult(layout, 'sloof').length).toBe(18);
    expect(L.lineResult(layout, 'foundation').length).toBe(22);
    expect(wallResult(layout).length).toBe(14);
  });

  it('jalur bertumpuk diperingatkan', () => {
    const layout = L.addLine(make(room('a', 0, 0, 4, 3)), [[1, 0], [3, 0]]);
    expect(L.lineResult(layout, 'sloof').stacked).toEqual([{ id: layout.bl[0].i, kind: 'bound' }]);
  });
});

it('jejak mencatat denah untuk batu kali dan sloof hanya bila dipakai', () => {
  const plan = JSON.stringify({ v: 1, wl: [], bl: [], pts: [{ i: 'p' }] });
  const has = (snapshot, calc) => 'sr_calc_mep_layout' in captureInputs({ sr_calc_mep_layout: plan, ...snapshot }, calc);
  expect(has({ sr_calc_fd_bk_cara: '"denah"' }, 'foundation')).toBe(true);
  expect(has({ sr_calc_fd_bk_cara: '"denah"', sr_calc_fd_active_sub: '"footplat"' }, 'foundation')).toBe(false);
  expect(has({ sr_calc_fd_bk_panjang: '"40"' }, 'foundation')).toBe(false);
  expect(has({ sr_calc_cc_cara: '"denah"', sr_calc_cc_elements: '[{"type":"Kolom"}]' }, 'concrete')).toBe(false);
  expect(has({ sr_calc_cc_elements: '[{"type":"Sloof","denah":1}]' }, 'concrete')).toBe(true);
});
