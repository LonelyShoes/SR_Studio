import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TERMS,
  SCHEDULE_KEYS,
  cashFlow,
  categoryActualAt,
  categoryPlanPct,
  earnedValue,
  normalizeTerms,
  overallActualSeries,
  paymentSchedule,
  readCosts,
  readProgress,
  scheduleCategories,
  weekOfDate,
  weeklyActualFromReports,
} from './scheduleAnalytics.js';
import { fitSize } from './imageCompress.js';

// Dua pekerjaan: A (bobot 60%, minggu 1–2) dan B (bobot 40%, minggu 3–4).
const cats = [
  { id: 'a', weight: 60, startWeek: 1, endWeek: 2 },
  { id: 'b', weight: 40, startWeek: 3, endWeek: 4 },
];
const planWeekly = [30, 30, 20, 20];
const planCum = [30, 60, 80, 100];

describe('progres per pekerjaan', () => {
  it('rencana kumulatif kategori tersebar merata', () => {
    expect([0, 1, 2, 3].map((w) => categoryPlanPct(cats[0], w))).toEqual([0, 50, 100, 100]);
    expect(categoryPlanPct(cats[1], 3)).toBe(50);
  });

  it('membaca isian per minggu (abaikan yang rusak, batasi 0–100)', () => {
    const values = {
      [SCHEDULE_KEYS.progress(1)]: JSON.stringify({ a: 40 }),
      [SCHEDULE_KEYS.progress(2)]: 'bukan json',
      [SCHEDULE_KEYS.progress(3)]: JSON.stringify({ a: 120, b: -5, c: 'x' }),
      [SCHEDULE_KEYS.cost(2)]: '1500000',
      [SCHEDULE_KEYS.cost(3)]: '"abc"',
    };
    expect(readProgress(values, 4)).toEqual({ 1: { a: 40 }, 3: { a: 100, b: 0 } });
    expect(readCosts(values, 4)).toEqual({ 2: 1500000 });
  });

  it('laporan dibawa maju & progres total tertimbang', () => {
    const reports = { 1: { a: 40 }, 3: { a: 100, b: 25 } };
    expect(categoryActualAt(reports, ['a', 'b'], 2)).toEqual({ a: 40, b: null });
    const series = overallActualSeries(cats, reports, 4);
    expect(series).toEqual([24, 24, 70, null]); // 60%×40, dibawa maju, 60%×100 + 40%×25; minggu 4 belum dilaporkan
    expect(overallActualSeries(cats, {}, 4)).toBeNull();
    expect(weeklyActualFromReports(cats, reports, 4)).toEqual({ 1: 24, 2: 0, 3: 46 });
  });
});

describe('nilai hasil (earned value)', () => {
  it('PV, EV, AC, SPI, CPI', () => {
    const rows = earnedValue({ planCum, actualCum: [24, 24, 70, null], costByWeek: { 1: 300000, 3: 500000 }, budget: 1000000 });
    expect(rows[0]).toMatchObject({ pv: 300000, ev: 240000, ac: 300000 });
    expect(rows[0].spi).toBeCloseTo(0.8, 6);
    expect(rows[0].cpi).toBeCloseTo(0.8, 6);
    expect(rows[2]).toMatchObject({ ev: 700000, ac: 800000 });
    expect(rows[2].cpi).toBeCloseTo(0.875, 6);
    expect(rows[3]).toMatchObject({ ev: null, ac: null, spi: null });
  });
});

describe('termin & arus kas', () => {
  it('termin bawaan 4 × 25% dengan retensi 5%', () => {
    const terms = normalizeTerms(undefined);
    expect(terms).toEqual(normalizeTerms(DEFAULT_TERMS));
    expect(terms.terms.map((term) => term.progress)).toEqual([25, 50, 75, 100]);
  });

  it('nilai bersih, minggu rencana & tercapai, uang muka', () => {
    const terms = { advance: 10, retention: 5, terms: [{ id: 'x', label: 'T1', progress: 50, percent: 50 }, { id: 'y', label: 'T2', progress: 100, percent: 50 }] };
    const payments = paymentSchedule({ terms, contractValue: 2000000, planCum, actualCum: [24, 24, 70, null] });
    expect(payments.advanceAmount).toBe(200000);
    expect(payments.rows[0]).toMatchObject({ gross: 1000000, retention: 50000, advanceRecovery: 100000, net: 850000, plannedWeek: 2, actualWeek: 3 });
    expect(payments.rows[1]).toMatchObject({ plannedWeek: 4, actualWeek: null });
    expect(payments.retentionTotal).toBe(100000);
    expect(payments.totalPercent).toBe(100);

    const flow = cashFlow({ planWeekly, costBasis: 1000000, payments });
    expect(flow.rows.map((row) => row.in)).toEqual([200000, 850000, 0, 850000]);
    expect(flow.rows.map((row) => row.out)).toEqual([300000, 300000, 200000, 200000]);
    // Saldo: −100.000, 450.000, 250.000, 900.000 → kebutuhan modal puncak 100.000 di minggu 1.
    expect(flow.peakNeed).toBe(100000);
    expect(flow.peakWeek).toBe(1);
  });
});

describe('pekerjaan terjadwal & minggu pelaksanaan', () => {
  it('bobot dari kategori berbiaya, rentang dari jadwal', () => {
    const categories = [
      { id: 'a', name: 'A', items: [{ harga: 100, volume: 3 }] },
      { id: 'b', name: 'B', items: [] },
      { id: 'c', name: 'C', items: [{ harga: 700, volume: 1 }] },
    ];
    const rows = scheduleCategories(categories, { durationWeeks: 8, categorySchedules: { c: { startWeek: 3, endWeek: 20 } } });
    expect(rows.map((row) => [row.id, row.weight, row.startWeek, row.endWeek])).toEqual([
      ['a', 30, 1, 8],
      ['c', 70, 3, 8],
    ]);
    expect(scheduleCategories([{ id: 'x', items: [] }]).map((row) => row.weight)).toEqual([0]);
  });

  it('minggu ke- dari tanggal, dibatasi durasi', () => {
    expect(weekOfDate('2026-03-02', '2026-03-02', 12)).toBe(1);
    expect(weekOfDate('2026-03-02', '2026-03-08', 12)).toBe(1);
    expect(weekOfDate('2026-03-02', '2026-03-09', 12)).toBe(2);
    expect(weekOfDate('2026-03-02', '2026-02-20', 12)).toBe(1);
    expect(weekOfDate('2026-03-02', '2027-03-02', 12)).toBe(12);
    expect(weekOfDate('', '2026-03-02', 12)).toBe(1);
  });

  it('ukuran foto muat dalam sisi terpanjang tanpa memperbesar', () => {
    expect(fitSize(4000, 3000, 1280)).toEqual({ width: 1280, height: 960 });
    expect(fitSize(3000, 4000, 1280)).toEqual({ width: 960, height: 1280 });
    expect(fitSize(800, 600, 1280)).toEqual({ width: 800, height: 600 });
  });
});
