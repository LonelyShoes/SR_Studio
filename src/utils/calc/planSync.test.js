import { describe, expect, it } from 'vitest';
import * as actions from '../../context/boqActions.js';
import { captureInputs, createTrace } from '../calcTrace.js';
import { blankState } from '../normalize.js';
import { openingSchedule } from './doorWindow.js';
import { concreteFromPlan, footplatFromPlan, rebarFromPlan, rebuildList } from './planElements.js';
import { buildFloors } from './planFloors.js';
import { IGNORE_KEY, matchReplay, newKinds, nextInputs, staleTraces } from './planSync.js';

const wall = (i, ...p) => ({ i, p, t: 0.15 });
/** Kotak w × 3 m dengan kolom di keempat sudutnya. */
const box = (w = 4, extra = {}) => ({
  v: 1, wh: 3, wt: 0.15, op: [], rooms: [], pts: [],
  wl: [wall('a', 0, 0, w, 0), wall('b', w, 0, w, 3), wall('c', w, 3, 0, 3), wall('d', 0, 3, 0, 0)],
  co: [[0, 0], [w, 0], [w, 3], [0, 3]].map(([x, y], k) => ({ i: `k${k}`, x, y, w: 0.15, d: 0.15 })),
  ...extra,
});
const upper = (...list) => ({ v: 1, f: list.map(([i, l]) => ({ i, l })) });
const planOf = (ground, top = null, skipped = {}) => {
  const floors = buildFloors(ground, top);
  return { floors, ground: floors[0], counted: (use, from = 1) => floors.filter((f) => f.no >= from && !skipped[use]?.includes(f.id)) };
};
const values = (ground, top, more = {}) => ({ sr_calc_mep_layout: JSON.stringify(ground), ...(top ? { sr_calc_mep_floors: JSON.stringify(top) } : {}), ...more });
const stateWith = (...traces) => ({ categories: [{ id: 'x', items: traces.map((trace) => ({ key: trace.id, uraian: 'A', satuan: 'm²', volume: 1, trace: { [trace.id]: 1 } })) }], traces: Object.fromEntries(traces.map((t) => [t.id, t])) });
const wallTrace = (id, ground, top, more = {}) => createTrace({ id, calc: 'wall', inputs: captureInputs(values(ground, top, { sr_calc_wall_cara_luas: '"denah"', ...more }), 'wall') });

describe('kiriman yang tertinggal dari denah', () => {
  it('denah sama → cocok; dinding bertambah panjang → tertinggal', () => {
    const state = stateWith(wallTrace('t1', box()));
    expect(staleTraces(state, values(box()))).toEqual([]);
    expect(staleTraces(state, values(box(6))).map((s) => s.id)).toEqual(['t1']);
  });

  it('perubahan yang tidak mengubah jumlahnya diabaikan', () => {
    const state = stateWith(wallTrace('t1', box()));
    expect(staleTraces(state, values(box(4, { pts: [{ i: 'p', t: 'lampu', x: 1, y: 1 }], co: [] })))).toEqual([]);
  });

  it('luas yang diketik dan denah yang dikosongkan tidak ditandai', () => {
    const typed = createTrace({ id: 't1', calc: 'wall', inputs: captureInputs(values(box(), null, { sr_calc_wall_cara_luas: '"langsung"', sr_calc_wall_luas: '"45"' }), 'wall') });
    expect(staleTraces(stateWith(typed), values(box(6)))).toEqual([]);
    expect(staleTraces(stateWith(wallTrace('t1', box())), values(box(4, { wl: [], co: [] })))).toEqual([]);
  });

  it('diabaikan sampai denah berubah lagi', () => {
    const state = stateWith(wallTrace('t1', box()));
    const [{ mark }] = staleTraces(state, values(box(6)));
    const ignored = { [IGNORE_KEY]: JSON.stringify({ t1: mark }) };
    expect(staleTraces(state, values(box(6), null, ignored))).toEqual([]);
    expect(staleTraces(state, values(box(7), null, ignored))).toHaveLength(1);
  });

  it('lantai baru ikut dihitung, kecuali kiriman itu hanya untuk sebagian lantai', () => {
    const two = upper(['f2', box()]);
    const three = upper(['f2', box()], ['f3', box()]);
    expect(staleTraces(stateWith(wallTrace('t1', box())), values(box(), two))).toHaveLength(1);
    const partial = wallTrace('t1', box(), two, { sr_calc_wall_lantai: '{"wall":["f2"]}' });
    expect(staleTraces(stateWith(partial), values(box(), three))).toEqual([]);
    // Lantai 1 dikirim lebih dulu, Lantai 2 dikirim terpisah: tidak dijumlah dua kali.
    const first = wallTrace('t1', box());
    const second = wallTrace('t2', box(), two, { sr_calc_wall_lantai: '{"wall":["1"]}' });
    expect(staleTraces(stateWith(first, second), values(box(), two))).toEqual([]);
  });

  it('jadwal kusen: jumlah bukaan berubah', () => {
    const door = (i, x) => ({ i, k: 'pintu', x, y: 0, l: 0.9, h: 2.1, z: 0 });
    const inputs = captureInputs(values(box(4, { op: [door('o1', 1)] })), 'doors');
    expect(inputs.sr_calc_dw_cara).toBe('"denah"');
    const state = stateWith(createTrace({ id: 't1', calc: 'doors', inputs }));
    expect(staleTraces(state, values(box(4, { op: [door('o1', 1.5)] })))).toEqual([]);
    expect(staleTraces(state, values(box(4, { op: [door('o1', 1), door('o2', 3)] })))).toHaveLength(1);
    // Jadwal yang diketik tetap ketikan.
    expect(captureInputs(values(box(4, { op: [door('o1', 1)] }), null, { sr_calc_dw_openings: '[{"id":"P1"}]' }), 'doors')).not.toHaveProperty('sr_calc_mep_layout');
  });
});

