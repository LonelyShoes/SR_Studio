import { describe, expect, it } from 'vitest';
import * as actions from '../context/boqActions.js';
import { docToState, stateToDoc } from '../services/cloud/codec.js';
import { auditBoq } from './audit.js';
import {
  captureInputs,
  createTrace,
  describeInputs,
  findTracedTarget,
  normalizeItemTrace,
  normalizeTraces,
  pruneTraces,
  restoredInputs,
  traceLabelKey,
  traceTotal,
} from './calcTrace.js';
import { blankState } from './normalize.js';

const snapshot = {
  sr_calc_cc_mutu: '"K250"',
  sr_calc_cc_elements: '[{"type":"Sloof","volume":0.24}]',
  sr_calc_fd_fp_p: '"1.2"',
  sr_calc_rts_view_tab: '"plan"',
  sr_calc_rf_length: '"12"',
};

describe('jejak kalkulator: util', () => {
  it('isian dicatat per kalkulator, tanpa kunci tampilan lokal', () => {
    expect(Object.keys(captureInputs(snapshot, 'concrete'))).toEqual(['sr_calc_cc_mutu', 'sr_calc_cc_elements']);
    const roof = captureInputs(snapshot, 'roof', (key) => key === 'sr_calc_rts_view_tab');
    expect(roof).toEqual({ sr_calc_rf_length: '"12"' });
    expect(captureInputs(snapshot, 'tidak-ada')).toEqual({});
  });

  it('dinding dari denah: hanya bagian dinding yang dicatat, pemulihan tidak menimpa instalasi MEP', () => {
    const plan = (extra) => JSON.stringify({ v: 1, wh: 3, wl: [{ i: 'a' }], op: [], rooms: [], pts: [], ...extra });
    const now = { sr_calc_wall_cara_luas: '"denah"', sr_calc_mep_layout: plan({ pts: [{ i: 'p1' }] }) };
    const inputs = captureInputs(now, 'wall');
    expect(JSON.parse(inputs.sr_calc_mep_layout)).toEqual({ v: 1, wh: 3, wl: [{ i: 'a' }], op: [], rooms: [] });
    const later = { sr_calc_mep_layout: plan({ wl: [], pts: [{ i: 'p1' }, { i: 'p2' }] }) };
    expect(JSON.parse(restoredInputs(createTrace({ calc: 'wall', inputs }), later).sr_calc_mep_layout)).toMatchObject({ wl: [{ i: 'a' }], pts: [{ i: 'p1' }, { i: 'p2' }] });
    // Cara mengisi belum dipilih: bawaan halaman (denah) yang dicatat, kecuali luas sudah diketik.
    expect(captureInputs({ sr_calc_mep_layout: now.sr_calc_mep_layout }, 'wall').sr_calc_wall_cara_luas).toBe('"denah"');
    expect(captureInputs({ sr_calc_mep_layout: now.sr_calc_mep_layout, sr_calc_wall_luas: '"45"' }, 'wall')).not.toHaveProperty('sr_calc_mep_layout');
    // Luas diketik: denah tidak ikut dicatat.
    expect(captureInputs({ ...now, sr_calc_wall_cara_luas: '"langsung"' }, 'wall')).not.toHaveProperty('sr_calc_mep_layout');
  });

  it('label dasar tanpa angka dinamis', () => {
    expect(traceLabelKey('Paving Block Bata Tebal 6 cm (K-250) (Luas 250.0 m²)')).toBe(traceLabelKey('Paving Block Bata Tebal 6 cm (K-250) (Luas 300.0 m²)'));
    expect(traceLabelKey('Semen Portland (K250) [x4 Unit Cluster]')).toBe('semen portland');
    expect(traceLabelKey('Pasir Beton')).not.toBe(traceLabelKey('Semen Portland'));
  });

  it('ringkasan isian mudah dibaca', () => {
    const rows = describeInputs(createTrace({ calc: 'concrete', inputs: captureInputs(snapshot, 'concrete') }));
    expect(rows).toEqual([
      { key: 'sr_calc_cc_elements', label: 'elements', value: '1 baris' },
      { key: 'sr_calc_cc_mutu', label: 'mutu', value: 'K250' },
    ]);
  });

  it('normalisasi membuang data rusak', () => {
    expect(normalizeItemTrace({ a: 2, b: -1, c: 'x', d: 0 })).toEqual({ a: 2 });
    expect(normalizeItemTrace({})).toBeUndefined();
    expect(normalizeTraces({ t1: { calc: 'concrete', inputs: { k: '"v"', bad: 3 } }, t2: { inputs: {} } })).toEqual({
      t1: { id: 't1', calc: 'concrete', name: 'Cor Beton', at: '', by: '', inputs: { k: '"v"' } },
    });
  });
});

