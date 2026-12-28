/**
 * Impor RAB dari Excel/CSV — fungsi murni.
 *
 * Mengenali tata letak RAB yang umum (termasuk lembar "RAB Detail" hasil ekspor aplikasi ini):
 *
 *   [kop: Nama Proyek / Lokasi / Pemilik / Tanggal]
 *   No | Uraian Pekerjaan | (Kode) | Satuan | Volume | Harga Satuan | Jumlah Harga
 *   I  | PEKERJAAN PERSIAPAN                                  ← baris kategori (tanpa volume & harga)
 *   1  | Pembersihan lapangan | m2 | 120 | 12.500 | 1.500.000  ← item
 *      | Sub Total Pekerjaan Persiapan            | …          ← dilewati
 *
 * lalu memetakannya ke RAB: kategori dicocokkan dengan nama, item standar dengan uraian + satuan
 * (volume diisi), sisanya menjadi kategori/item kustom.
 */

import { parsePrice } from './priceList.js';

const text = (value) => (value === null || value === undefined ? '' : String(value).replace(/\s+/g, ' ').trim());

const HEADERS = {
  no: /^(no|nomor|no\.)\b/i,
  code: /^(kode|code)\b/i,
  uraian: /^(uraian|nama|jenis|item|deskripsi|pekerjaan)\b/i,
  satuan: /^(satuan|sat\b|sat\.|unit)/i,
  volume: /^(volume|vol\b|vol\.|kuantitas|qty|banyaknya)/i,
  harga: /^(harga|hsp|h\.\s*sat|rp)\b/i,
  jumlah: /^(jumlah|total)\b/i,
};

const SUMMARY_ROW = /^(sub\s*-?\s*total|subtotal|jumlah|total|ppn|pajak|grand\s*total|dibulatkan|pembulatan|terbilang|rekap)/i;
// Baris komponen biaya hasil ekspor aplikasi (hanya bila tanpa volume & harga, karena bisa juga nama item sungguhan).
const COST_ROW = /^(biaya umum & keuntungan|kontingensi|diskon|dasar pengenaan pajak)\b/i;
const NUMBERING = /^(?:[ivxlcdm]+|\d+(?:\.\d+)*|[a-z])[.)]\s+/i;
const ROMAN = /^[ivxlcdm]+\.?$/i;

/** "PEKERJAAN PERSIAPAN" → "Pekerjaan Persiapan" (hanya bila seluruhnya huruf kapital). */
export function tidyName(value) {
  const name = text(value).replace(NUMBERING, '');
  if (!name || name !== name.toUpperCase() || !/[A-Z]/.test(name)) return name;
  return name.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, lead, char) => lead + char.toUpperCase());
}

export function detectRabColumns(rows) {
  const limit = Math.min(rows.length, 30);
  for (let r = 0; r < limit; r++) {
    const map = {};
    (rows[r] || []).forEach((cell, c) => {
      const label = text(cell);
      if (!label) return;
      // "Jumlah Harga" adalah total baris, bukan harga satuan.
      if (HEADERS.jumlah.test(label)) {
        if (map.jumlah === undefined) map.jumlah = c;
        return;
      }
      for (const field of ['no', 'code', 'satuan', 'volume', 'harga', 'uraian']) {
        if (map[field] === undefined && HEADERS[field].test(label)) {
          map[field] = c;
          break;
        }
      }
    });
    if (map.uraian !== undefined && (map.volume !== undefined || map.harga !== undefined)) return { headerRow: r, columns: map };
  }
  return null;
}

const PROJECT_FIELDS = [
  ['name', /^(nama\s*proyek|proyek|nama\s*kegiatan|kegiatan)\b/i],
  ['location', /^(lokasi|alamat)\b/i],
  ['client', /^(pemilik|klien|owner|pemberi\s*tugas)\b/i],
  ['date', /^(tanggal|tgl)\b/i],
];

/**
 * @param {Array<Array>} rows baris tabel (sheet_to_json header:1)
 * @returns {{ project: object, categories: Array<{ name: string, items: Array }>, warnings: string[],
 *   headerRow: number|null, itemCount: number, total: number }}
 */
