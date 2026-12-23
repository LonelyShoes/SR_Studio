/**
 * Pustaka Analisa Harga Satuan Pekerjaan (AHSP) bawaan.
 *
 * Setiap analisa menyusun harga satuan sebuah pekerjaan dari sumber daya di daftar Harga Satuan
 * Dasar (HSD, `itemDatabase.js`): koefisien × harga dasar, dikelompokkan menjadi tenaga kerja,
 * bahan, dan peralatan, lalu ditambah biaya umum & keuntungan.
 *
 * Komponen ditulis `[referensi, koefisien]`. Referensi berupa kode HSD (mis. 'L.01.01' Pekerja,
 * 'M.47' Pasir Pasang) atau kunci di `AHSP_RESOURCES` untuk sumber daya turunan (mis. semen per kg
 * dari harga per sak) dan sumber daya yang belum ada di daftar HSD (harganya perkiraan).
 *
 * Asal koefisien (diverifikasi 2026-12-23 terhadap dokumen resmi, lihat `AHSP_REFERENCES`):
 *   source 'sni'       tabel resmi; `ref: { doc, code }` menyebut dokumen & kode tabelnya. Koefisien template SAMA
 *                      dengan tabel (uji `ahspDatabase.test.js`); `official` menyimpan angka asli bila satuannya
 *                      dikonversi (bahan beton dalam kg → m³).
 *                      `legacy: true` = tabel lama yang sudah digantikan (seri K, SNI 7394:2008), dipertahankan untuk
 *                      kesinambungan RAB lama; `successor` = padanan resmi terdekat.
 *   source 'estimasi'  pekerjaan yang tidak tercakup tabel resmi; koefisien perkiraan SR Studio.
 * (`source` tetap 'sni' — bukan nilai baru — karena perangkat ≤4.22 menormalkan nilai tak dikenal menjadi 'custom'.)
 * Pengguna tetap wajib menyesuaikan dengan analisa resmi daerah/instansinya.
 */

/** Dokumen rujukan koefisien. */
export const AHSP_REFERENCES = Object.freeze({
  se47: {
    short: 'SE 47/2026',
    badge: 'SE 47/2026',
    title: 'SE Dirjen Bina Konstruksi No. 47/SE/Dk/2026, Lampiran VI — AHSP Bidang Cipta Karya',
    issued: '2026-02-20',
  },
  permen8: {
    short: 'Permen PUPR 8/2023',
    badge: 'Permen 8/2023',
    title: 'Permen PUPR No. 8 Tahun 2023, Lampiran — AHSP Bagian Umum',
    issued: '2023-08-28',
  },
  sni2008: {
    short: 'SNI 7394:2008',
    badge: 'SNI 2008 · lama',
    title: 'SNI 7394:2008 — Tata cara perhitungan harga satuan pekerjaan beton (sudah digantikan)',
    issued: '2008',
    legacy: true,
  },
});

