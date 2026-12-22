import { describe, expect, it } from 'vitest';
import { DEFAULT_COMPANY, contactLine, encodeCompany, formatDocNumber, normalizeCompany, previewDocNumber } from './company.js';

describe('profil perusahaan', () => {
  it('bawaan = kop lama; isian kosong & tidak sah dipulihkan', () => {
    const company = normalizeCompany({ name: '  ', city: 'Solo', numberPattern: 'tanpa token', numberDigits: 9, logo: 'http://x/logo.png', codes: { sph: 'SPH/A', spo: '' } });
    expect(company.name).toBe('SR STUDIO');
    expect(company.city).toBe('Solo');
    expect(company.numberPattern).toBe(DEFAULT_COMPANY.numberPattern);
    expect(company.numberDigits).toBe(3);
    expect(company.logo).toBe('');
    expect(company.codes).toMatchObject({ sph: 'SPH-A', spo: 'SPO', jadwal: 'JDW', laporan: 'LAP' });
    expect(normalizeCompany(undefined)).toEqual(normalizeCompany(DEFAULT_COMPANY));
  });

  it('bentuk simpan membuang isian kosong & mempertahankan gambar sah', () => {
    const logo = 'data:image/png;base64,AAAA';
    const stored = encodeCompany({ ...DEFAULT_COMPANY, website: '', logo });
    expect(stored.website).toBeUndefined();
    expect(stored.logo).toBe(logo);
    expect(normalizeCompany(stored).logo).toBe(logo);
  });

  it('baris kontak kop', () => {
    expect(contactLine({ address: 'Semarang', phone: '0812', email: 'a@b.c', website: '', npwp: '01.234' })).toBe('Semarang • WhatsApp: 0812 • Email: a@b.c • NPWP: 01.234');
  });
});

describe('nomor dokumen', () => {
  const date = new Date('2026-12-22T10:00:00');
  it('token pola', () => {
    expect(formatDocNumber('{nomor}/{kode}/SR-STU/{bulan}/{tahun}', { seq: 25, digits: 3, code: 'SPH-EST', date })).toBe('025/SPH-EST/SR-STU/XII/2026');
    expect(formatDocNumber('{kode}-{tahun2}{bulan2}-{nomor}', { seq: 7, digits: 4, code: 'LAP', date })).toBe('LAP-2612-0007');
    expect(formatDocNumber('{nomor}', { seq: 1234, digits: 2, date })).toBe('1234');
  });

  it('pratinjau memakai pola, digit & kode profil', () => {
    const company = normalizeCompany({ numberPattern: '{nomor}/{kode}/{tahun}', numberDigits: 2, codes: { spo: 'PO' } });
    expect(previewDocNumber(company, 'spo', 3, date)).toBe('03/PO/2026');
  });
});
