/**
 * PDF langsung Surat Penawaran Harga (SPH) + Lampiran I rincian RAB (opsional).
 */
import { formatRp, toRoman, terbilang } from '../formatters.js';
import { A4, drawFooters, drawImageFit, drawLetterhead, ensureSpace, longDateId, paragraph, pdfText } from './pdfBase.js';

export const SPH_TERMS = Object.freeze([
  ['Uang Muka (DP) 25%', 'Saat penandatanganan SPK.'],
  ['Termin I (35%)', 'Progres fisik pekerjaan 50%.'],
  ['Termin II (25%)', 'Progres fisik pekerjaan 80%.'],
  ['Pelunasan 15%', 'Serah Terima Pertama (PHO).'],
  ['Masa Berlaku', '14 hari kalender sejak diterbitkan.'],
  ['Pekerjaan Tambah/Kurang', 'Melalui addendum resmi.'],
]);

const DARK = [15, 23, 42];
const signed = (amount) => `${amount < 0 ? '-' : ''}${formatRp(Math.abs(amount))}`;
const textOf = (value) => (typeof value === 'string' ? value : value?.uraian || value?.satuan || String(value ?? ''));

/**
 * @param {{ jsPDF: Function, autoTable: Function }} lib
 * @param {object} input
 * @param {object} input.company       profil perusahaan (normalizeCompany)
 * @param {string|null} input.logoData data URL logo kop
 * @param {object} input.project       state.project
 * @param {Array} input.categories     kategori rekap { id, name, subtotal }
 * @param {Array} input.detailCategories kategori berisi item (untuk lampiran)
 * @param {number} input.subtotal
 * @param {Array} input.extraLines     costLines tanpa subtotal { key, label, amount }
 * @param {number} input.grandTotal
 * @param {string} input.number        nomor surat
 * @param {string} input.signerName
 * @param {string} input.signerTitle
 * @param {{ terms?: boolean, signatures?: boolean, details?: boolean }} input.options
 */
