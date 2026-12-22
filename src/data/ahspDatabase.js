/**
 * Pustaka Analisa Harga Satuan Pekerjaan (AHSP) bawaan.
 *
 * Setiap analisa menyusun harga satuan sebuah pekerjaan dari sumber daya di daftar Harga Satuan
 * Dasar (HSD, `itemDatabase.js`): koefisien × harga dasar, dikelompokkan menjadi tenaga kerja,
 * bahan, dan peralatan, lalu ditambah biaya umum & keuntungan.
 *
 * Komponen ditulis `[referensi, koefisien]`. Referensi berupa kode HSD (mis. 'L.01.01' Pekerja,
 * 'M.47' Pasir Pasang) atau kunci di `AHSP_RESOURCES` untuk sumber daya turunan (mis. semen per kg
 * dari harga per sak) dan sumber daya yang belum ada di daftar HSD (harganya estimasi).
 *
 * `source`:
 *   'sni'       koefisien mengacu pada tabel SNI / AHSP PUPR bidang Cipta Karya yang umum dipakai;
 *   'estimasi'  koefisien perkiraan SR Studio untuk pekerjaan yang tidak tercakup tabel standar.
 * Pengguna tetap wajib memeriksa & menyesuaikan dengan analisa resmi daerah/instansinya.
 */

/** Sumber daya turunan / non-HSD. `factor`: harga per satuan komponen = harga HSD × factor. */
export const AHSP_RESOURCES = Object.freeze({
  PC: { code: 'M.52', kind: 'bahan', uraian: 'Semen Portland (PC)', satuan: 'kg', factor: 1 / 40, note: '1 sak = 40 kg' },
  AIR: { kind: 'bahan', uraian: 'Air kerja', satuan: 'liter', harga: 50, estimate: true },
  PLAMIR: { kind: 'bahan', uraian: 'Plamir tembok', satuan: 'kg', harga: 25000, estimate: true },
  SEKRUP_GYPSUM: { kind: 'bahan', uraian: 'Sekrup gypsum', satuan: 'buah', harga: 250, estimate: true },
  COMPOUND: { kind: 'bahan', uraian: 'Compound gypsum', satuan: 'kg', harga: 3500, estimate: true },
  CONDUIT: { kind: 'bahan', uraian: 'Pipa conduit PVC 20 mm', satuan: 'batang', harga: 12000, estimate: true },
  INBOW: { kind: 'bahan', uraian: 'Inbow dus / T-dus listrik', satuan: 'buah', harga: 4500, estimate: true },
  PAVING: { kind: 'bahan', uraian: 'Paving block tebal 6 cm', satuan: 'buah', harga: 2200, estimate: true },
});

// Komposisi tenaga kerja yang berulang.
const LABOR = {
  beton: [['L.01.01', 1.65], ['L.02.03', 0.275], ['L.03.01', 0.028], ['L.04.01', 0.083]],
  batuBelah: [['L.01.01', 1.5], ['L.02.03', 0.75], ['L.03.01', 0.075], ['L.04.01', 0.075]],
  bata: [['L.01.01', 0.3], ['L.02.03', 0.1], ['L.03.01', 0.01], ['L.04.01', 0.015]],
  plester: [['L.01.01', 0.3], ['L.02.03', 0.15], ['L.03.01', 0.015], ['L.04.01', 0.015]],
  besi: [['L.01.01', 0.007], ['L.02.05', 0.007], ['L.03.01', 0.0007], ['L.04.01', 0.0004]],
  bekisting: [['L.01.01', 0.66], ['L.02.04', 0.33], ['L.03.01', 0.033], ['L.04.01', 0.033]],
  listrik: [['L.01.01', 0.1], ['L.02.12', 0.25], ['L.03.01', 0.025], ['L.04.01', 0.008]],
};

/** Beton mutu: semen (kg), pasir beton & kerikil (m³, dari kg ÷ berat isi 1.400 / 1.350), air 215 L. */
const beton = (id, uraian, pc, pasir, kerikil) => ({
  id,
  category: 'struktur',
  uraian,
  satuan: 'm3',
  source: 'sni',
  components: [['PC', pc], ['M.42', pasir], ['M.35', kerikil], ['AIR', 215], ...LABOR.beton],
});

