/**
 * Laporan lapangan per proyek (harian / mingguan) dengan foto.
 *
 *   fieldReports/<proyek>/<laporan>  isi laporan + metadata foto (ringan, didengar realtime)
 *   fieldPhotos/<proyek>/<laporan>/<foto>  data URL JPEG terkompresi (berat, dimuat saat laporan dibuka)
 *
 * Foto dipisah agar daftar laporan tetap ringan dan kuota unduh Firebase (paket gratis) terjaga.
 * Laporan mingguan boleh memuat opname: % selesai kumulatif per pekerjaan (kategori RAB), yang bisa
 * diterapkan Editor/Master ke progres Kurva S (persetujuan).
 */

import { createId, decodeKey, encodeKey, paths } from './keys.js';
import { isPlainObject, sanitizeTree } from './tree.js';

export const REPORT_TYPES = Object.freeze(['harian', 'mingguan']);
export const WEATHER = Object.freeze(['', 'cerah', 'berawan', 'gerimis', 'hujan']);
export const WORKFORCE_ROLES = Object.freeze([
  ['pekerja', 'Pekerja'],
  ['tukang', 'Tukang'],
  ['kepalaTukang', 'Kepala tukang'],
  ['mandor', 'Mandor'],
  ['lain', 'Lainnya'],
]);
export const MAX_PHOTOS = 8;

const text = (value, max) => {
  const out = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
  return out.length > max ? out.slice(0, max) : out;
};
const count = (value) => Math.max(0, Math.min(9999, Math.round(Number(value) || 0)));
const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const percent = (value) => Math.round(Math.max(0, Math.min(100, value)) * 100) / 100;

/** Opname { [idKategori]: % } yang valid (kunci RTDB di-decode). */
function readOpname(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const key of Object.keys(raw)) {
    const value = typeof raw[key] === 'string' ? Number(raw[key].replace(',', '.')) : Number(raw[key]);
    if (raw[key] !== '' && raw[key] !== null && Number.isFinite(value)) out[decodeKey(key)] = percent(value);
  }
  return out;
}

/** Laporan yang valid (bentuk aplikasi). */
export function normalizeReport(raw, id) {
  const source = isPlainObject(raw) ? raw : {};
  const weather = isPlainObject(source.weather) ? source.weather : {};
  const workforce = isPlainObject(source.workforce) ? source.workforce : {};
  // Foto: bentuk RTDB ({ [id]: meta }) atau bentuk aplikasi ([{ id, ...meta }]).
  const photoEntries = Array.isArray(source.photos)
    ? source.photos.map((photo, index) => [photo?.id, { ...photo, order: photo?.order ?? index }])
    : isPlainObject(source.photos)
      ? Object.keys(source.photos).map((key) => [decodeKey(key), source.photos[key]])
      : [];
  const photos = photoEntries
    .filter(([photoId]) => typeof photoId === 'string' && photoId)
    .map(([photoId, meta]) => ({
      id: photoId,
      caption: text(meta?.caption, 200),
      w: Number(meta?.w) || 0,
      h: Number(meta?.h) || 0,
      size: Number(meta?.size) || 0,
      order: Number(meta?.order) || 0,
    }))
    .sort((a, b) => a.order - b.order);
  return {
    id: id || text(source.id, 80),
    date: isDate(source.date) ? source.date : new Date().toISOString().slice(0, 10),
    type: REPORT_TYPES.includes(source.type) ? source.type : 'harian',
    week: source.type === 'mingguan' ? Math.max(1, Math.round(Number(source.week) || 1)) : undefined,
    weather: {
      pagi: WEATHER.includes(weather.pagi) ? weather.pagi : '',
      siang: WEATHER.includes(weather.siang) ? weather.siang : '',
      sore: WEATHER.includes(weather.sore) ? weather.sore : '',
    },
    workforce: Object.fromEntries(WORKFORCE_ROLES.map(([key]) => [key, count(workforce[key])])),
    work: text(source.work, 4000),
    materials: text(source.materials, 2000),
    equipment: text(source.equipment, 1000),
    issues: text(source.issues, 2000),
    opname: source.type === 'mingguan' ? readOpname(source.opname) : {},
    photos,
    by: isPlainObject(source.by) ? { uid: text(source.by.uid, 128), name: text(source.by.name, 80) } : { uid: '', name: '' },
    createdAt: Number(source.createdAt) || 0,
    updatedAt: Number(source.updatedAt) || 0,
  };
}

