import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { buildBoqWorkbook } from './exportExcel.js';
import { mergeRabImport, parseRabRows } from './importRab.js';
import { writeStyledXlsx } from './xlsxStyled.js';
import { blankState, calcTotals, ensureOrder } from './normalize.js';

const ITEMS = [
  { uraian: 'Pasir Urug', satuan: 'm3', volume: 66.3, harga: 272300 },
  { uraian: 'Pipa <PVC> 3" & klem', satuan: 'm', volume: 12, harga: 47000 },
];

function project(costs, items = ITEMS) {
  const base = ensureOrder(blankState('2026-01-01'));
  const { state } = mergeRabImport(base, { categories: [{ name: 'Pekerjaan Uji', items }, { name: 'Pekerjaan Akhir', items: [ITEMS[0]] }] });
  return { ...state, ppn: true, costs, project: { ...state.project, name: 'Rumah & Ruko', location: 'Kota Uji', client: 'Klien' } };
}
const open = async (state) => XLSX.read((await buildBoqWorkbook(state)).bytes, { cellNF: true, cellStyles: true });
const rowOf = (ws, label, col = 'B') => Object.keys(ws).find((ref) => ref.startsWith(col) && /^\w\d+$/.test(ref) && ws[ref].v === label)?.slice(1);

/** Penghitung kecil untuk rumus ekspor: rujukan, SUM, ROUND, MIN, dan aritmetika. */
function evaluate(book, sheet, ref) {
  const cell = book.Sheets[sheet][ref.replace(/\$/g, '')];
  if (!cell) return 0;
  if (!cell.f) return typeof cell.v === 'number' ? cell.v : 0;
  const values = [];
  const hold = (value) => `v[${values.push(value) - 1}]`;
  const js = cell.f
    .replace(/SUM\((\$?[A-Z]+\$?\d+):(\$?[A-Z]+\$?\d+)\)/g, (_, a, b) => {
      const range = XLSX.utils.decode_range(`${a}:${b}`.replace(/\$/g, ''));
      let sum = 0;
      for (let r = range.s.r; r <= range.e.r; r++) for (let c = range.s.c; c <= range.e.c; c++) sum += evaluate(book, sheet, XLSX.utils.encode_cell({ r, c }));
      return hold(sum);
    })
    .replace(/(?:'([^']+)'|\b(Rekapitulasi))!(\$?[A-Z]+\$?\d+)/g, (_, a, b, target) => hold(evaluate(book, a || b, target)))
    .replace(/\$?\b[A-Z]{1,2}\$?\d+\b/g, (target) => hold(evaluate(book, sheet, target)));
  const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
  return new Function('v', 'ROUND', 'MIN', `return ${js}`)(values, round, Math.min);
}

describe('ekspor Excel RAB bergaya', () => {
  it('semua rumus menghasilkan nilai tersimpan yang sama dengan aplikasi', async () => {
    const state = project({ overhead: 10, contingency: 5, discount: 2, rounding: 1000 });
    const book = await open(state);
    let formulas = 0;
    for (const name of book.SheetNames) {
      for (const [ref, cell] of Object.entries(book.Sheets[name])) {
        if (ref.startsWith('!') || !cell.f) continue;
        formulas += 1;
        expect(evaluate(book, name, ref), `${name}!${ref} = ${cell.f}`).toBeCloseTo(cell.v, 4);
      }
    }
    expect(formulas).toBeGreaterThan(20);
    const rekap = book.Sheets.Rekapitulasi;
    expect(rekap[`D${rowOf(rekap, 'TOTAL BIAYA KONSTRUKSI')}`].v).toBeCloseTo(calcTotals(state).grandTotal, 4);
  });

  it('tata letak: judul digabung, kepala berisi warna, baris jumlah digabung', async () => {
    const book = await open(project());
    const detail = book.Sheets['RAB Detail'];
    const merges = detail['!merges'].map(XLSX.utils.encode_range);
    expect(merges).toContain('A1:F1');
    const sub = rowOf(detail, 'Sub Total Pekerjaan Uji');
    expect(merges).toContain(`B${sub}:E${sub}`);
    expect(detail.A7.s.fgColor.rgb).toBe('F2F2F2');
    expect(detail.D9.z).toBe('#,##0.00');
    expect(detail.B10.v).toBe('Pipa <PVC> 3" & klem');
    expect(new Set(merges).size).toBe(merges.length);
  });

  it('berkas ekspor bisa diimpor balik tanpa baris komponen biaya ikut menjadi item', async () => {
    const state = project({ overhead: 10, contingency: 5, discount: 2, rounding: 1000 });
    const detail = (await open(state)).Sheets['RAB Detail'];
    const parsed = parseRabRows(XLSX.utils.sheet_to_json(detail, { header: 1, raw: true, defval: '' }));
    expect(parsed.project).toMatchObject({ name: 'Rumah & Ruko', location: 'Kota Uji', client: 'Klien' });
    expect(parsed.itemCount).toBe(3);
    expect(parsed.categories).toHaveLength(2);
    expect(parsed.total).toBeCloseTo(calcTotals(state).subtotal, 4);
  });

  it('tanpa upah: subtotal HOK bernilai nol, bukan rujukan melingkar', async () => {
    const bom = (await open(project(undefined, [ITEMS[0]]))).Sheets['Kebutuhan Material BOM'];
    const row = rowOf(bom, 'SUB TOTAL ALOKASI UPAH TENAGA KERJA');
    expect(bom[`F${row}`]).toMatchObject({ v: 0 });
    expect(bom[`F${row}`].f).toBeUndefined();
  });

  it('RAB kosong tidak menghasilkan berkas', async () => {
    const messages = [];
    expect(await buildBoqWorkbook(blankState('2026-01-01'), { notify: (m) => messages.push(m) })).toBeNull();
    expect(messages).toHaveLength(1);
  });

  it('karakter kendali dibuang agar berkas tetap sah', () => {
    const bytes = writeStyledXlsx(XLSX, [{ name: 'A & B', ws: XLSX.utils.aoa_to_sheet([['a\u0001b', ' spasi ']]) }]);
    const book = XLSX.read(bytes);
    expect(book.SheetNames).toEqual(['A & B']);
    expect(book.Sheets['A & B'].A1.v).toBe('ab');
    expect(book.Sheets['A & B'].B1.v).toBe(' spasi ');
  });
});
