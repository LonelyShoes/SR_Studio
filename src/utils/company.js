/**
 * Profil perusahaan (kop surat, penanda tangan) & penomoran dokumen (murni).
 *
 * Profil disimpan per workspace (`settings/company`, dikelola Master). Nilai bawaan sama dengan kop yang
 * sebelumnya tertanam di dokumen, jadi hasil cetak tidak berubah sampai profil diubah.
 */

export const DEFAULT_LOGO_URL = '/LOGO-Model_1.jpg';

/** Jenis dokumen bernomor: label & kode bawaan. */
export const DOC_TYPES = Object.freeze({
  sph: { label: 'Surat Penawaran Harga', code: 'SPH-EST' },
  spo: { label: 'Surat Pesanan Bahan', code: 'SPO' },
  jadwal: { label: 'Jadwal Pelaksanaan', code: 'JDW' },
  laporan: { label: 'Laporan Lapangan', code: 'LAP' },
});

export const DEFAULT_COMPANY = Object.freeze({
  name: 'SR STUDIO',
  tagline: 'ARCHITECTURE DESIGN • CIVIL CONTRACTOR • COST ESTIMATOR',
  description: 'Studio Perancangan Bangunan, Pengawasan Konstruksi & Penyusunan Rencana Anggaran Biaya (RAB)',
  address: 'Semarang, Jawa Tengah',
  city: 'Semarang',
  phone: '+62 858-6825-2639',
  email: 'muhrafi118b@gmail.com',
  website: '',
  npwp: '',
  logo: '',
  signerName: 'Muhammad Rafi F., S.Ars.',
  signerTitle: 'Principal Architect & Lead Estimator',
  signature: '',
  numberPattern: '{nomor}/{kode}/SR-STU/{bulan}/{tahun}',
  numberDigits: 3,
  codes: Object.freeze(Object.fromEntries(Object.entries(DOC_TYPES).map(([type, meta]) => [type, meta.code]))),
});

const LIMITS = {
  name: 120,
  tagline: 160,
  description: 240,
  address: 200,
  city: 60,
  phone: 60,
  email: 120,
  website: 120,
  npwp: 40,
  signerName: 100,
  signerTitle: 120,
  numberPattern: 80,
};
export const LOGO_MAX_CHARS = 400000;
export const SIGNATURE_MAX_CHARS = 300000;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const image = (value, max) => (typeof value === 'string' && value.startsWith('data:image/') && value.length <= max ? value : '');

/** Profil lengkap: isian kosong/tidak sah diganti nilai bawaan (logo & tanda tangan boleh kosong). */
export function normalizeCompany(raw) {
  const source = isObject(raw) ? raw : {};
  const out = {};
  for (const [key, max] of Object.entries(LIMITS)) {
    const value = typeof source[key] === 'string' ? source[key].trim().slice(0, max) : undefined;
    out[key] = value === undefined ? DEFAULT_COMPANY[key] : value;
  }
  if (!out.name) out.name = DEFAULT_COMPANY.name;
  if (!out.numberPattern.includes('{nomor}')) out.numberPattern = DEFAULT_COMPANY.numberPattern;
  out.logo = image(source.logo, LOGO_MAX_CHARS);
  out.signature = image(source.signature, SIGNATURE_MAX_CHARS);
  const digits = Math.round(Number(source.numberDigits));
  out.numberDigits = Number.isFinite(digits) && digits >= 1 && digits <= 6 ? digits : DEFAULT_COMPANY.numberDigits;
  const codes = isObject(source.codes) ? source.codes : {};
  out.codes = Object.fromEntries(
    Object.keys(DOC_TYPES).map((type) => {
      const code = typeof codes[type] === 'string' ? codes[type].trim().replace(/[/\\]/g, '-').slice(0, 20) : '';
      return [type, code || DEFAULT_COMPANY.codes[type]];
    })
  );
  return out;
}

/** Bentuk simpan (RTDB): string kosong dibuang. */
export function encodeCompany(company) {
  const clean = normalizeCompany(company);
  const out = {};
  for (const [key, value] of Object.entries(clean)) {
    if (value === '' || value === null || value === undefined) continue;
    out[key] = value;
  }
  return out;
}

/** Baris kontak kop surat, mis. "Semarang, Jawa Tengah • WhatsApp: … • Email: …". */
export function contactLine(company) {
  return [
    company.address,
    company.phone && `WhatsApp: ${company.phone}`,
    company.email && `Email: ${company.email}`,
    company.website,
    company.npwp && `NPWP: ${company.npwp}`,
  ]
    .filter(Boolean)
    .join(' • ');
}

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/**
 * Nomor dokumen dari pola. Token: {nomor} (urut, diberi nol di depan), {kode}, {bulan} (romawi),
 * {bulan2} (01–12), {tahun}, {tahun2}.
 */
export function formatDocNumber(pattern, { seq, digits = 3, code = '', date = new Date() } = {}) {
  const at = date instanceof Date ? date : new Date(date);
  const month = at.getMonth();
  const year = at.getFullYear();
  return String(pattern || DEFAULT_COMPANY.numberPattern)
    .replaceAll('{nomor}', String(Math.max(0, Math.round(Number(seq) || 0))).padStart(digits, '0'))
    .replaceAll('{kode}', code)
    .replaceAll('{bulan2}', String(month + 1).padStart(2, '0'))
    .replaceAll('{bulan}', ROMAN_MONTHS[month])
    .replaceAll('{tahun2}', String(year).slice(-2))
    .replaceAll('{tahun}', String(year));
}

/** Pratinjau nomor berikutnya untuk satu jenis dokumen. */
export const previewDocNumber = (company, type, nextSeq, date = new Date()) =>
  formatDocNumber(company.numberPattern, { seq: nextSeq, digits: company.numberDigits, code: company.codes[type] || '', date });
