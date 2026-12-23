import { describe, expect, it } from 'vitest';
import { AHSP_REFERENCES, AHSP_RESOURCES, AHSP_TEMPLATES, kerikilKgToM3, pasirKgToM3 } from './ahspDatabase.js';
import { AHSP_PREVIOUS } from './ahspPrevious.js';
import { ITEM_DATABASE } from './itemDatabase.js';

/*
 * Verifikasi pustaka AHSP terhadap tabel resmi — disalin ULANG langsung dari dokumen (pembukuan ganda), bukan dari
 * ahspDatabase.js, sehingga perubahan koefisien yang tidak disengaja langsung gagal di sini.
 *
 *   se47    SE DJBK No. 47/SE/Dk/2026 Lampiran VI (AHSP Bidang Cipta Karya)
 *   permen8 Permen PUPR No. 8/2023 Lampiran (AHSP Bagian Umum)
 *
 * Pemetaan nama tabel → kode HSD: Pekerja L.01.01, Kepala tukang L.03.01, Mandor L.04.01, Tukang batu/tembok L.02.03,
 * Tukang kayu L.02.04, Tukang besi L.02.05, Tukang cat L.02.08, Tukang listrik L.02.12, Tukang (keramik) L.16.01.
 */
const LAB = (pekerja, tukang, tukangKoef, kepala, mandor) => ({
  'L.01.01': pekerja,
  [tukang]: tukangKoef,
  ...(kepala ? { 'L.03.01': kepala } : {}),
  'L.04.01': mandor,
});

