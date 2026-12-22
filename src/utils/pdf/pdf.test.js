import { describe, expect, it } from 'vitest';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { buildSphPdf } from './sphPdf.js';
import { buildFieldReportPdf } from './fieldReportPdf.js';
import { fileSafe, imageFormat, pdfText } from './pdfBase.js';
import { DEFAULT_COMPANY, normalizeCompany } from '../company.js';
import { normalizeReport } from '../../services/cloud/fieldReports.js';

const lib = { jsPDF, autoTable };
// PNG 1×1 piksel.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const textOf = (doc) => Buffer.from(doc.output('arraybuffer')).toString('latin1');

describe('dasar PDF', () => {
  it('teks aman Latin-1, format gambar, nama berkas', () => {
    expect(pdfText('A • B — C ≈ 3 m³ → ✓')).toBe('A · B - C ~ 3 m³ -> ?');
    expect(imageFormat(PNG)).toBe('PNG');
    expect(imageFormat('data:image/jpeg;base64,AA')).toBe('JPEG');
    expect(imageFormat('http://x')).toBeNull();
    expect(fileSafe('SPH 025/SPH-EST/XII')).toBe('SPH_025_SPH-EST_XII');
  });
});

describe('PDF SPH', () => {
  const company = normalizeCompany({ ...DEFAULT_COMPANY, name: 'CV KARYA BANGUN', city: 'Solo', signature: PNG });
  const categories = [
    { id: 'a', name: 'Pekerjaan Persiapan', subtotal: 1000000, items: [{ uraian: 'Pembersihan lahan', satuan: 'm2', volume: 100, harga: 10000 }] },
    { id: 'b', name: 'Pekerjaan Struktur', subtotal: 3000000, items: [{ uraian: 'Beton K-250', satuan: 'm3', volume: 3, harga: 1000000 }] },
  ];
  const input = {
    company,
    logoData: PNG,
    project: { name: 'Rumah Pak Budi', client: 'Budi', location: 'Solo', date: '2026-12-22' },
    categories,
    detailCategories: categories,
    subtotal: 4000000,
    extraLines: [{ key: 'ppn', label: 'PPN 11%', amount: 440000 }],
    grandTotal: 4440000,
    number: '025/SPH-EST/SR-STU/XII/2026',
    signerName: 'Ir. Andi',
    signerTitle: 'Direktur',
  };

  it('memuat kop, nomor, rekap, total, terbilang & tanda tangan', () => {
    const doc = buildSphPdf(lib, input);
    const raw = textOf(doc);
    expect(raw.startsWith('%PDF-')).toBe(true);
    for (const text of ['CV KARYA BANGUN', '025/SPH-EST/SR-STU/XII/2026', 'PEKERJAAN STRUKTUR', 'TOTAL NILAI PENAWARAN', 'Rp 4.440.000', 'Ir. Andi', 'Direktur', 'Solo, 22 Desember 2026']) {
      expect(raw).toContain(text);
    }
    expect(doc.getNumberOfPages()).toBe(1);
  });

  it('lampiran I menambah halaman rincian item', () => {
    const doc = buildSphPdf(lib, { ...input, options: { details: true } });
    const raw = textOf(doc);
    expect(doc.getNumberOfPages()).toBe(2);
    expect(raw).toContain('LAMPIRAN I: RINCIAN RENCANA ANGGARAN BIAYA');
    expect(raw).toContain('Beton K-250');
    expect(raw).toContain('Halaman 2 dari 2');
  });
});

describe('PDF laporan lapangan', () => {
  it('laporan mingguan: cuaca, tenaga, opname, foto, tanda tangan', () => {
    const report = normalizeReport(
      {
        date: '2026-12-21',
        type: 'mingguan',
        week: 3,
        weather: { pagi: 'cerah', sore: 'hujan' },
        workforce: { tukang: 4, pekerja: 6 },
        work: 'Galian pondasi as 1-4',
        opname: { a: 80 },
        photos: { f1: { caption: 'Galian', order: 0, w: 4, h: 3 } },
        by: { uid: 'u1', name: 'Pak Mandor' },
      },
      'lap_1'
    );
    const doc = buildFieldReportPdf(lib, {
      company: normalizeCompany(DEFAULT_COMPANY),
      logoData: PNG,
      project: { name: 'Rumah A', location: 'Semarang' },
      report,
      categories: [{ id: 'a', name: 'Persiapan', weight: 100, startWeek: 1, endWeek: 4, spanWeeks: 4 }],
      photos: { f1: PNG },
    });
    const raw = textOf(doc);
    for (const text of ['LAPORAN MINGGUAN', 'Minggu ke-3', 'Hujan', 'Jumlah', '10 org', 'OPNAME PROGRES MINGGU KE-3', '80%', 'Foto 1. Galian', 'Pak Mandor', 'Galian pondasi as 1-4']) {
      expect(raw).toContain(text);
    }
  });
});
