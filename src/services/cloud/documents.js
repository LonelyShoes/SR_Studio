/**
 * Profil perusahaan (kop surat) & penomoran dokumen.
 *
 *   settings/company                  profil & kop (Master)
 *   docCounters/<jenis>/<tahun>       nomor urut terakhir (naik tepat 1 lewat transaksi; Master boleh mengatur)
 *   issuedDocs/<id>                   register nomor terbit { type, number, seq, year, projectId, projectName, date, by, at }
 */

import { createId, decodeKey, paths } from './keys.js';
import { isPlainObject, sanitizeTree } from './tree.js';
import { encodeCompany, formatDocNumber, normalizeCompany } from '../../utils/company.js';

const isoDay = (date) => {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
};

export function decodeIssued(id, raw) {
  const source = isPlainObject(raw) ? raw : {};
  return {
    id,
    type: typeof source.type === 'string' ? source.type : '',
    number: typeof source.number === 'string' ? source.number : '',
    seq: Number(source.seq) || 0,
    year: Number(source.year) || 0,
    projectId: typeof source.projectId === 'string' ? source.projectId : '',
    projectName: typeof source.projectName === 'string' ? source.projectName : '',
    date: typeof source.date === 'string' ? source.date : '',
    by: isPlainObject(source.by) ? { uid: String(source.by.uid || ''), name: String(source.by.name || '') } : { uid: '', name: '' },
    at: Number(source.at) || 0,
  };
}

export class DocumentsClient {
  /** @param {{ workspace: import('./workspace.js').WorkspaceClient }} options */
  constructor({ workspace }) {
    this.workspace = workspace;
    this.driver = workspace.driver;
  }

  abs(relative) {
    return this.workspace.abs(relative);
  }

  /** Profil perusahaan (selalu lengkap; `stored` = sudah pernah diatur Master). */
  watchCompany(callback, onError) {
    return this.driver.listen(this.abs(paths.companySettings), (value) => callback({ company: normalizeCompany(value), stored: isPlainObject(value) }), onError);
  }

  saveCompany(company) {
    return this.driver.write({ [this.abs(paths.companySettings)]: encodeCompany(company) });
  }

  /** { [jenis]: { [tahun]: nomorTerakhir } } */
  watchCounters(callback, onError) {
    return this.driver.listen(
      this.abs(paths.docCounters),
      (value) => {
        const out = {};
        if (isPlainObject(value)) {
          for (const type of Object.keys(value)) {
            if (!isPlainObject(value[type])) continue;
            out[decodeKey(type)] = Object.fromEntries(Object.entries(value[type]).map(([year, n]) => [decodeKey(year), Number(n) || 0]));
          }
        }
        callback(out);
      },
      onError
    );
  }

  /** Master: nomor berikutnya untuk jenis & tahun (1 = mulai dari awal). */
  setNextNumber(type, year, next) {
    const last = Math.max(0, Math.round(Number(next) || 1) - 1);
    return this.driver.write({ [this.abs(paths.docCounter(type, year))]: last > 0 ? last : null });
  }

  /**
   * Menerbitkan nomor baru: penghitung naik 1 secara atomik (transaksi server), lalu dicatat di register.
   * @returns {Promise<{ id: string, number: string, seq: number }>}
   */
  async issueNumber({ type, company, projectId = '', projectName = '', date = new Date() }) {
    const profile = normalizeCompany(company);
    const year = date.getFullYear();
    const result = await this.driver.transact(this.abs(paths.docCounter(type, year)), (current) => (Number(current) || 0) + 1);
    if (!result.committed) throw new Error('Nomor tidak terbit — coba lagi.');
    const seq = Number(result.value) || 0;
    const number = formatDocNumber(profile.numberPattern, { seq, digits: profile.numberDigits, code: profile.codes[type] || type.toUpperCase(), date });
    const id = createId('no');
    const who = this.workspace.who();
    await this.driver.write({
      [this.abs(paths.issuedDoc(id))]: sanitizeTree({
        type,
        number,
        seq,
        year,
        projectId: projectId || undefined,
        projectName: projectName || undefined,
        date: isoDay(date),
        by: { uid: who.uid, name: who.name || 'Anggota' },
        at: this.driver.timestamp,
      }),
    });
    return { id, number, seq };
  }

  /** Register nomor terbit (terbaru di depan); `projectId` → hanya proyek itu. */
  watchIssued(callback, onError, { projectId, limit = 300 } = {}) {
    const options = projectId ? { orderByChild: 'projectId', equalTo: projectId } : { limitToLast: limit };
    return this.driver.listen(
      this.abs(paths.issuedDocs),
      (value) => {
        const list = isPlainObject(value) ? Object.keys(value).map((key) => decodeIssued(decodeKey(key), value[key])) : [];
        list.sort((a, b) => b.at - a.at || b.seq - a.seq);
        callback(list);
      },
      onError,
      options
    );
  }
}
