import { describe, expect, it } from 'vitest';
import { detectRabColumns, mergeRabImport, parseRabRows, tidyName } from './importRab.js';
import * as actions from '../context/boqActions.js';
import { blankState, calcTotals, ensureOrder } from './normalize.js';

const fresh = () => ensureOrder(blankState('2026-01-01'));

/** Tata letak lembar "RAB Detail" hasil ekspor aplikasi (lihat exportExcel.js). */
function exportedRows(state) {
  const rows = [
    ['RENCANA ANGGARAN BIAYA (RAB) — RINCIAN PEKERJAAN LENGKAP'],
    ['Nama Proyek', state.project.name],
    ['Lokasi', state.project.location || '-'],
    ['Pemilik / Klien', state.project.client || '-'],
    ['Tanggal', state.project.date],
    [],
    ['No', 'Uraian Pekerjaan', 'Satuan', 'Volume', 'Harga Satuan (Rp)', 'Jumlah Harga (Rp)'],
  ];
  const cats = state.categories.filter((cat) => cat.items.some((item) => item.volume > 0));
  cats.forEach((cat, ci) => {
    rows.push([['I', 'II', 'III', 'IV', 'V'][ci], cat.name.toUpperCase(), '', '', '', '']);
    const items = cat.items.filter((item) => item.volume > 0);
    items.forEach((item, ii) => rows.push([ii + 1, item.uraian, item.satuan, item.volume, item.harga, item.volume * item.harga]));
    rows.push(['', `Sub Total ${cat.name}`, '', '', '', items.reduce((sum, item) => sum + item.volume * item.harga, 0)]);
  });
  rows.push([], ['', '', '', '', 'SUB TOTAL', 1], ['', '', '', '', 'TOTAL BIAYA KONSTRUKSI', 1]);
  return rows;
}

describe('parseRabRows', () => {
  it('membaca lembar RAB Detail hasil ekspor aplikasi (kop, kategori, item, subtotal dilewati)', () => {
    let state = fresh();
    state = { ...state, project: { ...state.project, name: 'Rumah Pak Hadi', location: 'Semarang', client: 'Pak Hadi' } };
    state = actions.setItemVolume(state, 'persiapan', state.categories[0].items[0].key, '12,5');
    state = actions.setItemVolume(state, 'tanah_pondasi', state.categories[1].items[2].key, '4');
    const parsed = parseRabRows(exportedRows(state));
    expect(parsed.project).toEqual({ name: 'Rumah Pak Hadi', location: 'Semarang', client: 'Pak Hadi', date: '2026-01-01' });
    expect(parsed.categories.map((cat) => cat.name)).toEqual(['Pekerjaan Persiapan', 'Pekerjaan Tanah & Pondasi']);
    expect(parsed.categories[0].items).toEqual([{ code: '', uraian: 'Pekerja', satuan: 'OH', volume: 12.5, harga: 145000 }]);
    expect(parsed.itemCount).toBe(2);
    expect(parsed.total).toBe(12.5 * 145000 + 4 * state.categories[1].items[2].harga);
    expect(parsed.warnings).toEqual([]);
  });

  it('format RAB lain: kode, sub-judul huruf, angka gaya Indonesia, harga dari jumlah ÷ volume', () => {
    const rows = [
      ['RENCANA ANGGARAN BIAYA'],
      ['Kegiatan', ':', 'Pembangunan Pos Jaga'],
      [],
      ['No.', 'Kode', 'Jenis Pekerjaan', 'Sat.', 'Vol.', 'Harga Satuan (Rp)', 'Jumlah Harga (Rp)'],
      ['A.', '', 'PEKERJAAN TANAH', '', '', '', ''],
      ['1', 'T.01', 'Galian tanah pondasi', 'm³', '12,5', 'Rp 124.300', ''],
      ['2', '', 'Urugan pasir', 'm3', '2', '', '700.000'],
      ['', '', 'Jumlah A', '', '', '', '2.253.750'],
      ['B.', '', 'Pekerjaan Beton', '', '', '', ''],
      ['1', '', 'Beton K-250', 'm3', 'dua', '1.300.000', ''],
      ['', '', 'PPN 11%', '', '', '', '1'],
    ];
    expect(detectRabColumns(rows).columns).toEqual({ no: 0, code: 1, uraian: 2, satuan: 3, volume: 4, harga: 5, jumlah: 6 });
    const parsed = parseRabRows(rows);
    expect(parsed.project.name).toBe('Pembangunan Pos Jaga');
    expect(parsed.categories.map((cat) => cat.name)).toEqual(['Pekerjaan Tanah', 'Pekerjaan Beton']);
    expect(parsed.categories[0].items).toEqual([
      { code: 'T.01', uraian: 'Galian tanah pondasi', satuan: 'm³', volume: 12.5, harga: 124300 },
      { code: '', uraian: 'Urugan pasir', satuan: 'm3', volume: 2, harga: 350000 },
    ]);
    expect(parsed.warnings).toEqual(['Baris 10: volume "dua" tidak terbaca (Beton K-250).']);
    expect(parseRabRows([['a'], ['b']]).warnings[0]).toMatch(/tidak ditemukan/);
    expect(parseRabRows([['Lokasi', '-'], ['Uraian', 'Volume'], ['X', 1]]).project).toEqual({});
  });

  it('tidyName', () => {
    expect(tidyName('II. PEKERJAAN DINDING & PLESTERAN')).toBe('Pekerjaan Dinding & Plesteran');
    expect(tidyName('Pekerjaan Atap')).toBe('Pekerjaan Atap');
  });
});

