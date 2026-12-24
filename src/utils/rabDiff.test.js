import { describe, expect, it } from 'vitest';
import { compareRab, diffSheet, kindText } from './rabDiff.js';

const item = (key, uraian, volume, harga, satuan = 'm2') => ({ key, uraian, volume, harga, satuan });
const state = (cats, extra = {}) => ({ categories: Object.entries(cats).map(([id, items]) => ({ id, name: id.toUpperCase(), items })), ...extra });
const kinds = (diff) => Object.fromEntries(diff.rows.map((r) => [r.name, kindText(r)]));

describe('compareRab', () => {
  const before = state({ a: [item('1', 'Galian', 10, 100), item('2', 'Urugan', 5, 200), item('3', 'Kosong', 0, 999)], b: [item('4', 'Dinding', 20, 50), item('5', 'Cat', 8, 10)] });
  const after = state({ a: [item('1', 'Galian', 12, 100), item('3', 'Kosong', 0, 500)], b: [item('4', 'Dinding', 30, 60), item('5', 'Cat', 8, 10), item('6', 'Plester', 4, 25)] });
  const diff = compareRab(before, after);

  it('mengenali item baru, dihapus, volume, dan harga; item kosong diabaikan', () => {
    expect(kinds(diff)).toEqual({ Galian: 'Volume', Urugan: 'Dihapus', Dinding: 'Volume, Harga', Plester: 'Item baru' });
    expect(diff.count).toEqual({ tambah: 1, hapus: 1, ubah: 2 });
    expect(diff.same).toBe(1);
  });
  it('penyebab selisih berjumlah tepat sama dengan selisih subtotal', () => {
    expect(diff.effects).toEqual({ tambah: 100, hapus: -1000, volume: 200 + 500, harga: 300, satuan: 0 });
    expect(Object.values(diff.effects).reduce((s, v) => s + v, 0)).toBe(diff.diff.subtotal);
    expect(diff.rows.reduce((s, r) => s + r.diff, 0)).toBe(diff.diff.subtotal);
  });
  it('dikelompokkan per divisi, selisih terbesar dulu', () => {
    expect(diff.groups.map((g) => [g.cat, g.diff])).toEqual([['a', -800], ['b', 900]]);
    expect(diff.groups[1].rows.map((r) => r.name)).toEqual(['Dinding', 'Plester']);
  });
  it('kunci berganti (impor ulang) atau pindah divisi tetap dikenali', () => {
    const moved = compareRab(state({ a: [item('1', 'Galian  tanah', 10, 100)], b: [item('2', 'Cat', 1, 5)] }), state({ a: [item('x', 'galian tanah', 10, 100), item('y', 'Cat', 1, 5)] }));
    expect(moved.same).toBe(1);
    expect(kinds(moved)).toEqual({ Cat: 'Pindah divisi' });
  });
  it('nama kembar dipasangkan satu per satu', () => {
    const twin = compareRab(state({ a: [item('1', 'Pintu', 1, 10), item('2', 'Pintu', 2, 10)] }), state({ a: [item('1', 'Pintu', 1, 10), item('9', 'Pintu', 3, 10)] }));
    expect(twin.rows).toHaveLength(1);
    expect(twin.diff.subtotal).toBe(10);
  });
  it('satuan berganti tidak dibagi menjadi pengaruh volume dan harga', () => {
    const unit = compareRab(state({ a: [item('1', 'Besi', 100, 10, 'kg')] }), state({ a: [item('1', 'Besi', 10, 120, 'batang')] }));
    expect(unit.effects).toMatchObject({ satuan: 200, volume: 0, harga: 0 });
  });
  it('PPN dan komponen biaya dipisahkan dari selisih item', () => {
    const base = { a: [item('1', 'Galian', 10, 100)] };
    const tax = compareRab(state(base), state(base, { ppn: true }));
    expect(tax.rows).toEqual([]);
    expect(tax.diff).toMatchObject({ subtotal: 0, costs: 110, total: 110, percent: 11 });
  });
  it('lembar Excel berumus dan tetap sah tanpa perubahan', () => {
    const rows = diffSheet(diff, { project: 'P', from: 'A', to: 'B' });
    expect(rows).toHaveLength(6 + 4 + 4);
    expect(rows[6][10]).toMatchObject({ f: 'J7-I7', v: diff.rows[0].diff });
    expect(rows.at(-4)[10]).toMatchObject({ f: 'SUM(K7:K10)', v: diff.diff.subtotal });
    expect(diffSheet(compareRab(before, before), { project: 'P', from: 'A', to: 'B' }).at(-4)[10].v).toBe(0);
    expect(compareRab(null, undefined).rows).toEqual([]);
  });
});