/** Sumber daya turunan / non-HSD. `factor`: harga per satuan komponen = harga HSD × factor. */
export const AHSP_RESOURCES = Object.freeze({
  PC: { code: 'M.52', kind: 'bahan', uraian: 'Semen Portland (PC)', satuan: 'kg', factor: 1 / 40, note: '1 sak = 40 kg' },
  AIR: { kind: 'bahan', uraian: 'Air kerja', satuan: 'liter', harga: 50, estimate: true },
  PLAMIR: { kind: 'bahan', uraian: 'Plamir tembok', satuan: 'kg', harga: 25000, estimate: true },
  SEKRUP_GYPSUM: { kind: 'bahan', uraian: 'Sekrup gypsum', satuan: 'buah', harga: 250, estimate: true },
  COMPOUND: { kind: 'bahan', uraian: 'Compound gypsum', satuan: 'kg', harga: 3500, estimate: true },
  CONDUIT: { kind: 'bahan', uraian: 'Pipa conduit PVC 20 mm', satuan: 'batang', harga: 12000, estimate: true },
  INBOW: { kind: 'bahan', uraian: 'T-dus / inbow dus listrik', satuan: 'buah', harga: 4500, estimate: true },
  PAVING: { kind: 'bahan', uraian: 'Paving block tebal 6 cm', satuan: 'buah', harga: 2200, estimate: true },
  // Ditambahkan untuk tabel resmi 2026 (tidak ada di daftar HSD bawaan → harga perkiraan, koefisien resmi).
  SEKRUP_KG: { kind: 'bahan', uraian: 'Paku sekrup gypsum', satuan: 'kg', harga: 40000, estimate: true },
  CONDUIT_M: { kind: 'bahan', uraian: 'Conduit 20 mm', satuan: 'm', harga: 4000, estimate: true },
  SOCKET_CONDUIT: { kind: 'bahan', uraian: 'Socket conduit 20 mm', satuan: 'buah', harga: 1000, estimate: true },
  KLEM: { kind: 'bahan', uraian: 'Klem conduit 20 mm', satuan: 'buah', harga: 500, estimate: true },
  FISCHER: { kind: 'bahan', uraian: 'Fischer S6 + sekrup', satuan: 'buah', harga: 300, estimate: true },
  FLEX_CONDUIT: { kind: 'bahan', uraian: 'Flexible conduit 20 mm', satuan: 'm', harga: 5000, estimate: true },
  ELBOW: { kind: 'bahan', uraian: 'Elbow conduit 20 mm', satuan: 'buah', harga: 1500, estimate: true },
  ISOLASI: { kind: 'bahan', uraian: 'Isolasi listrik', satuan: 'm', harga: 500, estimate: true },
  LASDOP: { kind: 'bahan', uraian: 'Lasdop', satuan: 'buah', harga: 1000, estimate: true },
  WATERPASS: { kind: 'alat', uraian: 'Waterpass', satuan: 'hari', harga: 50000, estimate: true },
  CUTTER_BAJA: { kind: 'alat', uraian: 'Cutter baja beton', satuan: 'hari', harga: 150000, estimate: true },
  BENDER_BAJA: { kind: 'alat', uraian: 'Bender baja beton', satuan: 'hari', harga: 150000, estimate: true },
});

const labor = (pekerja, tukangCode, tukang, kepala, mandor) =>
  [['L.01.01', pekerja], [tukangCode, tukang], ...(kepala ? [['L.03.01', kepala]] : []), ['L.04.01', mandor]];

// Komposisi tenaga kerja resmi yang berulang (SE 47/2026 Lamp. VI).
const LABOR = {
  betonManual: labor(1.65, 'L.02.03', 0.275, 0.028, 0.009),
  pasangan: labor(0.2, 'L.02.03', 0.1, 0.01, 0.0033),
  bekisting: labor(0.66, 'L.02.04', 0.33, 0.033, 0.011),
  // SNI 7394:2008 — hanya untuk seri beton K lama.
  betonSni2008: labor(1.65, 'L.02.03', 0.275, 0.028, 0.083),
};

/** Konversi bahan beton resmi (kg) ke satuan beli (m³) sesuai catatan tabel AHSP beton manual. */
// Catatan tabel: "Bobot isi pasir 1.400 kg/m³, bulking factor pasir 20%; bobot isi kerikil 1.350 kg/m³".
export const BULK_DENSITY = Object.freeze({ pasir: 1400, kerikil: 1350, bulking: 1.2 });
export const pasirKgToM3 = (kg) => Math.round(((kg / BULK_DENSITY.pasir) * BULK_DENSITY.bulking) * 10000) / 10000;
export const kerikilKgToM3 = (kg) => Math.round((kg / BULK_DENSITY.kerikil) * 10000) / 10000;
const thousands = (value) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Beton manual resmi (SE 47/2026 2.2.1.4.x). Tabel menulis pasir & kerikil dalam kg; daftar harga menjualnya per m³,
 * jadi koefisiennya dikonversi memakai catatan tabel dan angka aslinya ditulis di catatan komponen.
 */
const betonFc = (id, code, mutu, label, { pc, pasir, kerikil, air }) => ({
  id,
  category: 'struktur',
  uraian: `Beton mutu f'c ${mutu} MPa${label}, slump 100 ± 25 mm — manual`,
  satuan: 'm3',
  source: 'sni',
  ref: { doc: 'se47', code },
  note: 'Pasir & kerikil dikonversi dari kg (angka tabel) ke m³ memakai catatan tabel: bobot isi pasir 1.400 kg/m³ + bulking 20%, kerikil 1.350 kg/m³.',
  official: { pc, pasir, kerikil, air },
  components: [
    ['PC', pc],
    ['M.42', pasirKgToM3(pasir), `${thousands(pasir)} kg ÷ 1.400 × 1,2`],
    ['M.35', kerikilKgToM3(kerikil), `${thousands(kerikil)} kg ÷ 1.350`],
    ['AIR', air],
    ...LABOR.betonManual,
  ],
});