export function buildSphPdf(lib, input) {
  const { jsPDF, autoTable } = lib;
  const { company, logoData, project, categories, detailCategories = [], subtotal, extraLines = [], grandTotal, number, signerName, signerTitle } = input;
  const options = { terms: true, signatures: true, details: false, ...(input.options || {}) };
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const { width, margin } = A4;
  const contentWidth = width - margin * 2;
  const date = longDateId(project?.date);
  doc.setProperties({ title: pdfText(`SPH ${project?.name || ''}`.trim()), subject: 'Surat Penawaran Harga', author: pdfText(company.name), creator: 'SR Studio' });

  let y = drawLetterhead(doc, company, logoData);

  // Nomor, lampiran, perihal | kota & tanggal
  doc.setFontSize(8.8);
  const meta = [
    ['Nomor', number || '-'],
    ['Lampiran', options.details ? '1 (Satu) Berkas - Lampiran I: Rincian RAB' : '1 (Satu) Lembar Rekapitulasi Penawaran'],
    ['Perihal', 'Surat Penawaran Harga (SPH) & Rencana Anggaran Biaya'],
  ];
  meta.forEach(([label, value], index) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`${label}`, margin, y + index * 4.6);
    doc.text(':', margin + 18, y + index * 4.6);
    doc.setTextColor(...DARK);
    doc.setFont('helvetica', index === 2 ? 'bold' : index === 0 ? 'bold' : 'normal');
    doc.text(pdfText(value), margin + 21, y + index * 4.6);
  });
  doc.setFont('helvetica', 'normal');
  doc.text(pdfText(`${company.city}, ${date}`), width - margin, y, { align: 'right' });
  y += meta.length * 4.6 + 3;

  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Kepada Yth :', margin, y);
  doc.setTextColor(...DARK);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(pdfText(project?.client || 'Bapak / Ibu Pemberi Tugas'), margin, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.text(pdfText(`Di ${project?.location || 'Tempat'}`), margin, y + 9);
  y += 15;

  y = paragraph(
    doc,
    `Dengan hormat, sehubungan dengan rencana pelaksanaan pekerjaan konstruksi bangunan ${project?.name || 'Proyek Konstruksi'} yang berlokasi di ${project?.location || '-'}, bersama surat ini kami sampaikan rincian penawaran harga dan estimasi anggaran biaya pekerjaan sebagai berikut:`,
    margin,
    y,
    contentWidth,
    { size: 8.8 }
  );
  y += 1.5;

  const body = categories.map((cat, index) => [
    toRoman(index + 1),
    pdfText(String(cat.name || '').toUpperCase()),
    `${(subtotal > 0 ? (cat.subtotal / subtotal) * 100 : 0).toFixed(2)}%`,
    formatRp(cat.subtotal),
  ]);
  const foot = [
    [{ content: 'SUB TOTAL :', colSpan: 2, styles: { halign: 'right' } }, '100.00%', formatRp(subtotal)],
    ...extraLines.map((line) => [
      { content: pdfText(`${line.key === 'ppn' ? `PAJAK PERTAMBAHAN NILAI (${line.label})` : String(line.label).toUpperCase()} :`), colSpan: 3, styles: { halign: 'right' } },
      signed(line.amount),
    ]),
    [{ content: 'TOTAL NILAI PENAWARAN :', colSpan: 3, styles: { halign: 'right', fontSize: 9.5 } }, { content: formatRp(grandTotal), styles: { fontSize: 9.5 } }],
  ];
  autoTable(doc, {
    startY: y,
    head: [['No', 'Uraian Divisi Pekerjaan', 'Bobot', 'Jumlah Harga (Rp)']],
    body,
    foot,
    theme: 'grid',
    margin: { left: margin, right: margin },
    styles: { font: 'helvetica', fontSize: 8.3, cellPadding: 1.4, lineColor: [148, 163, 184], lineWidth: 0.15, textColor: DARK },
    headStyles: { fillColor: DARK, textColor: 255, fontStyle: 'bold', fontSize: 7.8 },
    footStyles: { fillColor: [241, 245, 249], textColor: DARK, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 2: { cellWidth: 20, halign: 'right' }, 3: { cellWidth: 40, halign: 'right' } },
    showFoot: 'lastPage',
  });
  y = doc.lastAutoTable.finalY + 3;

  // Terbilang
  const words = doc.splitTextToSize(pdfText(`"${terbilang(grandTotal)}"`), contentWidth - 6);
  y = ensureSpace(doc, y, 8 + words.length * 4);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.rect(margin, y, contentWidth, 6 + words.length * 3.9, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(100, 116, 139);
  doc.text('TERBILANG :', margin + 2.5, y + 3.4);
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(8.6);
  doc.setTextColor(...DARK);
  words.forEach((line, index) => doc.text(line, margin + 2.5, y + 7.2 + index * 3.9));
  y += 9 + words.length * 3.9;

  if (options.terms) {
    y = ensureSpace(doc, y, 22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.3);
    doc.text('SYARAT & KETENTUAN PEMBAYARAN (TERM OF PAYMENT) :', margin, y);
    y += 4;
    doc.setFontSize(7.8);
    const half = Math.ceil(SPH_TERMS.length / 2);
    const labels = SPH_TERMS.map(([title], index) => pdfText(`${index + 1}. ${title}`));
    // Lebar kolom judul per kolom (judul terpanjang + jarak), agar titik dua sejajar dan tidak bertabrakan.
    const labelWidth = [0, 1].map((column) => Math.max(...labels.filter((_, index) => (index < half ? 0 : 1) === column).map((label) => doc.getTextWidth(label))) + 1.5);
    SPH_TERMS.forEach(([, detail], index) => {
      const column = index < half ? 0 : 1;
      const row = index % half;
      const x = margin + column * (contentWidth / 2);
      doc.setFont('helvetica', 'bold');
      doc.text(labels[index], x, y + row * 3.8);
      doc.setFont('helvetica', 'normal');
      doc.text(pdfText(`: ${detail}`), x + labelWidth[column], y + row * 3.8);
    });
    y += half * 3.8 + 3;
  }

  if (options.signatures) {
    y = ensureSpace(doc, y, 42);
    const colW = contentWidth / 2;
    const left = margin + colW / 2;
    const right = margin + colW + colW / 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text('Menyetujui & Mengesahkan,', left, y, { align: 'center' });
    doc.text(pdfText(`${company.city}, ${date}`), right, y, { align: 'center' });
    doc.setTextColor(...DARK);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.text('PEMBERI TUGAS / KLIEN', left, y + 4.2, { align: 'center' });
    doc.text(pdfText(String(company.name).toUpperCase()), right, y + 4.2, { align: 'center' });
    if (company.signature) drawImageFit(doc, company.signature, right - 22, y + 6.5, 44, 17, 'center');
    const nameY = y + 28;
    doc.setFontSize(9);
    const client = pdfText(project?.client || '( .................................... )');
    const signer = pdfText(signerName || company.signerName || '( .................................... )');
    doc.text(client, left, nameY, { align: 'center' });
    doc.text(signer, right, nameY, { align: 'center' });
    doc.setDrawColor(...DARK);
    doc.setLineWidth(0.25);
    doc.line(left - doc.getTextWidth(client) / 2, nameY + 0.8, left + doc.getTextWidth(client) / 2, nameY + 0.8);
    doc.line(right - doc.getTextWidth(signer) / 2, nameY + 0.8, right + doc.getTextWidth(signer) / 2, nameY + 0.8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(100, 116, 139);
    doc.text('Klien / Pemilik Proyek', left, nameY + 4.2, { align: 'center' });
    doc.text(pdfText(signerTitle || company.signerTitle || ''), right, nameY + 4.2, { align: 'center' });
    doc.setTextColor(...DARK);
    y = nameY + 8;
  }

  if (options.details && detailCategories.length) {
    doc.addPage();
    y = 16;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('LAMPIRAN I: RINCIAN RENCANA ANGGARAN BIAYA (BILL OF QUANTITIES)', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.text(pdfText(`Proyek: ${project?.name || '-'} · Lokasi: ${project?.location || '-'} · No. SPH: ${number || '-'}`), margin, y + 4.6);
    doc.setLineWidth(0.6);
    doc.line(margin, y + 7, width - margin, y + 7);
    y += 11;
    detailCategories.forEach((cat, ci) => {
      const rows = (cat.items || []).map((item, ii) => {
        const volume = Number(item.volume) || 0;
        const price = Number(item.harga) || 0;
        return [String(ii + 1), pdfText(textOf(item.uraian)), volume.toLocaleString('id-ID', { maximumFractionDigits: 2 }), pdfText(textOf(item.satuan)), formatRp(price), formatRp(price * volume)];
      });
      autoTable(doc, {
        startY: y,
        head: [
          [{ content: pdfText(`${toRoman(ci + 1)}. ${String(cat.name || '').toUpperCase()}`), colSpan: 6, styles: { halign: 'left', fillColor: [226, 232, 240], textColor: DARK } }],
          ['No', 'Uraian Pekerjaan', 'Volume', 'Sat', 'Harga Satuan', 'Jumlah (Rp)'],
        ],
        body: rows,
        foot: [[{ content: 'SUB TOTAL :', colSpan: 5, styles: { halign: 'right' } }, formatRp(cat.subtotal)]],
        theme: 'grid',
        margin: { left: margin, right: margin, top: 16 },
        styles: { font: 'helvetica', fontSize: 7.6, cellPadding: 1.2, lineColor: [148, 163, 184], lineWidth: 0.12, textColor: DARK },
        headStyles: { fillColor: [51, 65, 85], textColor: 255, fontStyle: 'bold' },
        footStyles: { fillColor: [241, 245, 249], textColor: DARK, fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 9, halign: 'center' }, 2: { cellWidth: 16, halign: 'right' }, 3: { cellWidth: 12, halign: 'center' }, 4: { cellWidth: 27, halign: 'right' }, 5: { cellWidth: 30, halign: 'right' } },
        showFoot: 'lastPage',
      });
      y = doc.lastAutoTable.finalY + 4;
    });
  }

  drawFooters(doc, `${company.name} · ${number || 'SPH'} · ${project?.name || ''}`);
  return doc;
}