describe('jejak kalkulator: alur antrean → RAB', () => {
  const send = (state, calc, items, inputs = {}) => {
    const trace = createTrace({ calc, by: 'Rafi', inputs, at: '2026-12-23T10:00:00.000Z' });
    const queued = actions.formatQueueItems(items, { trace });
    return { state: actions.enqueueItems(state, queued, trace), queued, trace };
  };
  const semen = (jumlah) => ({ category: 'struktur', label: 'Semen Portland (K250)', satuan: 'Sak', jumlah, harga: 70000, source: 'Kalkulator Cor Beton' });
  const items = (state) => state.categories.flatMap((cat) => cat.items.map((item) => ({ cat: cat.id, ...item })));

  it('kirim pertama → item baru dengan kontribusi; kiriman dicatat sekali', () => {
    const first = send(blankState('2026-12-01'), 'concrete', [semen(12), { ...semen(3), label: 'Pasir Beton', satuan: 'm3' }], { sr_calc_cc_mutu: '"K250"' });
    expect(first.queued.every((entry) => entry.trace === first.trace.id)).toBe(true);
    expect(Object.keys(first.state.traces)).toEqual([first.trace.id]);
    const applied = actions.applyAllPendingItems(first.state, {});
    const sent = items(applied).filter((item) => item.trace);
    expect(sent.map((item) => [item.uraian, item.volume, item.trace[first.trace.id]])).toEqual([
      ['Semen Portland (K250)', 12, 12],
      ['Pasir Beton', 3, 3],
    ]);
    expect(applied.traces[first.trace.id].inputs).toEqual({ sr_calc_cc_mutu: '"K250"' });
  });

  it('kirim ulang dari kalkulator yang sama → item lama DIPERBARUI (bukan digandakan), jejak lama dipangkas', () => {
    const first = send(blankState('2026-12-01'), 'concrete', [semen(12)]);
    let state = actions.applyAllPendingItems(first.state, {});
    const second = send(state, 'concrete', [{ ...semen(15), label: 'Semen Portland (K300)' }]);
    state = second.state;
    const target = findTracedTarget(state, second.queued[0]);
    expect(target).toMatch(/^replace::struktur::/);
    state = actions.applyPendingItem(state, second.queued[0].id, target);
    const traced = items(state).filter((item) => item.trace);
    expect(traced).toHaveLength(1);
    expect(traced[0]).toMatchObject({ uraian: 'Semen Portland (K300)', volume: 15, trace: { [second.trace.id]: 15 } });
    expect(Object.keys(state.traces)).toEqual([second.trace.id]);
    expect(auditBoq(state).findings.some((f) => f.rule === 'duplicate')).toBe(false);
  });

  it('kalkulator lain / satuan lain tidak dianggap item yang sama; mode tambah mengakumulasi', () => {
    const first = send(blankState('2026-12-01'), 'concrete', [semen(12)]);
    let state = actions.applyAllPendingItems(first.state, {});
    const other = send(state, 'foundation', [semen(5)]);
    expect(findTracedTarget(other.state, other.queued[0])).toBeNull();
    const existing = items(state).find((item) => item.trace);
    state = actions.applyPendingItem(other.state, other.queued[0].id, `${existing.cat}::${existing.key}`);
    const merged = items(state).find((item) => item.key === existing.key);
    expect(merged.volume).toBe(17);
    expect(traceTotal(merged)).toBe(17);
    expect(Object.keys(merged.trace)).toHaveLength(2);
  });

  it('antrean dibuang / item dihapus → kiriman tak terpakai ikut terhapus', () => {
    const first = send(blankState('2026-12-01'), 'concrete', [semen(12)]);
    expect(actions.dismissPendingItem(first.state, first.queued[0].id).traces).toEqual({});
    let state = actions.applyAllPendingItems(first.state, {});
    const item = items(state).find((it) => it.trace);
    state = actions.deleteOrResetItem(state, item.cat, item.key);
    expect(state.traces).toEqual({});
    expect(pruneTraces(state)).toBe(state);
  });

  it('round-trip codec cloud mempertahankan kiriman, kontribusi item & rujukan antrean', () => {
    const first = send(blankState('2026-12-01'), 'concrete', [semen(12), { ...semen(1), label: 'Masih di antrean' }], { sr_calc_cc_mutu: '"K250"' });
    const state = actions.applyPendingItem(first.state, first.queued[0].id, '__new__');
    const back = docToState(stateToDoc(state));
    expect(back.traces).toEqual(state.traces);
    expect(items(back).find((item) => item.trace).trace).toEqual({ [first.trace.id]: 12 });
    expect(back.pendingQueue[0].trace).toBe(first.trace.id);
  });
});
