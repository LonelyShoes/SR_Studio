import { describe, expect, it } from 'vitest';
import {
  buildProcurementRows,
  fromBase,
  materialKey,
  normalizeRecord,
  priceFromBase,
  priceToBase,
  procurementSheetRows,
  procurementStatus,
  procurementSummary,
  suggestBuyUnit,
  supplierRecap,
  toBase,
} from './procurement.js';

const semen = { name: 'Semen Portland (PC)', unit: 'kg', quantity: 4000, estimatedCost: 4000 * 1750, group: 'semen_agregat', note: '≈ 100 sak' };
const pasir = { name: 'Pasir Pasang', unit: 'm³', quantity: 10, estimatedCost: 10 * 380000, group: 'semen_agregat' };

describe('kunci & satuan', () => {
  it('kunci stabil, aman untuk RTDB, peka satuan', () => {
    const key = materialKey('Semen Portland (PC)', 'kg');
    expect(key).toBe(materialKey('  semen   portland (pc) ', 'KG'));
    expect(key).toMatch(/^[a-z0-9-]+$/);
    expect(key).not.toBe(materialKey('Semen Portland (PC)', 'sak'));
    expect(materialKey('Pasir', 'm³')).toMatch(/^pasir-m3-/);
  });

  it('satuan beli semen & konversi', () => {
    const buy = suggestBuyUnit('Semen Portland (PC)', 'kg');
    expect(buy).toEqual({ unit: 'sak', factor: 40 });
    expect(suggestBuyUnit('Pasir', 'm³')).toBeNull();
    expect(toBase(50, buy)).toBe(2000);
    expect(fromBase(2000, buy)).toBe(50);
    expect(priceToBase(70000, buy)).toBe(1750);
    expect(priceFromBase(1750, buy)).toBe(70000);
    expect(toBase(3, null)).toBe(3);
  });
});

describe('catatan & status', () => {
  it('menormalkan & membuang entri rusak', () => {
    const record = normalizeRecord({
      info: { name: 'Semen', unit: 'kg', buy: { unit: 'sak', factor: '40' } },
      quotes: { q1: { supplier: 'TB Maju', price: 1800 }, q2: { supplier: 'TB Jaya', price: '1700', date: '2026-12-01' }, q3: { price: 1 } },
      chosen: 'q9',
      orders: { o1: { supplier: 'TB Jaya', qty: 2000, price: 1700, date: '2026-12-02' }, o2: { qty: 0 } },
      receipts: { r1: { qty: 800, date: '2026-12-05', by: { uid: 'u1', name: 'Mandor' } } },
    });
    expect(record.info.buy).toEqual({ unit: 'sak', factor: 40 });
    expect(record.quotes.map((q) => q.supplier)).toEqual(['TB Jaya', 'TB Maju']);
    expect(record.chosen).toBeNull();
    expect(record.orders).toHaveLength(1);
    expect(record.receipts[0]).toMatchObject({ qty: 800, by: { name: 'Mandor' } });
  });

  it('status dari kebutuhan, pesanan & penerimaan', () => {
    expect(procurementStatus(100, 0, 0)).toBe('belum');
    expect(procurementStatus(100, 60, 0)).toBe('dipesan');
    expect(procurementStatus(100, 100, 40)).toBe('sebagian');
    expect(procurementStatus(100, 100, 100)).toBe('lengkap');
    expect(procurementStatus(0, 5, 5)).toBe('lengkap');
  });
});

describe('baris, ringkasan & rekap pemasok', () => {
  const records = {
    [materialKey(semen.name, semen.unit)]: {
      quotes: { a: { supplier: 'TB Maju', price: 1800 }, b: { supplier: 'TB Jaya', price: 1700 } },
      chosen: 'a',
      orders: { o1: { supplier: 'TB Maju', qty: 2000, price: 1800, date: '2026-12-02' } },
      receipts: { r1: { qty: 1000, date: '2026-12-04' } },
    },
    [materialKey(pasir.name, pasir.unit)]: {
      quotes: { c: { supplier: 'TB Jaya', price: 350000 } },
    },
    [materialKey('Cat Lama', 'kg')]: {
      info: { name: 'Cat Lama', unit: 'kg' },
      orders: { o: { supplier: 'TB Warna', qty: 5, price: 30000, date: '2026-12-01' } },
    },
  };
  const rows = buildProcurementRows([semen, pasir], records);

  it('baris BOM + material yang tidak lagi di BOM', () => {
    expect(rows.map((row) => [row.name, row.orphan, row.status])).toEqual([
      ['Semen Portland (PC)', false, 'sebagian'],
      ['Pasir Pasang', false, 'belum'],
      ['Cat Lama', true, 'dipesan'],
    ]);
    const [s, p] = rows;
    expect(s.budgetPrice).toBe(1750);
    expect(s.best.supplier).toBe('TB Jaya');
    expect(s.chosen.supplier).toBe('TB Maju');
    expect(s.priceDelta).toBeCloseTo(50 / 1750, 6);
    expect(s.ordered).toBe(2000);
    expect(s.remaining).toBe(2000);
    expect(s.receivedValue).toBe(1800000);
    expect(s.buy).toEqual({ unit: 'sak', factor: 40 });
    expect(p.priceDelta).toBeCloseTo(-30000 / 380000, 6);
  });

  it('ringkasan: anggaran, nilai pesanan, selisih & status', () => {
    const summary = procurementSummary(rows);
    expect(summary.count).toBe(2);
    expect(summary.budget).toBe(7000000 + 3800000);
    expect(summary.orderedValue).toBe(3600000 + 150000);
    expect(summary.orderedBudget).toBe(3500000);
    expect(summary.savings).toBe(3500000 - 3750000);
    expect(summary.status).toEqual({ belum: 1, dipesan: 1, sebagian: 1, lengkap: 0 });
  });

  it('rekap pemasok & lembar Excel', () => {
    const recap = supplierRecap(rows);
    expect(recap[0]).toMatchObject({ supplier: 'TB Jaya', quoted: 2, cheapest: 2 });
    expect(recap.find((entry) => entry.supplier === 'TB Maju')).toMatchObject({ quoted: 1, cheapest: 0, orders: 1, orderedValue: 3600000 });
    const sheet = procurementSheetRows(rows);
    expect(sheet[0][0]).toBe('Material');
    expect(sheet[1]).toEqual(['Semen Portland (PC)', 'kg', 4000, 1750, 7000000, 'TB Maju', 1800, 2.9, 2000, 3600000, 1000, 2000, 'Diterima sebagian']);
    expect(sheet[3][0]).toBe('Cat Lama (tidak lagi di BOM)');
  });
});
