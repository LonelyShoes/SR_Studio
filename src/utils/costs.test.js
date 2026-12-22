import { describe, expect, it } from 'vitest';
import { DEFAULT_COSTS, computeCostTotals, costLines, encodeCosts, isDefaultCosts, normalizeCosts, ppnLabel } from './costs.js';
import { blankState, calcTotals, ensureOrder, normalizeState } from './normalize.js';
import * as actions from '../context/boqActions.js';
import { buildProjectSummary, docToState, stateToDoc } from '../services/cloud/codec.js';
import { describeRecords, revertPatch, summarizePatch } from '../services/cloud/changes.js';
import { applyPatch, diffTree, sanitizeTree } from '../services/cloud/tree.js';
import { pushCostRows } from './exportExcel.js';
import { fetchDeployedVersion, isUpdateAvailable } from '../services/appUpdate.js';

const tree = (state) => sanitizeTree(stateToDoc(state));
const withVolume = () => {
  const state = ensureOrder(blankState('2026-01-01'));
  return actions.setItemVolume(state, state.categories[0].id, state.categories[0].items[0].key, '10'); // 10 × 145.000
};

describe('perhitungan komponen biaya', () => {
  it('tanpa pengaturan sama persis dengan perhitungan lama (subtotal + PPN 11%)', () => {
    const totals = computeCostTotals(1450000, true);
    expect(totals).toMatchObject({ subtotal: 1450000, ppnRate: 11, ppnAmount: 159500, grandTotal: 1609500, hasAdjustments: false });
    expect(computeCostTotals(1450000, false).grandTotal).toBe(1450000);
    expect(isDefaultCosts(undefined)).toBe(true);
    expect(encodeCosts(DEFAULT_COSTS)).toBeUndefined();
  });

  it('urutan: biaya umum → kontingensi → diskon → DPP → PPN → pembulatan', () => {
    const costs = { overhead: 10, contingency: 5, discount: 2, ppnRate: 12, rounding: 1000 };
    const t = computeCostTotals(1000000, true, costs);
    expect(t.overheadAmount).toBe(100000);
    expect(t.contingencyAmount).toBe(55000); // 5% × 1.100.000
    expect(t.discountAmount).toBeCloseTo(23100, 6); // 2% × 1.155.000
    expect(t.taxBase).toBeCloseTo(1131900, 6);
    expect(t.ppnAmount).toBeCloseTo(135828, 6);
    expect(t.totalBeforeRounding).toBeCloseTo(1267728, 6);
    expect(t.grandTotal).toBe(1268000);
    expect(t.roundingAmount).toBeCloseTo(272, 6);
    expect(costLines(t).map((line) => line.key)).toEqual(['subtotal', 'overhead', 'contingency', 'discount', 'taxBase', 'ppn', 'rounding']);
    expect(ppnLabel(costs)).toBe('PPN 12%');
  });

  it('diskon nominal tidak melebihi jumlah; nilai tak valid dibersihkan', () => {
    expect(computeCostTotals(100000, false, { discount: 250000, discountType: 'amount' }).grandTotal).toBe(0);
    expect(normalizeCosts({ overhead: -5, contingency: '7,5', discount: 150, ppnRate: 'x', rounding: 333 })).toEqual({
      overhead: 0,
      contingency: 7,
      discount: 100,
      discountType: 'percent',
      ppnRate: 11,
      rounding: 0,
    });
    expect(encodeCosts({ overhead: 10, discountType: 'amount' })).toEqual({ overhead: 10 });
  });
});

