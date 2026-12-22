/**
 * Dasar pembuatan PDF langsung (jsPDF + jspdf-autotable, dimuat lazy): kop surat, teks aman, footer.
 * Pembangun dokumen menerima `lib` ({ jsPDF, autoTable }) agar bisa diuji di Node.
 */
import { contactLine } from '../company.js';

export const A4 = Object.freeze({ width: 210, height: 297, margin: 15 });

/** Memuat jsPDF & autotable (chunk terpisah, hanya saat mengekspor PDF). */
export async function loadPdfLib() {
  const [{ jsPDF }, table] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  return { jsPDF, autoTable: table.autoTable || table.default };
}

const REPLACEMENTS = [
  [/[•∙]/g, '·'],
  [/[—–−]/g, '-'],
  [/[“”„]/g, '"'],
  [/[‘’‚]/g, "'"],
  [/≈/g, '~'],
  [/…/g, '...'],
  [/→/g, '->'],
  [/±/g, '+/-'],
];

/** Teks aman untuk font standar PDF (Latin-1): tanda baca khusus diganti padanannya. */
export function pdfText(value) {
  let text = String(value ?? '');
  for (const [pattern, replacement] of REPLACEMENTS) text = text.replace(pattern, replacement);
  // eslint-disable-next-line no-control-regex
  return text.replace(/[^\u0000-\u00ff]/g, '?');
}

/** Format gambar jsPDF dari data URL. */
export function imageFormat(dataUrl) {
  const match = /^data:image\/(png|jpe?g|webp)/i.exec(String(dataUrl || ''));
  if (!match) return null;
  const kind = match[1].toLowerCase();
  return kind === 'png' ? 'PNG' : kind === 'webp' ? 'WEBP' : 'JPEG';
}

/** Data URL dari berkas di server sendiri (logo bawaan). */
export async function fetchAsDataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Gagal memuat ${url}`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Menggambar gambar dengan rasio asli di dalam kotak (mm). Mengembalikan tinggi terpakai. */
export function drawImageFit(doc, dataUrl, x, y, maxW, maxH, align = 'left') {
  const format = imageFormat(dataUrl);
  if (!format) return 0;
  try {
    const props = doc.getImageProperties(dataUrl);
    const ratio = props.width > 0 && props.height > 0 ? props.width / props.height : 1;
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }
    const left = align === 'center' ? x + (maxW - w) / 2 : align === 'right' ? x + maxW - w : x;
    doc.addImage(dataUrl, format, left, y, w, h);
    return h;
  } catch {
    return 0;
  }
}

/**
 * Kop surat: logo kiri, identitas perusahaan rata kanan, garis ganda. Mengembalikan posisi Y berikutnya.
 */
export function drawLetterhead(doc, company, logoData, { width = A4.width, margin = A4.margin, top = 12 } = {}) {
  const right = width - margin;
  if (logoData) drawImageFit(doc, logoData, margin, top, 20, 20);
  let y = top + 5;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(pdfText(company.name), right, y, { align: 'right' });
  const lines = [];
  if (company.tagline) lines.push(['bold', 7.8, company.tagline]);
  if (company.description) lines.push(['normal', 7.4, company.description]);
  const contacts = contactLine(company);
  if (contacts) lines.push(['normal', 7, contacts]);
  const textWidth = width - margin * 2 - 26;
  for (const [weight, size, text] of lines) {
    doc.setFont('helvetica', weight);
    doc.setFontSize(size);
    for (const line of doc.splitTextToSize(pdfText(text), textWidth)) {
      y += size * 0.45;
      doc.text(line, right, y, { align: 'right' });
    }
  }
  y = Math.max(y + 3, top + 22);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.8);
  doc.line(margin, y, right, y);
  doc.setLineWidth(0.25);
  doc.line(margin, y + 1.1, right, y + 1.1);
  return y + 6;
}

/** Footer semua halaman: kiri teks, kanan "Halaman x dari n". */
export function drawFooters(doc, leftText, { width = A4.width, height = A4.height, margin = A4.margin } = {}) {
  const total = doc.getNumberOfPages();
  for (let page = 1; page <= total; page++) {
    doc.setPage(page);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(margin, height - 11, width - margin, height - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfText(leftText), margin, height - 7);
    doc.text(`Halaman ${page} dari ${total}`, width - margin, height - 7, { align: 'right' });
  }
  doc.setTextColor(15, 23, 42);
}

/** Pindah halaman bila sisa ruang kurang dari `needed` mm. */
export function ensureSpace(doc, y, needed, { height = A4.height, top = 18 } = {}) {
  if (y + needed <= height - 16) return y;
  doc.addPage();
  return top;
}

/** Paragraf terbungkus; mengembalikan Y setelahnya. */
export function paragraph(doc, text, x, y, width, { size = 9, style = 'normal', lineGap = 0.42, color = [30, 41, 59] } = {}) {
  doc.setFont('helvetica', style);
  doc.setFontSize(size);
  doc.setTextColor(...color);
  const lines = doc.splitTextToSize(pdfText(text), width);
  for (const line of lines) {
    y = ensureSpace(doc, y, size * lineGap + 1);
    doc.text(line, x, y);
    y += size * lineGap;
  }
  doc.setTextColor(15, 23, 42);
  return y;
}

/** Tanggal panjang berbahasa Indonesia, mis. "22 Desember 2026". */
export function longDateId(iso) {
  if (!iso) return '-';
  const date = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Nama berkas aman. */
export const fileSafe = (text) => String(text || 'Dokumen').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'Dokumen';