describe('atap', () => {
  it('lantai baru yang kembar tidak mengubah atap; bangunan yang lebih panjang mengubahnya', () => {
    const inputs = captureInputs(values(box()), 'roof');
    expect(inputs.sr_calc_rf_cara).toBe('"denah"');
    const state = stateWith(createTrace({ id: 't1', calc: 'roof', inputs }));
    expect(staleTraces(state, values(box(), upper(['f2', box()])))).toEqual([]);
    expect(staleTraces(state, values(box(), upper(['f2', box(5)])))).toHaveLength(1);
  });

  it('ukuran yang diketik dan studio kuda-kuda tidak memakai denah', () => {
    expect(captureInputs(values(box(), null, { sr_calc_rf_width: '"9"' }), 'roof')).not.toHaveProperty('sr_calc_mep_layout');
    expect(captureInputs(values(box(), null, { sr_calc_rf_active_mode: '"studio"' }), 'roof')).not.toHaveProperty('sr_calc_mep_layout');
  });
});

describe('elemen daftar dari denah', () => {
  it('dak atap diukur dari lantai teratas dan disusun ulang', () => {
    const dak = (plan) => concreteFromPlan({ u: 'dak', tebal: '12', metode: 'bondek' }, plan, 40);
    const list = dak(planOf(box(), upper(['f2', box(6)])));
    expect(list).toHaveLength(1);
    expect(list[0].dimText).toMatch(/^Dak atap/);
    expect(list[0].volume).toBeCloseTo(dak(planOf(box(6)))[0].volume, 6);
    expect(rebuildList('concrete', list, planOf(box()))[0].volume).toBeLessThan(list[0].volume);
    const state = stateWith(createTrace({ id: 't1', calc: 'concrete', inputs: captureInputs(values(box(), null, { sr_calc_cc_elements: JSON.stringify(dak(planOf(box()))) }), 'concrete') }));
    expect(staleTraces(state, values(box()))).toEqual([]);
    expect(staleTraces(state, values(box(6)))).toHaveLength(1);
  });

  it('sloof, kolom, dan pelat disusun ulang dari resep yang sama', () => {
    const plan = planOf(box(), upper(['f2', box()]));
    const list = [
      ...concreteFromPlan({ u: 'sloof', lebar: '15', tinggi: '20' }, plan, 10),
      { id: 5, type: 'Balok', jumlah: 1, volume: 1, dimText: 'ketik' },
      ...concreteFromPlan({ u: 'kolom', tinggi: '' }, plan, 20),
      ...concreteFromPlan({ u: 'pelat', tebal: '12', metode: 'bondek' }, plan, 30),
    ];
    expect(list.map((el) => [el.type, el.jumlah])).toEqual([['Sloof', 1], ['Balok', 1], ['Kolom', 8], ['Pelat Lantai Bertingkat', 1]]);
    expect(list[0].volume).toBeCloseTo(14 * 0.15 * 0.2, 6);
    expect(rebuildList('concrete', list, plan)).toEqual(list);
    const next = rebuildList('concrete', list, planOf(box(6), upper(['f2', box(6)])));
    expect(next[0].volume).toBeCloseTo(18 * 0.15 * 0.2, 6);
    expect(next[1]).toBe(list[1]);
    expect(next[3].bondek).toBeGreaterThan(list[3].bondek);
  });

  it('kolom berukuran baru menambah barisnya; daftar yang sebagian dihapus tidak ditebak', () => {
    const list = concreteFromPlan({ u: 'kolom', tinggi: '' }, planOf(box()), 20);
    const mixed = box(4, { co: [...box().co, { i: 'k9', x: 2, y: 0, w: 0.3, d: 0.3 }] });
    const next = rebuildList('concrete', list, planOf(mixed));
    expect(next.map((el) => el.jumlah).sort()).toEqual([1, 4]);
    expect(rebuildList('concrete', next.slice(0, 1), planOf(mixed))).toBeNull();
    expect(rebuildList('concrete', [{ id: 1, type: 'Kolom', denah: 1 }], planOf(mixed))).toBeNull();
    expect(rebuildList('concrete', list, planOf(box(4, { co: [] })))).toEqual([]);
  });

  it('tulangan dan footplat mengikuti jumlah kolom', () => {
    const more = box(4, { co: [...box().co, { i: 'k9', x: 2, y: 0, w: 0.15, d: 0.15 }] });
    const bar = rebarFromPlan({ kode: 'K1', tipeStruktur: 'kolom', panjangElemen: '', pokokQty: '4', pokokDia: '13', pokokTipe: 'ulir', pokokKait: '0.4', hasSengkang: false }, planOf(box()));
    expect(bar).toMatchObject({ jmlElemen: 4, panjangElemen: 3, denah: 1 });
    expect(rebuildList('rebar', [bar], planOf(more))[0]).toMatchObject({ id: bar.id, kode: 'K1', jmlElemen: 5 });
    const pad = footplatFromPlan({ fpNama: 'F1', fpP: '1', fpL: '1', fpT: '0.25', fpMutu: 'K250', fpDiaX: '12', fpJarakX: '150', fpDiaY: '12', fpJarakY: '150' }, planOf(box()));
    expect(pad).toMatchObject({ jumlah: 4, volTotal: 1, denah: 1 });
    expect(rebuildList('foundation', [pad], planOf(more))[0]).toMatchObject({ nama: 'F1', jumlah: 5, volTotal: 1.25 });
  });

  it('isian berikutnya: daftar diganti, elemen lama tanpa resep ditandai', () => {
    const make = (list) => createTrace({ id: 't1', calc: 'concrete', inputs: captureInputs(values(box(), null, { sr_calc_cc_elements: JSON.stringify(list) }), 'concrete') });
    const trace = make(concreteFromPlan({ u: 'sloof', lebar: '15', tinggi: '20' }, planOf(box()), 10));
    expect(staleTraces(stateWith(trace), values(box(4, { co: [] })))).toEqual([]);
    expect(staleTraces(stateWith(trace), values(box(6)))).toHaveLength(1);
    const { inputs, blocked } = nextInputs(trace, values(box(6)));
    expect(blocked).toBe(false);
    expect(JSON.parse(inputs.sr_calc_cc_elements)[0].dimText).toContain('18');
    expect(nextInputs(make([{ id: 1, type: 'Sloof', volume: 1, denah: 1 }]), values(box(6))).blocked).toBe(true);
  });
});

