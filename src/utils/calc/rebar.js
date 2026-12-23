/**
 * Kalkulator Tulangan Besi (murni): satu elemen (kolom/balok/sloof/lainnya) → potongan tulangan pokok, sengkang,
 * dan stek/anchor untuk daftar potong (cutting stock). Dipindahkan apa adanya dari RebarCalculator
 * (validasi dikembalikan sebagai { error }).
 */
import { parseNum } from '../formatters.js';
import { countBySpacing } from './rounding.js';

/** Elemen tulangan dari isian form; `{ error }` bila panjang/diameter tidak sah. */
export function buildRebarElement({ elements, kode, tipeStruktur, jmlElemen, panjangElemen, inIsBoundary, pokokQty, pokokDia, pokokTipe, pokokKait, hasSengkang, sengkangP, sengkangL, sengkangJarak, sengkangDia, sengkangTipe, hasAnchor, anchorFaktorTanam, anchorFaktorLewatan }) {
  const pElemen = parseNum(panjangElemen);
  const nElemen = parseInt(jmlElemen, 10) || 1;
  const nPokok = parseInt(pokokQty, 10) || 1;
  const dPokok = parseNum(pokokDia);
  const kPokok = parseNum(pokokKait);

  if (pElemen <= 0 || dPokok <= 0) {
    return { error: "Masukkan panjang struktur dan diameter tulangan pokok dengan benar." };
  }

  const elementId = Date.now();
  const cutPieces = [];

  // 1. Tulangan Pokok pieces
  const lenPokokSingle = pElemen + kPokok;
  const totalQtyPokok = nElemen * nPokok;
  cutPieces.push({
    id: `${elementId}-pokok`,
    role: 'Tulangan Pokok',
    type: pokokTipe,
    diameter: dPokok,
    length: lenPokokSingle,
    qty: totalQtyPokok
  });

  // 2. Sengkang pieces
  if (hasSengkang) {
    const sp = parseNum(sengkangP) / 100; // m
    const sl = parseNum(sengkangL) / 100; // m
    const sJarak = parseNum(sengkangJarak) / 100; // m
    const sDia = parseNum(sengkangDia);

    if (sp > 0 && sl > 0 && sJarak > 0 && sDia > 0) {
      const kaitSengkang = 2 * (10 * sDia / 1000); // 2 x 10D
      const lenSengkangSingle = (2 * (sp + sl)) + kaitSengkang;
      const nSengkangPerElemen = countBySpacing(pElemen, sJarak);
      const totalQtySengkang = nSengkangPerElemen * nElemen;

      cutPieces.push({
        id: `${elementId}-sengkang`,
        role: 'Sengkang / Begel',
        type: sengkangTipe,
        diameter: sDia,
        length: lenSengkangSingle,
        qty: totalQtySengkang
      });
    }
  }

  // 3. Anchor / Stek Sloof-Kolom
  if (hasAnchor && tipeStruktur === 'kolom') {
    const fTanam = parseNum(anchorFaktorTanam) || 40;
    const fLewat = parseNum(anchorFaktorLewatan) || 40;
    const lenAnchorSingle = ((fTanam * dPokok) / 1000) + ((fLewat * dPokok) / 1000);
    const totalQtyAnchor = totalQtyPokok; // 1 anchor per tulangan pokok

    cutPieces.push({
      id: `${elementId}-anchor`,
      role: 'Stek / Anchor',
      type: pokokTipe,
      diameter: dPokok,
      length: lenAnchorSingle,
      qty: totalQtyAnchor
    });
  }

  const newElement = {
    id: elementId,
    kode: kode.trim() || `${tipeStruktur.toUpperCase()}-${elements.length + 1}`,
    tipeStruktur,
    jmlElemen: nElemen,
    panjangElemen: pElemen,
    isSharedBoundary: inIsBoundary,
    pokok: {
      qty: nPokok,
      diameter: dPokok,
      type: pokokTipe,
      lenSingle: lenPokokSingle
    },
    hasSengkang,
    hasAnchor: hasAnchor && tipeStruktur === 'kolom',
    cutPieces
  };

  return newElement;
}

/**
 * Satu elemen untuk banyak batang yang panjangnya berbeda (jalur sloof di denah): tiap jalur punya kait dan jumlah sengkang
 * sendiri, sehingga daftar potongnya mengikuti panjang sebenarnya.
 */
export function buildRebarFromLengths(form, lengths) {
  const groups = new Map();
  for (const length of lengths) {
    const key = Math.round(length * 100) / 100;
    if (key > 0) groups.set(key, (groups.get(key) || 0) + 1);
  }
  if (groups.size === 0) return { error: 'Belum ada jalur yang dihitung di denah.' };
  const parts = [...groups].sort((a, b) => b[0] - a[0]).map(([length, count]) => buildRebarElement({ ...form, panjangElemen: String(length), jmlElemen: String(count) }));
  const failed = parts.find((part) => part.error);
  if (failed) return failed;
  const total = [...groups].reduce((sum, [length, count]) => sum + length * count, 0);
  return {
    ...parts[0],
    jmlElemen: lengths.length,
    panjangElemen: Math.round(total * 100) / 100,
    pokok: { ...parts[0].pokok, lenSingle: null },
    cutPieces: parts.flatMap((part, k) => part.cutPieces.map((piece) => ({ ...piece, id: `${piece.id}-${k}` }))),
  };
}
