/** Gaya lembar ekspor: judul di tengah, garis tabel tipis, kepala dan total abu-abu tebal. Indeks baris/kolom mulai 0. */
import { mergeRange, styleRange } from './xlsxStyled.js';

export const GREY = 'F2F2F2';

export function sheetTheme(XLSX, ws) {
  const style = (...args) => styleRange(XLSX, ws, ...args);
  const merge = (...args) => mergeRange(ws, ...args);
  return {
    style,
    merge,
    /** Judul lembar, digabung selebar tabel. */
    title(row, lastCol) {
      merge(row, 0, row, lastCol);
      style(row, 0, row, lastCol, { bold: true, size: 14, h: 'center', v: 'center' });
      (ws['!rows'] ||= [])[row] = { hpt: 30 };
    },
    /** Kop "label | nilai": hanya sel yang terisi, supaya nilai panjang boleh meluber ke kanan. */
    info(firstRow, lastRow, col) {
      style(firstRow, col, lastRow, col + 1, { bold: true, h: 'left' });
    },
    header(row, lastCol) {
      style(row, 0, row, lastCol, { bold: true, fill: GREY, border: true, h: 'center', v: 'center', wrap: true });
    },
    body(firstRow, lastRow, lastCol) {
      if (lastRow >= firstRow) style(firstRow, 0, lastRow, lastCol, { border: true, v: 'center' });
    },
    column(firstRow, lastRow, col, extra) {
      if (lastRow >= firstRow) style(firstRow, col, lastRow, col, extra);
    },
    /** Baris jumlah: label digabung dari `from` sampai `to`, nilai di kolom setelahnya. */
    total(row, from, to, lastCol, fill = GREY) {
      merge(row, from, row, to);
      style(row, 0, row, lastCol, { border: true, v: 'center' });
      style(row, from, row, lastCol, { bold: true, ...(fill ? { fill } : {}) });
    },
  };
}