describe('mergeRabImport', () => {
  it('ekspor → impor ke RAB kosong menghasilkan volume yang sama', () => {
    let source = fresh();
    source = actions.setItemVolume(source, 'persiapan', source.categories[0].items[0].key, '10');
    source = actions.setItemVolume(source, 'struktur', source.categories[2].items[5].key, '3,25');
    const { state, report } = mergeRabImport(fresh(), parseRabRows(exportedRows(source)));
    expect(report).toMatchObject({ matched: 2, added: 0, newCategories: 0 });
    expect(calcTotals(state).grandTotal).toBe(calcTotals(source).grandTotal);
  });

  it('item baru jadi kustom di kategori baru; harga standar hanya diubah bila diizinkan; volume lain bisa dinolkan', () => {
    let base = fresh();
    base = actions.setItemVolume(base, 'atap', base.categories[4].items[0].key, '7');
    const rows = [
      ['No', 'Uraian', 'Satuan', 'Volume', 'Harga Satuan'],
      ['I', 'PEKERJAAN PERSIAPAN', '', '', ''],
      [1, 'Pekerja', 'OH', 5, 150000],
      ['II', 'PEKERJAAN TAMAN', '', '', ''],
      [1, 'Rumput gajah mini', 'm2', 30, 25000],
    ];
    const parsed = parseRabRows(rows);

    const asEditor = mergeRabImport(base, parsed, { resetVolumes: true });
    expect(asEditor.report).toEqual({ matched: 1, added: 1, newCategories: 1, priceUpdates: 0, priceKept: 1, cleared: 1 });
    const pekerja = asEditor.state.categories[0].items[0];
    expect(pekerja).toMatchObject({ volume: 5, harga: 145000 });
    const taman = asEditor.state.categories.at(-1);
    expect(taman).toMatchObject({ name: 'Pekerjaan Taman', custom: true });
    expect(taman.items[0]).toMatchObject({ uraian: 'Rumput gajah mini', satuan: 'm2', volume: 30, harga: 25000, custom: true, source: 'Impor Excel' });
    expect(asEditor.state.categories[4].items[0].volume).toBe(0);

    const asMaster = mergeRabImport(base, parsed, { canEditStandardPrices: true });
    expect(asMaster.report).toMatchObject({ priceUpdates: 1, priceKept: 0, cleared: 0 });
    expect(asMaster.state.categories[0].items[0].harga).toBe(150000);
    expect(asMaster.state.categories[4].items[0].volume).toBe(7);
  });
});