export const AHSP_TEMPLATES = Object.freeze([
  /* ------------------------------------------------------------ Persiapan */
  {
    id: 'persiapan.pembersihan',
    category: 'persiapan',
    uraian: 'Pembersihan lapangan dan perataan',
    satuan: 'm2',
    source: 'sni',
    components: [['L.01.01', 0.1], ['L.04.01', 0.05]],
  },
  {
    id: 'persiapan.bouwplank',
    category: 'persiapan',
    uraian: 'Pengukuran dan pemasangan bouwplank',
    satuan: "m'",
    source: 'sni',
    components: [['M.525', 0.012], ['M.85', 0.02], ['M.511', 0.007], ['L.01.01', 0.1], ['L.02.04', 0.1], ['L.03.01', 0.01], ['L.04.01', 0.005]],
  },

  /* ------------------------------------------------------------ Tanah */
  {
    id: 'tanah.galian-1m',
    category: 'tanah_pondasi',
    uraian: 'Galian tanah biasa sedalam s.d. 1 m',
    satuan: 'm3',
    source: 'sni',
    components: [['L.01.01', 0.75], ['L.04.01', 0.025]],
  },
  {
    id: 'tanah.galian-2m',
    category: 'tanah_pondasi',
    uraian: 'Galian tanah biasa sedalam s.d. 2 m',
    satuan: 'm3',
    source: 'sni',
    components: [['L.01.01', 0.9], ['L.04.01', 0.045]],
  },
  {
    id: 'tanah.urugan-kembali',
    category: 'tanah_pondasi',
    uraian: 'Urugan tanah kembali bekas galian',
    satuan: 'm3',
    source: 'sni',
    components: [['L.01.01', 0.192], ['L.04.01', 0.019]],
  },
  {
    id: 'tanah.urugan-pasir',
    category: 'tanah_pondasi',
    uraian: 'Urugan pasir dengan pemadatan',
    satuan: 'm3',
    source: 'sni',
    components: [['M.45', 1.2], ['L.01.01', 0.3], ['L.04.01', 0.01]],
  },

  /* ------------------------------------------------------------ Pondasi */
  {
    id: 'pondasi.batu-belah-1-4',
    category: 'tanah_pondasi',
    uraian: 'Pasangan pondasi batu belah 1PC : 4PP',
    satuan: 'm3',
    source: 'sni',
    components: [['M.31', 1.2], ['PC', 163], ['M.47', 0.52], ...LABOR.batuBelah],
  },
  {
    id: 'pondasi.batu-belah-1-5',
    category: 'tanah_pondasi',
    uraian: 'Pasangan pondasi batu belah 1PC : 5PP',
    satuan: 'm3',
    source: 'sni',
    components: [['M.31', 1.2], ['PC', 136], ['M.47', 0.544], ...LABOR.batuBelah],
  },
  {
    id: 'pondasi.aanstamping',
    category: 'tanah_pondasi',
    uraian: 'Pasangan batu kosong (aanstamping)',
    satuan: 'm3',
    source: 'sni',
    components: [['M.31', 1.2], ['M.45', 0.432], ['L.01.01', 0.78], ['L.02.03', 0.39], ['L.03.01', 0.039], ['L.04.01', 0.039]],
  },

  /* ------------------------------------------------------------ Beton, pembesian, bekisting */
  beton('beton.k100', "Beton mutu f'c 7,4 MPa (K-100) — lantai kerja", 247, 0.621, 0.74),
  beton('beton.k175', "Beton mutu f'c 14,5 MPa (K-175)", 326, 0.543, 0.762),
  beton('beton.k225', "Beton mutu f'c 19,3 MPa (K-225)", 371, 0.499, 0.776),
  beton('beton.k250', "Beton mutu f'c 21,7 MPa (K-250)", 384, 0.494, 0.77),
  beton('beton.k300', "Beton mutu f'c 24,9 MPa (K-300)", 413, 0.486, 0.756),
  {
    id: 'besi.polos',
    category: 'struktur',
    uraian: 'Pembesian besi beton polos (BjTP)',
    satuan: 'kg',
    source: 'sni',
    components: [['M.444', 1.05], ['M.466', 0.015], ...LABOR.besi],
  },
  {
    id: 'besi.ulir',
    category: 'struktur',
    uraian: 'Pembesian besi beton ulir (BjTS)',
    satuan: 'kg',
    source: 'sni',
    components: [['M.445', 1.05], ['M.466', 0.015], ...LABOR.besi],
  },
  {
    id: 'bekisting.sloof',
    category: 'struktur',
    uraian: 'Bekisting sloof',
    satuan: 'm2',
    source: 'sni',
    components: [['M.525', 0.045], ['M.85', 0.3], ['M.115', 0.1], ['L.01.01', 0.52], ['L.02.04', 0.26], ['L.03.01', 0.026], ['L.04.01', 0.026]],
  },
  {
    id: 'bekisting.kolom',
    category: 'struktur',
    uraian: 'Bekisting kolom',
    satuan: 'm2',
    source: 'sni',
    components: [['M.525', 0.04], ['M.85', 0.4], ['M.115', 0.2], ['M.511', 0.015], ['M.533', 0.35], ['M.28', 2], ...LABOR.bekisting],
  },
  {
    id: 'bekisting.balok',
    category: 'struktur',
    uraian: 'Bekisting balok',
    satuan: 'm2',
    source: 'sni',
    components: [['M.525', 0.04], ['M.85', 0.4], ['M.115', 0.2], ['M.511', 0.018], ['M.533', 0.35], ['M.28', 2], ...LABOR.bekisting],
  },
  {
    id: 'bekisting.plat',
    category: 'struktur',
    uraian: 'Bekisting plat lantai',
    satuan: 'm2',
    source: 'sni',
    components: [['M.525', 0.04], ['M.85', 0.4], ['M.115', 0.2], ['M.511', 0.015], ['M.533', 0.35], ['M.28', 6], ...LABOR.bekisting],
  },

  /* ------------------------------------------------------------ Dinding & plesteran */
  {
    id: 'dinding.bata-1-4',
    category: 'dinding',
    uraian: 'Pasangan dinding bata merah ½ batu 1PC : 4PP',
    satuan: 'm2',
    source: 'sni',
    components: [['M.59', 70], ['PC', 11.5], ['M.47', 0.043], ...LABOR.bata],
  },
  {
    id: 'dinding.bata-1-5',
    category: 'dinding',
    uraian: 'Pasangan dinding bata merah ½ batu 1PC : 5PP',
    satuan: 'm2',
    source: 'sni',
    components: [['M.59', 70], ['PC', 9.68], ['M.47', 0.045], ...LABOR.bata],
  },
  {
    id: 'dinding.bata-1-2',
    category: 'dinding',
    uraian: 'Pasangan dinding bata merah ½ batu 1PC : 2PP (kedap air)',
    satuan: 'm2',
    source: 'sni',
    components: [['M.59', 70], ['PC', 18.95], ['M.47', 0.038], ...LABOR.bata],
  },
  {
    id: 'dinding.bata-ringan-10',
    category: 'dinding',
    uraian: 'Pasangan dinding bata ringan tebal 10 cm',
    satuan: 'm2',
    source: 'estimasi',
    components: [['M.63', 8.33], ['M.120', 4], ['L.01.01', 0.2], ['L.02.03', 0.1], ['L.03.01', 0.01], ['L.04.01', 0.01]],
  },
  {
    id: 'plester.1-4',
    category: 'dinding',
    uraian: 'Plesteran 1PC : 4PP tebal 15 mm',
    satuan: 'm2',
    source: 'sni',
    components: [['PC', 6.24], ['M.47', 0.024], ...LABOR.plester],
  },
  {
    id: 'plester.1-5',
    category: 'dinding',
    uraian: 'Plesteran 1PC : 5PP tebal 15 mm',
    satuan: 'm2',
    source: 'sni',
    components: [['PC', 5.184], ['M.47', 0.026], ...LABOR.plester],
  },
  {
    id: 'plester.1-2',
    category: 'dinding',
    uraian: 'Plesteran 1PC : 2PP tebal 15 mm (kedap air)',
    satuan: 'm2',
    source: 'sni',
    components: [['PC', 10.224], ['M.47', 0.02], ...LABOR.plester],
  },
  {
    id: 'plester.acian',
    category: 'dinding',
    uraian: 'Acian semen',
    satuan: 'm2',
    source: 'sni',
    components: [['PC', 3.25], ['L.01.01', 0.2], ['L.02.03', 0.1], ['L.03.01', 0.01], ['L.04.01', 0.01]],
  },

  /* ------------------------------------------------------------ Lantai & keramik */
  {
    id: 'lantai.keramik-30',
    category: 'lantai',
    uraian: 'Pasang lantai keramik 30 × 30 cm',
    satuan: 'm2',
    source: 'sni',
    components: [['M.217', 11.87], ['PC', 10], ['M.47', 0.045], ['M.55', 1.5], ['L.01.01', 0.7], ['L.02.03', 0.35], ['L.03.01', 0.035], ['L.04.01', 0.035]],
  },
  {
    id: 'lantai.keramik-40',
    category: 'lantai',
    uraian: 'Pasang lantai keramik 40 × 40 cm',
    satuan: 'm2',
    source: 'sni',
    components: [['M.218', 6.63], ['PC', 10], ['M.47', 0.045], ['M.55', 1.3], ['L.01.01', 0.62], ['L.02.03', 0.31], ['L.03.01', 0.031], ['L.04.01', 0.031]],
  },
  {
    id: 'lantai.keramik-dinding-20',
    category: 'lantai',
    uraian: 'Pasang dinding keramik 20 × 20 cm',
    satuan: 'm2',
    source: 'sni',
    components: [['M.216', 26.25], ['PC', 9.3], ['M.47', 0.018], ['M.55', 1.94], ['L.01.01', 0.9], ['L.02.03', 0.45], ['L.03.01', 0.045], ['L.04.01', 0.045]],
  },

  /* ------------------------------------------------------------ Plafon, cat, atap */
  {
    id: 'plafon.gypsum-hollow',
    category: 'plafond',
    uraian: 'Plafon gypsum 9 mm rangka hollow galvanis',
    satuan: 'm2',
    source: 'estimasi',
    components: [['M.539', 0.364], ['M.132', 1.1], ['SEKRUP_GYPSUM', 25], ['COMPOUND', 0.25], ['L.01.01', 0.15], ['L.02.04', 0.25], ['L.03.01', 0.025], ['L.04.01', 0.01]],
  },
  {
    id: 'cat.tembok-baru',
    category: 'finishing',
    uraian: 'Pengecatan tembok baru (plamir, 1 lapis cat dasar, 2 lapis cat penutup)',
    satuan: 'm2',
    source: 'sni',
    components: [['PLAMIR', 0.1], ['M.70', 0.1], ['M.74', 0.26], ['L.01.01', 0.02], ['L.02.08', 0.063], ['L.03.01', 0.0063], ['L.04.01', 0.0025]],
  },
  {
    id: 'atap.genteng-beton',
    category: 'atap',
    uraian: 'Pasang penutup atap genteng beton',
    satuan: 'm2',
    source: 'estimasi',
    components: [['M.195', 11], ['M.104', 0.08], ['L.01.01', 0.15], ['L.02.04', 0.08], ['L.03.01', 0.008], ['L.04.01', 0.0075]],
  },

  /* ------------------------------------------------------------ MEP & lain-lain */
  {
    id: 'listrik.titik-lampu',
    category: 'mep',
    uraian: 'Instalasi titik lampu (kabel NYM 2×1,5 mm², lampu LED 10 W)',
    satuan: 'titik',
    source: 'estimasi',
    components: [['M.782', 8], ['CONDUIT', 2], ['INBOW', 2], ['M.697', 1], ['M.726', 1], ...LABOR.listrik],
  },
  {
    id: 'listrik.titik-stop-kontak',
    category: 'mep',
    uraian: 'Instalasi titik stop kontak (kabel NYM 3×2,5 mm²)',
    satuan: 'titik',
    source: 'estimasi',
    components: [['M.788', 8], ['CONDUIT', 2], ['INBOW', 1], ['M.890', 1], ...LABOR.listrik],
  },
  {
    id: 'lain.paving-6',
    category: 'lain_lain',
    uraian: 'Pasang paving block tebal 6 cm',
    satuan: 'm2',
    source: 'estimasi',
    components: [['PAVING', 44], ['M.47', 0.05], ['L.01.01', 0.2], ['L.02.03', 0.1], ['L.03.01', 0.01], ['L.04.01', 0.01]],
  },
]);