export function parseRabRows(rows) {
  const detected = detectRabColumns(rows || []);
  const empty = { project: {}, categories: [], warnings: [], headerRow: null, itemCount: 0, total: 0 };
  if (!detected) return { ...empty, warnings: ['Baris judul (kolom "Uraian" dan "Volume"/"Harga") tidak ditemukan di 30 baris pertama.'] };
  const { headerRow, columns } = detected;

  const project = {};
  for (let r = 0; r < headerRow; r++) {
    // Kop berbentuk "Label | Nilai" atau "Label | : | Nilai".
    const cells = (rows[r] || []).map(text).filter(Boolean);
    const label = cells[0];
    const value = (cells[1] === ':' ? cells[2] : cells[1])?.replace(/^:\s*/, '');
    for (const [field, pattern] of PROJECT_FIELDS) {
      // '-' = kosong (ekspor aplikasi menulis '-' untuk lokasi/klien yang belum diisi).
      if (label && pattern.test(label) && value && value !== '-' && !project[field]) project[field] = value;
    }
  }
  if (project.date && !/^\d{4}-\d{2}-\d{2}$/.test(project.date)) delete project.date;

  const categories = [];
  const warnings = [];
  let current = null;
  let total = 0;
  let itemCount = 0;
  const cell = (row, field) => (columns[field] === undefined ? '' : row[columns[field]]);

  for (let r = headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const uraian = text(cell(row, 'uraian'));
    const no = text(cell(row, 'no'));
    if (!uraian) continue;
    if (SUMMARY_ROW.test(uraian) || SUMMARY_ROW.test(no)) continue;

    const rawVolume = cell(row, 'volume');
    const rawHarga = cell(row, 'harga');
    const rawJumlah = cell(row, 'jumlah');
    const volume = text(rawVolume) === '' ? null : parsePrice(rawVolume);
    let harga = text(rawHarga) === '' ? null : parsePrice(rawHarga);
    const jumlah = text(rawJumlah) === '' ? null : parsePrice(rawJumlah);

    if (volume === null && harga === null && COST_ROW.test(uraian)) continue;
    if (volume === null && harga === null && (jumlah === null || ROMAN.test(no))) {
      current = { name: tidyName(uraian) || `Kategori ${categories.length + 1}`, items: [] };
      categories.push(current);
      continue;
    }
    if (harga === null && jumlah !== null && volume) harga = jumlah / volume;
    if (volume === null && text(rawVolume) !== '') warnings.push(`Baris ${r + 1}: volume "${text(rawVolume)}" tidak terbaca (${uraian}).`);
    if (harga === null && text(rawHarga) !== '') warnings.push(`Baris ${r + 1}: harga "${text(rawHarga)}" tidak terbaca (${uraian}).`);
    if (!current) {
      current = { name: 'Pekerjaan Impor', items: [] };
      categories.push(current);
    }
    const item = {
      code: text(cell(row, 'code')),
      uraian: uraian.replace(NUMBERING, ''),
      satuan: text(cell(row, 'satuan')),
      volume: Math.max(0, volume || 0),
      harga: Math.max(0, Math.round((harga || 0) * 100) / 100),
    };
    current.items.push(item);
    itemCount += 1;
    total += item.volume * item.harga;
  }

  return { project, categories: categories.filter((cat) => cat.items.length > 0), warnings, headerRow, itemCount, total };
}

/* ------------------------------------------------------------------ Pemetaan ke RAB */

const norm = (value) =>
  text(value)
    .toLowerCase()
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const catNorm = (value) => norm(tidyName(value)).replace(/^pekerjaan /, '');

let serial = 0;
const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${(serial++).toString(36)}`;

/**
 * Menggabungkan hasil parse ke state RAB (murni).
 * @param {{ resetVolumes?: boolean, usePrices?: boolean, canEditStandardPrices?: boolean }} options
 *   `resetVolumes`: volume semua item yang tidak ada di berkas dinolkan dulu.
 *   `usePrices`: harga dari berkas dipakai (item standar hanya bila `canEditStandardPrices`).
 * @returns {{ state: object, report: { matched: number, added: number, newCategories: number,
 *   priceUpdates: number, priceKept: number, cleared: number } }}
 */
export function mergeRabImport(state, parsed, { resetVolumes = false, usePrices = true, canEditStandardPrices = false } = {}) {
  const report = { matched: 0, added: 0, newCategories: 0, priceUpdates: 0, priceKept: 0, cleared: 0 };
  let categories = state.categories.map((cat) => ({ ...cat, items: cat.items.map((item) => ({ ...item })) }));
  const touched = new Set();

  for (const incoming of parsed.categories) {
    let target = categories.find((cat) => catNorm(cat.name) === catNorm(incoming.name));
    if (!target) {
      target = { id: newId('imp'), name: incoming.name, custom: true, expanded: true, items: [] };
      categories = [...categories, target];
      report.newCategories += 1;
    }
    for (const entry of incoming.items) {
      const match = target.items.find(
        (item) => !touched.has(item) && norm(item.uraian) === norm(entry.uraian) && (!entry.satuan || norm(item.satuan) === norm(entry.satuan))
      );
      if (match) {
        touched.add(match);
        report.matched += 1;
        match.volume = entry.volume;
        if (usePrices && entry.harga > 0 && Math.round(entry.harga * 100) !== Math.round((match.harga || 0) * 100)) {
          if (match.custom || canEditStandardPrices) {
            match.harga = entry.harga;
            report.priceUpdates += 1;
          } else {
            report.priceKept += 1;
          }
        }
        continue;
      }
      const item = {
        code: entry.code || 'IMP',
        uraian: entry.uraian,
        satuan: entry.satuan || 'ls',
        hargaDefault: entry.harga,
        harga: entry.harga,
        source: 'Impor Excel',
        volume: entry.volume,
        custom: true,
        key: newId('imp'),
      };
      target.items.push(item);
      touched.add(item);
      report.added += 1;
    }
  }

  if (resetVolumes) {
    for (const cat of categories) {
      for (const item of cat.items) {
        if (!touched.has(item) && (Number(item.volume) || 0) > 0) {
          item.volume = 0;
          report.cleared += 1;
        }
      }
    }
  }

  return { state: { ...state, categories }, report };
}