describe('mencocokkan hasil hitung ulang', () => {
  const entry = (label, jumlah, satuan = 'm²', ahsp) => ({ label, jumlah, satuan, ahsp });
  const item = { uraian: 'Pasangan Bata', satuan: 'm2' };

  it('angka baru hanya diambil bila hitungan lama menghasilkan angka yang dikirim', () => {
    expect(matchReplay(item, 40, [entry('Pasangan Bata', 40)], [entry('Pasangan Bata', 52)])).toMatchObject({ amount: 52 });
    expect(matchReplay(item, 40, [entry('Pasangan Bata', 80)], [entry('Pasangan Bata', 104)])).toBeNull();
    expect(matchReplay(item, 40, [entry('Pasangan Bata', 40)], [])).toMatchObject({ amount: 0 });
  });

  it('uraian yang diganti pengguna dikenali dari jumlahnya; yang rancu tidak ditebak', () => {
    const renamed = { uraian: 'Dinding depan', satuan: 'm²' };
    expect(matchReplay(renamed, 40, [entry('Pasangan Bata', 40), entry('Plester', 80)], [entry('Pasangan Bata', 52), entry('Plester', 104)]).amount).toBe(52);
    expect(matchReplay(renamed, 40, [entry('Pasangan Bata', 40), entry('Lantai', 40)], [entry('Pasangan Bata', 52), entry('Lantai', 60)])).toBeNull();
  });

  it('koefisien terukur diperbarui, harga dan koefisien lain di analisa tetap', () => {
    const comp = (id, koef, harga, note) => ({ id, kind: 'bahan', code: id, uraian: id, satuan: 'm', koef, harga, ...(note ? { note } : {}) });
    const note = 'Terukur dari denah (tabel: 10)';
    const mine = { v: 1, tpl: 't', src: 'sni', overhead: 0, comps: [comp('kabel', 5, 2000, note), comp('dus', 3, 700)] };
    const fresh = { v: 1, tpl: 't', src: 'sni', overhead: 0, comps: [comp('kabel', 8, 9999, note), comp('dus', 1, 500)] };
    const { measured, amount } = matchReplay({ uraian: 'Titik Lampu', satuan: 'titik', ahsp: mine }, 4, [entry('Titik Lampu', 4, 'titik')], [entry('Titik Lampu', 4, 'titik', fresh)]);
    expect(amount).toBe(4);
    expect(measured.ahsp.comps.map((c) => [c.koef, c.harga])).toEqual([[8, 2000], [3, 700]]);
    expect(measured.harga).toBe(8 * 2000 + 3 * 700);
  });

  it('jenis item baru dilaporkan, tidak ditambahkan', () => {
    expect(newKinds([entry('Besi D10', 4, 'kg')], [entry('Besi D10', 6, 'kg'), entry('Besi D13', 2, 'kg')]).map((e) => e.label)).toEqual(['Besi D13']);
  });
});