/** Boleh mengubah/menghapus laporan: penulisnya atau Master (sama dengan Security Rules). */
export const canManageReport = (report, { uid, isMaster }) => Boolean(isMaster || (uid && report?.by?.uid === uid));

export const workforceTotal = (report) => WORKFORCE_ROLES.reduce((sum, [key]) => sum + (report.workforce?.[key] || 0), 0);

export class FieldReportClient {
  /** @param {{ workspace: import('./workspace.js').WorkspaceClient }} options */
  constructor({ workspace }) {
    this.workspace = workspace;
    this.driver = workspace.driver;
  }

  abs(relative) {
    return this.workspace.abs(relative);
  }

  /** Daftar laporan proyek, terbaru (tanggal) di depan. */
  watch(docId, callback, onError) {
    return this.driver.listen(
      this.abs(paths.fieldReports(docId)),
      (value) => {
        const list = isPlainObject(value) ? Object.keys(value).map((key) => normalizeReport(value[key], decodeKey(key))) : [];
        list.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
        callback(list);
      },
      onError
    );
  }

  /**
   * Menyimpan laporan (baru atau suntingan) beserta foto baru & foto yang dihapus — satu tulisan atomik.
   * @param {string} docId
   * @param {object} report bentuk aplikasi; `id` kosong = laporan baru
   * @param {{ added?: Array<{ dataUrl: string, caption: string, w: number, h: number, size: number }>, removed?: string[] }} photos
   * @returns {Promise<string>} id laporan
   */
  async save(docId, report, { added = [], removed = [] } = {}) {
    const clean = normalizeReport(report, report.id);
    const id = report.id || createId('lap');
    const who = this.workspace.who();
    const base = this.abs(paths.fieldReport(docId, id));
    const kept = clean.photos.filter((photo) => !removed.includes(photo.id));
    if (kept.length + added.length > MAX_PHOTOS) throw new Error(`Maksimal ${MAX_PHOTOS} foto per laporan.`);
    const photos = {};
    kept.forEach((photo, order) => {
      photos[photo.id] = { caption: photo.caption || undefined, w: photo.w, h: photo.h, size: photo.size, order };
    });
    const patch = {};
    added.forEach((photo, index) => {
      const photoId = createId('ft');
      photos[photoId] = { caption: text(photo.caption, 200) || undefined, w: photo.w, h: photo.h, size: photo.size, order: kept.length + index };
      patch[this.abs(paths.fieldPhoto(docId, id, photoId))] = photo.dataUrl;
    });
    for (const photoId of removed) patch[this.abs(paths.fieldPhoto(docId, id, photoId))] = null;
    patch[base] = sanitizeTree({
      date: clean.date,
      type: clean.type,
      week: clean.week,
      weather: clean.weather,
      workforce: clean.workforce,
      work: clean.work || undefined,
      materials: clean.materials || undefined,
      equipment: clean.equipment || undefined,
      issues: clean.issues || undefined,
      opname: Object.keys(clean.opname).length
        ? Object.fromEntries(Object.entries(clean.opname).map(([key, value]) => [encodeKey(key), value]))
        : undefined,
      photos: Object.keys(photos).length ? photos : undefined,
      // Penulis tetap; Master yang menyunting laporan orang lain tercatat sebagai penyunting.
      by: report.id && clean.by.uid ? clean.by : { uid: who.uid, name: who.name || 'Anggota' },
      editedBy: report.id && clean.by.uid && clean.by.uid !== who.uid ? { uid: who.uid, name: who.name || 'Anggota' } : undefined,
      createdAt: report.id && clean.createdAt ? clean.createdAt : this.driver.timestamp,
      updatedAt: this.driver.timestamp,
    });
    await this.driver.write(patch);
    return id;
  }

  /** Data URL foto sebuah laporan: { [idFoto]: dataUrl }. */
  async loadPhotos(docId, reportId) {
    const value = await this.workspace.read(paths.fieldPhotos(docId, reportId));
    const out = {};
    if (isPlainObject(value)) for (const key of Object.keys(value)) if (typeof value[key] === 'string') out[decodeKey(key)] = value[key];
    return out;
  }

  remove(docId, reportId) {
    return this.driver.write({
      [this.abs(paths.fieldReport(docId, reportId))]: null,
      [this.abs(paths.fieldPhotos(docId, reportId))]: null,
    });
  }
}
