/**
 * PDF langsung laporan lapangan (harian/mingguan) dengan kop, tabel, opname, foto, dan tanda tangan.
 */
import { WORKFORCE_ROLES, workforceTotal } from '../../services/cloud/fieldReports.js';
import { categoryPlanPct } from '../scheduleAnalytics.js';
import { A4, drawFooters, drawImageFit, drawLetterhead, ensureSpace, paragraph, pdfText } from './pdfBase.js';

const DARK = [15, 23, 42];
const WEATHER = { '': '-', cerah: 'Cerah', berawan: 'Berawan', gerimis: 'Gerimis', hujan: 'Hujan' };
const pct = (value, digits = 0) => (Number.isFinite(value) ? `${value.toFixed(digits).replace('.', ',')}%` : '-');
const longDay = (iso) => {
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

/**
 * @param {{ jsPDF: Function, autoTable: Function }} lib
 * @param {{ company, logoData, project, report, categories, photos, number }} input
 *   photos: { [idFoto]: dataUrl }; categories: hasil scheduleCategories (untuk opname)
 */
export function buildFieldReportPdf(lib, { company, logoData, project, report, categories = [], photos = {}, number = '' }) {
  const { jsPDF, autoTable } = lib;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const { width, margin } = A4;
  const contentWidth = width - margin * 2;
  const weekly = report.type === 'mingguan';
  const title = weekly ? 'LAPORAN MINGGUAN' : 'LAPORAN HARIAN';
  doc.setProperties({ title: pdfText(`${title} ${report.date}`), subject: 'Laporan Lapangan', author: pdfText(company.name), creator: 'SR Studio' });

  let y = drawLetterhead(doc, company, logoData);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12.5);
  doc.text(title, margin, y + 1);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(71, 85, 105);
  doc.text(pdfText(`${weekly ? `Minggu ke-${report.week} · ` : ''}${longDay(report.date)}${number ? ` · No. ${number}` : ''}`), margin, y + 5.5);
  doc.setTextColor(...DARK);
  const metaRight = [`Proyek: ${project?.name || '-'}`, project?.location && `Lokasi: ${project.location}`, project?.client && `Pemilik: ${project.client}`].filter(Boolean);
  metaRight.forEach((line, index) => doc.text(pdfText(line), width - margin, y + 1 + index * 4.2, { align: 'right' }));
  y += Math.max(9, metaRight.length * 4.2 + 2);

  // Cuaca & tenaga kerja berdampingan
  const half = (contentWidth - 6) / 2;
  const tableStyle = {
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 8.2, cellPadding: 1.3, lineColor: [148, 163, 184], lineWidth: 0.12, textColor: DARK },
    headStyles: { fillColor: [51, 65, 85], textColor: 255, fontStyle: 'bold' },
  };
  autoTable(doc, {
    ...tableStyle,
    startY: y,
    margin: { left: margin },
    tableWidth: half,
    head: [['Cuaca', '']],
    body: [
      ['Pagi', WEATHER[report.weather.pagi] || '-'],
      ['Siang', WEATHER[report.weather.siang] || '-'],
      ['Sore', WEATHER[report.weather.sore] || '-'],
    ],
  });
  const leftEnd = doc.lastAutoTable.finalY;
  const crew = WORKFORCE_ROLES.filter(([key]) => report.workforce[key] > 0).map(([key, label]) => [label, `${report.workforce[key]} org`]);
  autoTable(doc, {
    ...tableStyle,
    startY: y,
    margin: { left: margin + half + 6 },
    tableWidth: half,
    head: [['Tenaga kerja', '']],
    body: crew.length ? crew : [['-', '0 org']],
    foot: [['Jumlah', `${workforceTotal(report)} org`]],
    footStyles: { fillColor: [241, 245, 249], textColor: DARK, fontStyle: 'bold' },
    columnStyles: { 1: { halign: 'right' } },
  });
  y = Math.max(leftEnd, doc.lastAutoTable.finalY) + 5;

  const section = (heading, text) => {
    y = ensureSpace(doc, y, 12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.text(heading.toUpperCase(), margin, y);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(margin, y + 1, width - margin, y + 1);
    y = paragraph(doc, text || '-', margin, y + 5, contentWidth, { size: 8.8 }) + 2.5;
  };
  section('Pekerjaan yang dilaksanakan', report.work);
  section('Material masuk', report.materials);
  section('Peralatan', report.equipment);
  section('Kendala & catatan', report.issues);

  if (weekly) {
    const rows = categories.filter((cat) => report.opname[cat.id] !== undefined);
    if (rows.length) {
      y = ensureSpace(doc, y, 20);
      const total = categories.reduce((sum, cat) => sum + (cat.weight * (report.opname[cat.id] ?? 0)) / 100, 0);
      const planned = categories.reduce((sum, cat) => sum + (cat.weight * categoryPlanPct(cat, report.week || 1)) / 100, 0);
      autoTable(doc, {
        ...tableStyle,
        startY: y,
        margin: { left: margin, right: margin },
        head: [[{ content: `OPNAME PROGRES MINGGU KE-${report.week}`, colSpan: 4, styles: { halign: 'left' } }], ['Pekerjaan', 'Bobot', 'Rencana', 'Opname']],
        body: rows.map((cat) => [pdfText(cat.name || 'Tanpa nama'), pct(cat.weight, 2), pct(categoryPlanPct(cat, report.week)), pct(report.opname[cat.id])]),
        foot: [['Progres total tertimbang', '', pct(planned, 2), pct(total, 2)]],
        footStyles: { fillColor: [241, 245, 249], textColor: DARK, fontStyle: 'bold' },
        columnStyles: { 1: { halign: 'right', cellWidth: 22 }, 2: { halign: 'right', cellWidth: 22 }, 3: { halign: 'right', cellWidth: 22 } },
      });
      y = doc.lastAutoTable.finalY + 5;
    }
  }

  const available = report.photos.filter((photo) => photos[photo.id]);
  if (available.length) {
    y = ensureSpace(doc, y, 14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    doc.text(`FOTO DOKUMENTASI (${report.photos.length})`, margin, y);
    y += 4;
    const cellW = (contentWidth - 6) / 2;
    const cellH = cellW * 0.66;
    for (let index = 0; index < available.length; index += 2) {
      y = ensureSpace(doc, y, cellH + 9);
      for (let col = 0; col < 2 && index + col < available.length; col++) {
        const photo = available[index + col];
        const x = margin + col * (cellW + 6);
        doc.setDrawColor(203, 213, 225);
        doc.rect(x, y, cellW, cellH);
        drawImageFit(doc, photos[photo.id], x + 0.5, y + 0.5, cellW - 1, cellH - 1, 'center');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.6);
        const caption = doc.splitTextToSize(pdfText(`Foto ${report.photos.indexOf(photo) + 1}. ${photo.caption || ''}`), cellW);
        doc.text(caption.slice(0, 2), x, y + cellH + 3.5);
      }
      y += cellH + 8;
    }
  }

  y = ensureSpace(doc, y, 28);
  const colW = contentWidth / 2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.text('Dibuat oleh,', margin + colW / 2, y + 2, { align: 'center' });
  doc.text('Diperiksa oleh,', margin + colW * 1.5, y + 2, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  const author = pdfText(report.by?.name || '..........................');
  doc.text(author, margin + colW / 2, y + 20, { align: 'center' });
  doc.setDrawColor(...DARK);
  doc.setLineWidth(0.25);
  doc.line(margin + colW / 2 - doc.getTextWidth(author) / 2, y + 20.8, margin + colW / 2 + doc.getTextWidth(author) / 2, y + 20.8);
  doc.setFont('helvetica', 'normal');
  doc.text('..............................', margin + colW * 1.5, y + 20, { align: 'center' });

  drawFooters(doc, `${company.name} · ${title} ${report.date} · ${project?.name || ''}`);
  return doc;
}
