import { describe, expect, it } from 'vitest';
import { buildRebarElement } from './rebar.js';

const form = {
  elements: [],
  kode: '',
  tipeStruktur: 'kolom',
  jmlElemen: '2',
  panjangElemen: '1.2',
  inIsBoundary: false,
  pokokQty: '4',
  pokokDia: '13',
  pokokTipe: 'ulir',
  pokokKait: '0.4',
  hasSengkang: true,
  sengkangP: '15',
  sengkangL: '20',
  sengkangJarak: '20',
  sengkangDia: '8',
  sengkangTipe: 'polos',
  hasAnchor: true,
  anchorFaktorTanam: '40',
  anchorFaktorLewatan: '40',
};
const piece = (element, role) => element.cutPieces.find((p) => p.role === role);

describe('kalkulator Tulangan Besi: satu elemen', () => {
  it('kolom 1,2 m sengkang @20 cm: ⌊1,2 / 0,2⌋ + 1 = 7 per elemen (dulu 6 karena galat floating point)', () => {
    const element = buildRebarElement(form);
    expect(piece(element, 'Sengkang / Begel')).toMatchObject({ qty: 14, diameter: 8, type: 'polos' });
    expect(piece(element, 'Sengkang / Begel').length).toBeCloseTo(2 * (0.15 + 0.2) + 2 * 0.08, 10);
  });

  it('tulangan pokok L + kait dan stek 40D + 40D per batang pokok', () => {
    const element = buildRebarElement(form);
    expect(piece(element, 'Tulangan Pokok')).toMatchObject({ qty: 8, diameter: 13, type: 'ulir' });
    expect(piece(element, 'Tulangan Pokok').length).toBeCloseTo(1.6, 10);
    expect(piece(element, 'Stek / Anchor').length).toBeCloseTo(1.04, 10);
    expect(piece(element, 'Stek / Anchor').qty).toBe(8);
    expect(element).toMatchObject({ kode: 'KOLOM-1', jmlElemen: 2, panjangElemen: 1.2, hasAnchor: true });
  });

  it('balok tanpa stek; isian kosong → { error }', () => {
    const balok = buildRebarElement({ ...form, tipeStruktur: 'balok' });
    expect(piece(balok, 'Stek / Anchor')).toBeUndefined();
    expect(balok.hasAnchor).toBe(false);
    expect(buildRebarElement({ ...form, panjangElemen: '' }).error).toMatch(/panjang struktur/);
  });
});