describe('komponen biaya di dokumen & RAB', () => {
  it('tersimpan di dokumen hanya bila berbeda dari bawaan, dan bertahan dimuat ulang', () => {
    const state = actions.setCosts(withVolume(), { overhead: 10, ppnRate: 12 }, true);
    const doc = tree(state);
    expect(doc.costs).toEqual({ overhead: 10, ppnRate: 12 });
    expect(docToState(doc).costs).toEqual(normalizeCosts({ overhead: 10, ppnRate: 12 }));
    expect(normalizeState(JSON.parse(JSON.stringify(state))).costs.overhead).toBe(10);
    expect(tree(actions.setCosts(state, DEFAULT_COSTS)).costs).toBeUndefined();
  });

  it('total RAB & ringkasan Library ikut komponen biaya', () => {
    const state = actions.setCosts(withVolume(), { overhead: 10, discount: 50000, discountType: 'amount' }, true);
    const totals = calcTotals(state);
    // (1.450.000 + 145.000 − 50.000) × 1,11
    expect(totals.grandTotal).toBeCloseTo(1545000 * 1.11, 6);
    expect(buildProjectSummary(state)).toMatchObject({ subtotal: 1450000, grandTotal: Math.round(1545000 * 1.11 * 100) / 100, ppn: true });
  });

  it('riwayat: perubahan komponen biaya terbaca & bisa dikembalikan', () => {
    const before = withVolume();
    const after = actions.setCosts(before, { overhead: 10, contingency: 5 });
    const patch = diffTree(tree(before), tree(after));
    const [record] = summarizePatch(tree(before), patch);
    expect(record).toMatchObject({ kind: 'doc', changes: { 'costs.overhead': { from: 0, to: 10 }, 'costs.contingency': { from: 0, to: 5 } } });
    expect(describeRecords([record])).toBe('Komponen biaya');
    // Kembalikan → objek costs hilang lagi (kembali ke bawaan).
    expect(applyPatch(tree(after), revertPatch(record, tree(after)).patch)).toEqual(tree(before));

    const later = actions.setCosts(after, { overhead: 12, contingency: 5 });
    const [edit] = summarizePatch(tree(after), diffTree(tree(after), tree(later)));
    expect(edit.changes).toEqual({ 'costs.overhead': { from: 10, to: 12 } });
    expect(applyPatch(tree(later), revertPatch(edit, tree(later)).patch)).toEqual(tree(after));
  });
});

describe('rumus Excel komponen biaya', () => {
  it('baris komponen merujuk baris yang benar & nilainya sama dengan aplikasi', () => {
    const totals = computeCostTotals(1000000, true, { overhead: 10, contingency: 5, discount: 2, rounding: 1000 });
    const rows = [['', '', '', 'x'], ['', 'SUB TOTAL', '', { v: 1000000 }]];
    const totalRow = pushCostRows(rows, { width: 4, labelCol: 1, valueCol: 3, letter: 'D', subtotalRow: 2, totals, ppn: true, totalLabel: 'TOTAL' });
    const byLabel = (prefix) => rows.find((row) => String(row[1]).startsWith(prefix))[3];
    expect(byLabel('BIAYA UMUM').f).toBe('D2*0.1');
    expect(byLabel('KONTINGENSI').f).toBe('(D2+D3)*0.05');
    expect(byLabel('DISKON').f).toBe('-(D2+D3+D4)*0.02');
    expect(byLabel('DASAR PENGENAAN').f).toBe('D2+D3+D4+D5');
    expect(byLabel('PPN 11%').f).toBe('D6*0.11');
    expect(byLabel('PEMBULATAN').f).toBe('ROUND(D6+D7,-3)-(D6+D7)');
    expect(rows[totalRow - 1][3]).toMatchObject({ f: 'D6+D7+D8', v: totals.grandTotal });
  });

  it('tanpa komponen: hanya PPN & total seperti sebelumnya', () => {
    const totals = computeCostTotals(500000, true);
    const rows = [['', 'SUB TOTAL', '', { v: 500000 }]];
    const totalRow = pushCostRows(rows, { width: 4, labelCol: 1, valueCol: 3, letter: 'D', subtotalRow: 1, totals, ppn: true, totalLabel: 'TOTAL' });
    expect(rows.map((row) => row[1])).toEqual(['SUB TOTAL', 'PPN 11%', 'TOTAL']);
    expect(rows[totalRow - 1][3].f).toBe('D1+D2');
  });
});

describe('deteksi rilis baru', () => {
  it('membaca version.json & membandingkan versi', async () => {
    const fake = async () => ({ ok: true, json: async () => ({ version: '4.7.0' }) });
    expect(await fetchDeployedVersion(fake)).toBe('4.7.0');
    expect(await fetchDeployedVersion(async () => ({ ok: false }))).toBeNull();
    expect(isUpdateAvailable('4.7.1', '4.7.0')).toBe(true);
    expect(isUpdateAvailable('4.7.0', '4.7.0')).toBe(false);
    expect(isUpdateAvailable('4.7.0', 'dev')).toBe(false);
    expect(isUpdateAvailable(null, '4.7.0')).toBe(false);
  });
});

describe('impor Library memakai komponen biaya proyek', () => {
  it('grandTotal entri impor = total dengan biaya umum & tarif PPN proyek', async () => {
    const { normalizeLibraryProject, blankState } = await import('./normalize.js');
    const state = blankState('2026-01-01');
    state.categories[0].items[0].harga = 100000;
    state.categories[0].items[0].volume = 10;
    state.ppn = true;
    state.costs = { overhead: 10, ppnRate: 12 };
    const entry = normalizeLibraryProject({ name: 'Impor', stateSnapshot: state, grandTotal: 1 });
    expect(entry.subtotal).toBe(1000000);
    expect(entry.grandTotal).toBe(1232000);
    expect(entry.ppnAmount).toBe(132000);
  });
});