/** Beton SNI 7394:2008 (seri K, lama): semen (kg), pasir & kerikil (m³ dari kg ÷ 1.400 / 1.350), air 215 L. */
const betonK = (id, uraian, pc, pasir, kerikil, successor) => ({
  id,
  category: 'struktur',
  uraian,
  satuan: 'm3',
  source: 'sni',
  ref: { doc: 'sni2008', code: '' },
  legacy: true,
  successor,
  components: [['PC', pc], ['M.42', pasir], ['M.35', kerikil], ['AIR', 215], ...LABOR.betonSni2008],
});

export const AHSP_TEMPLATES = Object.freeze([
  /* ------------------------------------------------------------ Persiapan (Permen PUPR 8/2023) */
  {
    id: 'persiapan.pembersihan',
    category: 'persiapan',
    uraian: 'Pembersihan dan pengupasan permukaan tanah (s.d. tanaman Ø 2 cm)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'permen8', code: 'U.3.1.a' },
    components: [['L.01.01', 0.1], ['L.04.01', 0.005]],
  },
  {
    id: 'persiapan.bouwplank',
    category: 'persiapan',
    uraian: 'Pengukuran dan pemasangan bouwplank',
    satuan: "m'",
    source: 'sni',
    ref: { doc: 'permen8', code: 'U.1.2.1.d' },
    note: 'Kaso 5/7 = HSD kayu kaso kelas II; papan 3/20 = HSD papan cor.',
    components: [['M.511', 0.013], ['M.525', 0.007], ['M.85', 0.02], ...labor(0.012, 'L.02.04', 0.006, 0.0006, 0.0012), ['WATERPASS', 0.006]],
  },

  /* ------------------------------------------------------------ Tanah (Permen PUPR 8/2023, cara manual, ≤ 200 m³) */
  {
    id: 'tanah.galian-1m',
    category: 'tanah_pondasi',
    uraian: 'Galian tanah biasa sedalam s.d. 1 m',
    satuan: 'm3',
    source: 'sni',
    ref: { doc: 'permen8', code: 'U.3.4.1.a.1' },
    components: [['L.01.01', 0.75], ['L.04.01', 0.038]],
  },
  {
    id: 'tanah.galian-2m',
    category: 'tanah_pondasi',
    uraian: 'Galian tanah biasa sedalam > 1 m s.d. 2 m',
    satuan: 'm3',
    source: 'sni',
    ref: { doc: 'permen8', code: 'U.3.4.1.a.4' },
    components: [['L.01.01', 0.9], ['L.04.01', 0.045]],
  },
  {
    id: 'tanah.urugan-kembali',
    category: 'tanah_pondasi',
    uraian: 'Urugan kembali galian tanah (tanpa pemadatan)',
    satuan: 'm3',
    source: 'sni',
    ref: { doc: 'permen8', code: 'U.3.5.1.a' },
    components: [['L.01.01', 0.5], ['L.04.01', 0.025]],
  },
  {
    id: 'tanah.urugan-pasir',
    category: 'tanah_pondasi',
    uraian: 'Timbunan pasir urug (tanpa pemadatan)',
    satuan: 'm3',
    source: 'sni',
    ref: { doc: 'permen8', code: 'U.3.5.1.b' },
    components: [['M.45', 1.2], ['L.01.01', 0.3], ['L.04.01', 0.015]],
  },

  /* ------------------------------------------------------------ Pondasi (SE 47/2026) */
  {
    id: 'pondasi.batu-belah-1-4',
    category: 'tanah_pondasi',
    uraian: 'Pasangan pondasi batu belah mortar tipe N (setara 1PC : 4PP) — manual',
    satuan: 'm3',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.2.1.6' },
    components: [['M.31', 1.2], ['PC', 163], ['M.47', 0.52], ...labor(1.5, 'L.02.03', 0.5, 0, 0.15)],
  },
  {
    id: 'pondasi.batu-belah-1-5',
    category: 'tanah_pondasi',
    uraian: 'Pasangan pondasi batu belah mortar tipe O (setara 1PC : 5PP) — manual',
    satuan: 'm3',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.2.1.8' },
    components: [['M.31', 1.2], ['PC', 135], ['M.47', 0.544], ...labor(1.5, 'L.02.03', 0.5, 0, 0.15)],
  },
  {
    id: 'pondasi.aanstamping',
    category: 'tanah_pondasi',
    uraian: 'Pasangan batu kosong (aanstamping) untuk pondasi',
    satuan: 'm3',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.2.1.1' },
    components: [['M.31', 1.2], ['M.45', 0.432], ...labor(0.78, 'L.02.03', 0.39, 0.039, 0.013)],
  },

  /* ------------------------------------------------------------ Beton manual resmi (SE 47/2026 2.2.1.4.x) */
  betonFc('beton.fc7_5', '2.2.1.4.1', '7,5', ' (lantai kerja)', { pc: 250, pasir: 888, kerikil: 1009, air: 202 }),
  betonFc('beton.fc10', '2.2.1.4.2', '10', '', { pc: 267, pasir: 871, kerikil: 1009, air: 202 }),
  betonFc('beton.fc15', '2.2.1.4.3', '15', '', { pc: 306, pasir: 832, kerikil: 1009, air: 202 }),
  betonFc('beton.fc17', '2.2.1.4.4', '17', '', { pc: 322, pasir: 817, kerikil: 1009, air: 202 }),
  betonFc('beton.fc20', '2.2.1.4.5', '20', '', { pc: 348, pasir: 790, kerikil: 1009, air: 202 }),
  betonFc('beton.fc21', '2.2.1.4.6', '21', '', { pc: 368, pasir: 770, kerikil: 1009, air: 202 }),

  /* ------------------------------------------------------------ Beton seri K (SNI 7394:2008 — lama) */
  betonK('beton.k100', "Beton mutu f'c 7,4 MPa (K-100) — lantai kerja · SNI 2008", 247, 0.621, 0.74, 'beton.fc7_5'),
  betonK('beton.k175', "Beton mutu f'c 14,5 MPa (K-175) · SNI 2008", 326, 0.543, 0.762, 'beton.fc15'),
  betonK('beton.k225', "Beton mutu f'c 19,3 MPa (K-225) · SNI 2008", 371, 0.499, 0.776, 'beton.fc20'),
  betonK('beton.k250', "Beton mutu f'c 21,7 MPa (K-250) · SNI 2008", 384, 0.494, 0.77, 'beton.fc21'),
  betonK('beton.k300', "Beton mutu f'c 24,9 MPa (K-300) · SNI 2008", 413, 0.486, 0.756, null),

  /* ------------------------------------------------------------ Pembesian (SE 47/2026 2.2.1.1.x) */
  {
    id: 'besi.polos',
    category: 'struktur',
    uraian: 'Pembesian kolom, balok, ring balk, sloof — Ø < 12 mm (BjTP), manual',
    satuan: 'kg',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.1.1.3' },
    components: [['M.444', 1.05], ['M.466', 0.028], ...labor(0.016, 'L.02.05', 0.016, 0.0016, 0.0016)],
  },
  {
    id: 'besi.ulir',
    category: 'struktur',
    uraian: 'Pembesian kolom, balok, ring balk, sloof — besi ulir (BjTS) Ø ≥ 12 mm, semi mekanis',
    satuan: 'kg',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.1.1.4.a' },
    components: [['M.445', 1.05], ['M.466', 0.028], ...labor(0.0016, 'L.02.05', 0.0008, 0.00008, 0.00016), ['CUTTER_BAJA', 0.0004], ['BENDER_BAJA', 0.0004]],
  },
  {
    id: 'besi.pelat',
    category: 'struktur',
    uraian: 'Pembesian pelat (slab) — Ø < 12 mm (BjTP), manual',
    satuan: 'kg',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.1.1.1' },
    components: [['M.444', 1.02], ['M.466', 0.015], ...labor(0.007, 'L.02.05', 0.007, 0.0007, 0.0007)],
  },

  /* ------------------------------------------------------------ Bekisting 3 kali pakai (SE 47/2026 2.2.1.3.x) */
  {
    id: 'bekisting.sloof',
    category: 'struktur',
    uraian: 'Bekisting sloof (3 kali pakai)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.1.3.2' },
    components: [['M.525', 0.018], ['M.85', 0.3], ['M.115', 0.1], ...labor(0.52, 'L.02.04', 0.26, 0.026, 0.009)],
  },
  {
    id: 'bekisting.kolom',
    category: 'struktur',
    uraian: 'Bekisting kolom (3 kali pakai)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.1.3.3' },
    components: [['M.85', 0.4], ['M.115', 0.2], ['M.511', 0.00465], ['M.533', 0.12705], ['M.28', 0.65], ...LABOR.bekisting],
  },
  {
    id: 'bekisting.balok',
    category: 'struktur',
    uraian: 'Bekisting balok (3 kali pakai)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.1.3.4' },
    components: [['M.85', 0.4], ['M.115', 0.2], ['M.511', 0.00558], ['M.533', 0.12705], ['M.28', 0.65], ...LABOR.bekisting],
  },
  {
    id: 'bekisting.plat',
    category: 'struktur',
    uraian: 'Bekisting pelat lantai (3 kali pakai)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '2.2.1.3.5' },
    components: [['M.85', 0.4], ['M.115', 0.2], ['M.511', 0.00465], ['M.533', 0.127], ['M.28', 1.95], ...LABOR.bekisting],
  },

  /* ------------------------------------------------------------ Dinding (SE 47/2026 3.6.x) */
  {
    id: 'dinding.bata-1-4',
    category: 'dinding',
    uraian: 'Pasangan dinding bata merah ½ batu, mortar tipe N (setara 1PC : 4PP)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.6.1.8' },
    components: [['M.59', 71.91], ['PC', 11.5], ['M.47', 0.043], ...LABOR.pasangan],
  },
  {
    id: 'dinding.bata-1-5',
    category: 'dinding',
    uraian: 'Pasangan dinding bata merah ½ batu, mortar tipe O (setara 1PC : 5PP)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.6.1.9' },
    components: [['M.59', 71.91], ['PC', 9.68], ['M.47', 0.045], ...LABOR.pasangan],
  },
  {
    id: 'dinding.bata-1-2',
    category: 'dinding',
    uraian: 'Pasangan dinding bata merah ½ batu, mortar tipe M (setara 1PC : 2PP, kedap air)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.6.1.6' },
    components: [['M.59', 71.91], ['PC', 18.95], ['M.47', 0.038], ...LABOR.pasangan],
  },
  {
    id: 'dinding.bata-ringan-10',
    category: 'dinding',
    uraian: 'Pasangan dinding bata ringan tebal 10 cm dengan mortar siap pakai',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.6.4.2' },
    components: [['M.63', 8.75], ['M.120', 3.429], ...labor(0.1667, 'L.02.03', 0.0833, 0.0083, 0.0028)],
  },
  {
    id: 'plester.1-4',
    category: 'dinding',
    uraian: 'Plesteran 1PC : 4PP tebal 15 mm',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.7.4' },
    components: [['PC', 6.24], ['M.47', 0.024], ...LABOR.pasangan],
  },
  {
    id: 'plester.1-5',
    category: 'dinding',
    uraian: 'Plesteran 1PC : 5PP tebal 15 mm',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.7.5' },
    components: [['PC', 5.184], ['M.47', 0.026], ...LABOR.pasangan],
  },
  {
    id: 'plester.1-2',
    category: 'dinding',
    uraian: 'Plesteran 1PC : 2PP tebal 15 mm (kedap air)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.7.2' },
    components: [['PC', 10.224], ['M.47', 0.02], ...LABOR.pasangan],
  },
  {
    id: 'plester.acian',
    category: 'dinding',
    uraian: 'Acian',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.7.8' },
    components: [['PC', 3.25], ...LABOR.pasangan],
  },

  /* ------------------------------------------------------------ Lantai & keramik (SE 47/2026 3.9.8.x, 3.10.1.4) */
  {
    id: 'lantai.keramik-30',
    category: 'lantai',
    uraian: 'Pasang lantai keramik 30 × 30 cm, spesi 1PC : 2PP',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.9.8.4' },
    components: [['M.217', 11.667], ['PC', 13.632], ['M.55', 1.5], ['M.47', 0.027], ...labor(0.1429, 'L.16.01', 0.0714, 0.0071, 0.0024)],
  },
  {
    id: 'lantai.keramik-40',
    category: 'lantai',
    uraian: 'Pasang lantai keramik 40 × 40 cm, spesi 1PC : 2PP',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.9.8.6' },
    components: [['M.218', 6.563], ['PC', 13.632], ['M.55', 1.5], ['M.47', 0.027], ...labor(0.1538, 'L.16.01', 0.0769, 0.0077, 0.0026)],
  },
  {
    id: 'lantai.keramik-dinding-20',
    category: 'lantai',
    uraian: 'Pasang dinding keramik 20 × 20 cm, spesi 1PC : 2PP',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.10.1.4' },
    components: [['M.216', 26], ['PC', 9.3], ['M.47', 0.018], ['M.55', 1.94], ...labor(0.4, 'L.16.01', 0.2, 0.02, 0.007)],
  },

  /* ------------------------------------------------------------ Plafon, cat, atap (SE 47/2026) */
  {
    id: 'plafon.gypsum-hollow',
    category: 'plafond',
    uraian: 'Plafon papan gypsum 9 mm + rangka hollow galvanis 40.40 modul 60 × 60 cm',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.5.2.1 + 3.5.3.1' },
    note: 'Gabungan dua tabel resmi: pemasangan papan gypsum (3.5.2.1) dan rangka hollow (3.5.3.1).',
    components: [
      ['M.539', 0.364],
      ['SEKRUP_KG', 0.11],
      ['M.133', 4],
      ['M.472', 0.05],
      ['L.01.01', 0.45],
      ['L.02.04', 0.05],
      ['L.02.05', 0.35],
      ['L.03.01', 0.04],
      ['L.04.01', 0.0134],
    ],
  },
  {
    id: 'cat.tembok-baru',
    category: 'finishing',
    uraian: 'Pengecatan tembok baru interior (1 lapis cat dasar, 2 lapis cat penutup)',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.8.10.1' },
    components: [['M.70', 0.1], ['M.74', 0.26], ...labor(0.0667, 'L.02.08', 0.0667, 0.0067, 0.0022)],
  },
  {
    id: 'atap.genteng-beton',
    category: 'atap',
    uraian: 'Pasang penutup atap genteng beton',
    satuan: 'm2',
    source: 'sni',
    ref: { doc: 'se47', code: '3.1.1.4' },
    components: [['M.195', 11], ['M.85', 0.03], ...labor(0.2, 'L.02.04', 0.1, 0.01, 0.0033)],
  },

  /* ------------------------------------------------------------ Listrik (SE 47/2026 5.x) & lain-lain */
  {
    id: 'listrik.titik-lampu',
    category: 'mep',
    uraian: 'Instalasi 1 titik lampu (kabel NYM 3×2,5 mm², conduit 20 mm) — tanpa armatur & lampu',
    satuan: 'titik',
    source: 'sni',
    ref: { doc: 'se47', code: '5.3.1.1' },
    note: 'Armatur/lampu dihitung sebagai item terpisah.',
    components: [
      ['M.788', 8.8],
      ['CONDUIT_M', 8.8],
      ['INBOW', 1],
      ['SOCKET_CONDUIT', 5],
      ['KLEM', 10],
      ['FISCHER', 15],
      ['FLEX_CONDUIT', 1],
      ['ELBOW', 4],
      ['ISOLASI', 0.5],
      ['LASDOP', 4],
      ...labor(0.19, 'L.02.12', 0.318, 0.032, 0.011),
    ],
  },
  {
    id: 'listrik.titik-stop-kontak',
    category: 'mep',
    uraian: 'Instalasi 1 titik stop kontak (kabel NYM 3×2,5 mm², conduit 20 mm) — tanpa unit stop kontak',
    satuan: 'titik',
    source: 'sni',
    ref: { doc: 'se47', code: '5.1.5.13' },
    note: 'Unit stop kontak dihitung sebagai item terpisah.',
    components: [
      ['M.788', 14.3],
      ['CONDUIT_M', 14.3],
      ['INBOW', 1],
      ['SOCKET_CONDUIT', 8],
      ['KLEM', 8],
      ['FISCHER', 12],
      ['ELBOW', 4],
      ['ISOLASI', 0.5],
      ['LASDOP', 4],
      ...labor(0.205, 'L.02.12', 0.342, 0.034, 0.011),
    ],
  },
  {
    id: 'lain.paving-6',
    category: 'lain_lain',
    uraian: 'Pasang paving block tebal 6 cm',
    satuan: 'm2',
    source: 'estimasi',
    note: 'Tidak tercakup AHSP Cipta Karya 2026 (hanya pembongkaran paving) — koefisien perkiraan.',
    components: [['PAVING', 44], ['M.47', 0.05], ['L.01.01', 0.2], ['L.02.03', 0.1], ['L.03.01', 0.01], ['L.04.01', 0.01]],
  },
]);