describe('menerapkan ke RAB', () => {
  it('volume dan jejak diganti, harga tetap, kiriman lama dipangkas', () => {
    const old = createTrace({ id: 't1', calc: 'wall', inputs: {} });
    const queued = actions.formatQueueItems([{ category: 'dinding', label: 'Bata', satuan: 'm²', jumlah: 40, harga: 1000 }, { category: 'dinding', label: 'Cat', satuan: 'm²', jumlah: 80, harga: 500 }], { trace: old });
    const state = actions.applyAllPendingItems(actions.enqueueItems(blankState('2026-12-01'), queued, old), {});
    const cat = state.categories.find((c) => c.items.some((i) => i.trace));
    const [bata, cat2] = cat.items.filter((i) => i.trace);
    const fresh = createTrace({ id: 't2', calc: 'wall', inputs: {} });
    const one = actions.applyPlanSync(state, { traces: [fresh], items: [{ catId: cat.id, itemKey: bata.key, trace: { t2: 52 }, patch: { volume: 52 } }] });
    expect(Object.keys(one.traces).sort()).toEqual(['t1', 't2']);
    const both = actions.applyPlanSync(one, { traces: [], items: [{ catId: cat.id, itemKey: cat2.key, trace: {}, patch: { volume: 0 } }] });
    expect(Object.keys(both.traces)).toEqual(['t2']);
    const items = both.categories.find((c) => c.id === cat.id).items;
    expect(items.find((i) => i.key === bata.key)).toMatchObject({ volume: 52, harga: 1000, trace: { t2: 52 } });
    expect(items.find((i) => i.key === cat2.key)).not.toHaveProperty('trace');
  });
});

describe('jadwal kusen dari denah', () => {
  it('dikelompokkan per jenis dan ukuran di semua lantai, tanpa bukaan tanpa daun', () => {
    const op = [
      { i: '1', k: 'pintu', x: 1, y: 0, l: 0.9, h: 2.1, z: 0 },
      { i: '2', k: 'pintu', x: 3, y: 0, l: 1.6, h: 2.1, z: 0 },
      { i: '3', k: 'jendela', x: 1, y: 3, l: 1.2, h: 1.2, z: 0.9 },
      { i: '4', k: 'lubang', x: 3, y: 3, l: 0.9, h: 2.1, z: 0 },
    ];
    const { floors } = planOf(box(4, { op }), upper(['f2', box(4, { op: op.slice(0, 1) })]));
    const rows = openingSchedule(floors, { 'jendela|1.2|1.2': { leaves: 1, glassArea: '1.1' } });
    expect(rows.map((r) => [r.id, r.name, r.qty, r.leaves, r.hinges])).toEqual([
      ['P1', 'Pintu 1,60 × 2,10 m', 1, 2, 6],
      ['P2', 'Pintu 0,90 × 2,10 m', 2, 1, 3],
      ['J1', 'Jendela 1,20 × 1,20 m', 1, 1, 2],
    ]);
    expect(rows[2].glassArea).toBe('1.1');
  });
});