const OFFICIAL = {
  'persiapan.pembersihan': ['permen8', 'U.3.1.a', { 'L.01.01': 0.1, 'L.04.01': 0.005 }],
  'persiapan.bouwplank': [
    'permen8',
    'U.1.2.1.d',
    { ...LAB(0.012, 'L.02.04', 0.006, 0.0006, 0.0012), 'M.511': 0.013, 'M.525': 0.007, 'M.85': 0.02, WATERPASS: 0.006 },
  ],
  'tanah.galian-1m': ['permen8', 'U.3.4.1.a.1', { 'L.01.01': 0.75, 'L.04.01': 0.038 }],
  'tanah.galian-2m': ['permen8', 'U.3.4.1.a.4', { 'L.01.01': 0.9, 'L.04.01': 0.045 }],
  'tanah.urugan-kembali': ['permen8', 'U.3.5.1.a', { 'L.01.01': 0.5, 'L.04.01': 0.025 }],
  'tanah.urugan-pasir': ['permen8', 'U.3.5.1.b', { 'L.01.01': 0.3, 'L.04.01': 0.015, 'M.45': 1.2 }],
  'pondasi.aanstamping': ['se47', '2.2.2.1.1', { ...LAB(0.78, 'L.02.03', 0.39, 0.039, 0.013), 'M.31': 1.2, 'M.45': 0.432 }],
  'pondasi.batu-belah-1-4': ['se47', '2.2.2.1.6', { ...LAB(1.5, 'L.02.03', 0.5, 0, 0.15), 'M.31': 1.2, PC: 163, 'M.47': 0.52 }],
  'pondasi.batu-belah-1-5': ['se47', '2.2.2.1.8', { ...LAB(1.5, 'L.02.03', 0.5, 0, 0.15), 'M.31': 1.2, PC: 135, 'M.47': 0.544 }],
  'besi.pelat': ['se47', '2.2.1.1.1', { ...LAB(0.007, 'L.02.05', 0.007, 0.0007, 0.0007), 'M.444': 1.02, 'M.466': 0.015 }],
  'besi.polos': ['se47', '2.2.1.1.3', { ...LAB(0.016, 'L.02.05', 0.016, 0.0016, 0.0016), 'M.444': 1.05, 'M.466': 0.028 }],
  'besi.ulir': [
    'se47',
    '2.2.1.1.4.a',
    { ...LAB(0.0016, 'L.02.05', 0.0008, 0.00008, 0.00016), 'M.445': 1.05, 'M.466': 0.028, CUTTER_BAJA: 0.0004, BENDER_BAJA: 0.0004 },
  ],
  'bekisting.sloof': ['se47', '2.2.1.3.2', { ...LAB(0.52, 'L.02.04', 0.26, 0.026, 0.009), 'M.525': 0.018, 'M.85': 0.3, 'M.115': 0.1 }],
  'bekisting.kolom': [
    'se47',
    '2.2.1.3.3',
    { ...LAB(0.66, 'L.02.04', 0.33, 0.033, 0.011), 'M.85': 0.4, 'M.115': 0.2, 'M.511': 0.00465, 'M.533': 0.12705, 'M.28': 0.65 },
  ],
  'bekisting.balok': [
    'se47',
    '2.2.1.3.4',
    { ...LAB(0.66, 'L.02.04', 0.33, 0.033, 0.011), 'M.85': 0.4, 'M.115': 0.2, 'M.511': 0.00558, 'M.533': 0.12705, 'M.28': 0.65 },
  ],
  'bekisting.plat': [
    'se47',
    '2.2.1.3.5',
    { ...LAB(0.66, 'L.02.04', 0.33, 0.033, 0.011), 'M.85': 0.4, 'M.115': 0.2, 'M.511': 0.00465, 'M.533': 0.127, 'M.28': 1.95 },
  ],
  'dinding.bata-1-2': ['se47', '3.6.1.6', { ...LAB(0.2, 'L.02.03', 0.1, 0.01, 0.0033), 'M.59': 71.91, PC: 18.95, 'M.47': 0.038 }],
  'dinding.bata-1-4': ['se47', '3.6.1.8', { ...LAB(0.2, 'L.02.03', 0.1, 0.01, 0.0033), 'M.59': 71.91, PC: 11.5, 'M.47': 0.043 }],
  'dinding.bata-1-5': ['se47', '3.6.1.9', { ...LAB(0.2, 'L.02.03', 0.1, 0.01, 0.0033), 'M.59': 71.91, PC: 9.68, 'M.47': 0.045 }],
  'dinding.bata-ringan-10': ['se47', '3.6.4.2', { ...LAB(0.1667, 'L.02.03', 0.0833, 0.0083, 0.0028), 'M.63': 8.75, 'M.120': 3.429 }],
  'plester.1-2': ['se47', '3.7.2', { ...LAB(0.2, 'L.02.03', 0.1, 0.01, 0.0033), PC: 10.224, 'M.47': 0.02 }],
  'plester.1-4': ['se47', '3.7.4', { ...LAB(0.2, 'L.02.03', 0.1, 0.01, 0.0033), PC: 6.24, 'M.47': 0.024 }],
  'plester.1-5': ['se47', '3.7.5', { ...LAB(0.2, 'L.02.03', 0.1, 0.01, 0.0033), PC: 5.184, 'M.47': 0.026 }],
  'plester.acian': ['se47', '3.7.8', { ...LAB(0.2, 'L.02.03', 0.1, 0.01, 0.0033), PC: 3.25 }],
  'lantai.keramik-30': [
    'se47',
    '3.9.8.4',
    { ...LAB(0.1429, 'L.16.01', 0.0714, 0.0071, 0.0024), 'M.217': 11.667, PC: 13.632, 'M.55': 1.5, 'M.47': 0.027 },
  ],
  'lantai.keramik-40': [
    'se47',
    '3.9.8.6',
    { ...LAB(0.1538, 'L.16.01', 0.0769, 0.0077, 0.0026), 'M.218': 6.563, PC: 13.632, 'M.55': 1.5, 'M.47': 0.027 },
  ],
  'lantai.keramik-dinding-20': [
    'se47',
    '3.10.1.4',
    { ...LAB(0.4, 'L.16.01', 0.2, 0.02, 0.007), 'M.216': 26, PC: 9.3, 'M.47': 0.018, 'M.55': 1.94 },
  ],
  // Gabungan papan gypsum 3.5.2.1 (0,1 / tk. kayu 0,05 / 0,005 / 0,0017) + rangka hollow 3.5.3.1 (0,35 / tk. besi 0,35 / 0,035 / 0,0117).
  'plafon.gypsum-hollow': [
    'se47',
    '3.5.2.1 + 3.5.3.1',
    {
      'L.01.01': 0.1 + 0.35,
      'L.02.04': 0.05,
      'L.02.05': 0.35,
      'L.03.01': 0.005 + 0.035,
      'L.04.01': 0.0017 + 0.0117,
      'M.539': 0.364,
      SEKRUP_KG: 0.11,
      'M.133': 4,
      'M.472': 0.05,
    },
  ],
  'cat.tembok-baru': ['se47', '3.8.10.1', { ...LAB(0.0667, 'L.02.08', 0.0667, 0.0067, 0.0022), 'M.70': 0.1, 'M.74': 0.26 }],
  'atap.genteng-beton': ['se47', '3.1.1.4', { ...LAB(0.2, 'L.02.04', 0.1, 0.01, 0.0033), 'M.195': 11, 'M.85': 0.03 }],
  'listrik.titik-lampu': [
    'se47',
    '5.3.1.1',
    {
      ...LAB(0.19, 'L.02.12', 0.318, 0.032, 0.011),
      'M.788': 8.8,
      CONDUIT_M: 8.8,
      INBOW: 1,
      SOCKET_CONDUIT: 5,
      KLEM: 10,
      FISCHER: 15,
      FLEX_CONDUIT: 1,
      ELBOW: 4,
      ISOLASI: 0.5,
      LASDOP: 4,
    },
  ],
  'listrik.titik-stop-kontak': [
    'se47',
    '5.1.5.13',
    {
      ...LAB(0.205, 'L.02.12', 0.342, 0.034, 0.011),
      'M.788': 14.3,
      CONDUIT_M: 14.3,
      INBOW: 1,
      SOCKET_CONDUIT: 8,
      KLEM: 8,
      FISCHER: 12,
      ELBOW: 4,
      ISOLASI: 0.5,
      LASDOP: 4,
    },
  ],
};

// Beton manual (se47 2.2.1.4.x): tenaga 1,650 / tk. batu 0,275 / 0,028 / 0,009; kerikil 1.009 kg; air 202 L.
const BETON = {
  'beton.fc7_5': ['2.2.1.4.1', 250, 888],
  'beton.fc10': ['2.2.1.4.2', 267, 871],
  'beton.fc15': ['2.2.1.4.3', 306, 832],
  'beton.fc17': ['2.2.1.4.4', 322, 817],
  'beton.fc20': ['2.2.1.4.5', 348, 790],
  'beton.fc21': ['2.2.1.4.6', 368, 770],
};

const toMap = (components) => {
  const map = {};
  for (const [ref, koef] of components) map[ref] = Math.round(((map[ref] || 0) + koef) * 1e6) / 1e6;
  return map;
};
const rounded = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, Math.round(v * 1e6) / 1e6]));
const byId = new Map(AHSP_TEMPLATES.map((template) => [template.id, template]));
const hsdCodes = new Set(ITEM_DATABASE.categories.flatMap((cat) => cat.items.map((row) => row[0])));

describe('pustaka AHSP — verifikasi terhadap tabel resmi', () => {
  it.each(Object.entries(OFFICIAL))('%s sama dengan tabel resminya', (id, [doc, code, expected]) => {
    const template = byId.get(id);
    expect(template, id).toBeTruthy();
    expect(template).toMatchObject({ source: 'sni', ref: { doc, code } });
    expect(template.legacy).toBeFalsy();
    expect(toMap(template.components)).toEqual(rounded(expected));
  });

  it.each(Object.entries(BETON))("%s: bahan resmi (kg) & konversi m³ sesuai catatan tabel", (id, [code, pc, pasir]) => {
    const template = byId.get(id);
    expect(template).toMatchObject({ source: 'sni', ref: { doc: 'se47', code }, official: { pc, pasir, kerikil: 1009, air: 202 } });
    expect(toMap(template.components)).toEqual({
      ...LAB(1.65, 'L.02.03', 0.275, 0.028, 0.009),
      PC: pc,
      'M.42': Math.round(((pasir / 1400) * 1.2) * 1e4) / 1e4,
      'M.35': 0.7474,
      AIR: 202,
    });
  });

  it('konversi kg → m³: pasir 1.400 kg/m³ + bulking 20%, kerikil 1.350 kg/m³', () => {
    expect(pasirKgToM3(790)).toBe(0.6771);
    expect(kerikilKgToM3(1009)).toBe(0.7474);
    expect(kerikilKgToM3(1350)).toBe(1);
  });

  it('semua template resmi terverifikasi; sisanya tabel lama atau estimasi berketerangan', () => {
    const verified = new Set([...Object.keys(OFFICIAL), ...Object.keys(BETON)]);
    for (const template of AHSP_TEMPLATES) {
      if (verified.has(template.id)) continue;
      if (template.legacy) {
        expect(template.ref?.doc, template.id).toBe('sni2008');
        expect(AHSP_REFERENCES[template.ref.doc].legacy).toBe(true);
        continue;
      }
      expect(template.source, `${template.id} belum diverifikasi`).toBe('estimasi');
      expect(template.note, template.id).toBeTruthy();
    }
  });

  it('padanan resmi seri K menunjuk template resmi yang ada', () => {
    for (const template of AHSP_TEMPLATES.filter((t) => t.legacy && t.successor)) {
      const successor = byId.get(template.successor);
      expect(successor, template.id).toBeTruthy();
      expect(successor.legacy).toBeFalsy();
      expect(successor.satuan).toBe(template.satuan);
    }
  });

  it('id unik, rujukan dokumen dikenal, dan setiap komponen bisa diselesaikan', () => {
    expect(new Set(AHSP_TEMPLATES.map((t) => t.id)).size).toBe(AHSP_TEMPLATES.length);
    for (const template of AHSP_TEMPLATES) {
      if (template.ref) expect(AHSP_REFERENCES[template.ref.doc], template.id).toBeTruthy();
      for (const [ref, koef] of template.components) {
        expect(koef, `${template.id} ${ref}`).toBeGreaterThan(0);
        expect(hsdCodes.has(ref) || ref in AHSP_RESOURCES, `${template.id}: ${ref}`).toBe(true);
      }
    }
  });

  it('arsip pustaka lama hanya berisi template yang masih ada dan memang berubah', () => {
    for (const [id, components] of Object.entries(AHSP_PREVIOUS)) {
      const template = byId.get(id);
      expect(template, id).toBeTruthy();
      expect(toMap(components)).not.toEqual(toMap(template.components));
      for (const [ref] of components) expect(hsdCodes.has(ref) || ref in AHSP_RESOURCES, `${id}: ${ref}`).toBe(true);
    }
  });
});
