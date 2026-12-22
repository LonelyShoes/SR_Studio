/**
 * Backup otomatis terjadwal seluruh workspace (khusus Master).
 *
 * Struktur (relatif terhadap akar workspace, di luar cabang yang dibuka untuk Editor/Peninjau,
 * sehingga Security Rules yang ada sudah membatasinya untuk Master — tidak perlu aturan baru):
 *   backups/<backupId>                 indeks ringan: waktu, pembuat, jenis, jumlah proyek, ukuran
 *   backupData/<backupId>/<projectKey> satu string JSON per proyek { meta, bundle }
 *
 * Isi dipecah per proyek agar (1) tidak menabrak batas 10 MB per string RTDB, dan (2) satu
 * proyek bisa dipulihkan tanpa mengunduh seluruh backup.
 *
 * Jadwal: perangkat Master yang membuka aplikasi membuat backup bila backup otomatis terakhir
 * lebih tua dari `backupIntervalMs` DAN ada perubahan sejak itu. Kunci transaksi di
 * `meta/backupLock` mencegah dua perangkat Master membuat backup bersamaan.
 */

import { LIMITS } from './config.js';
import { createId, decodeKey, encodeKey } from './keys.js';
import { bundleToSnapshot } from './workspace.js';
import { decodeDocBundle, docToState, encodeDocBundle, metaToEntry, toMillis } from './codec.js';
import { calcTotals } from '../../utils/normalize.js';
import { diffTree, isEmptyPatch, isPlainObject, prefixPatch, sanitizeTree } from './tree.js';

export const backupPaths = Object.freeze({
  index: 'backups',
  entry: (id) => `backups/${encodeKey(id)}`,
  data: (id) => `backupData/${encodeKey(id)}`,
  datum: (id, projectId) => `backupData/${encodeKey(id)}/${encodeKey(projectId)}`,
  lock: 'meta/backupLock',
});

const LOCK_TTL_MS = 2 * 60 * 1000;

/** Nilai `updatedAt` terbaru di indeks proyek — penanda "ada perubahan sejak backup terakhir". */
export function latestUpdate(projects) {
  let latest = 0;
  if (isPlainObject(projects)) {
    for (const key of Object.keys(projects)) latest = Math.max(latest, toMillis(projects[key]?.updatedAt, 0));
  }
  return latest;
}

function decodeIndex(value) {
  const list = [];
  if (!isPlainObject(value)) return list;
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (!isPlainObject(item)) continue;
    list.push({
      id: decodeKey(key),
      at: Number(item.at) || 0,
      auto: !!item.auto,
      by: String(item.by || ''),
      note: String(item.note || ''),
      projectCount: Math.max(0, Math.round(Number(item.projectCount) || 0)),
      size: Math.max(0, Math.round(Number(item.size) || 0)),
      sourceUpdatedAt: Number(item.sourceUpdatedAt) || 0,
      projects: isPlainObject(item.projects)
        ? Object.keys(item.projects).map((projectKey) => ({
            id: decodeKey(projectKey),
            name: String(item.projects[projectKey]?.name || 'Proyek Tanpa Nama'),
            grandTotal: Number(item.projects[projectKey]?.grandTotal) || 0,
          }))
        : [],
    });
  }
  list.sort((a, b) => b.at - a.at);
  return list;
}

function decodeDatum(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : null;
    if (!parsed || !isPlainObject(parsed.meta)) return null;
    const bundle = decodeDocBundle(parsed.bundle);
    return bundle.boq ? { meta: parsed.meta, bundle } : null;
  } catch {
    return null;
  }
}

export class BackupClient {
  /**
   * @param {object} options
   * @param {import('./workspace.js').WorkspaceClient} options.workspace
   */
  constructor({ workspace, limits = LIMITS }) {
    this.workspace = workspace;
    this.driver = workspace.driver;
    this.limits = limits;
  }

  abs(relative) {
    return this.workspace.abs(relative);
  }

  watchBackups(callback, onError) {
    return this.driver.listen(this.abs(backupPaths.index), (value) => callback(decodeIndex(value)), onError);
  }

  async list() {
    return decodeIndex(await this.workspace.read(backupPaths.index));
  }

  /**
   * Membuat backup seluruh proyek workspace. Tulisan atomik (indeks + isi + rotasi sekaligus).
   * @returns {Promise<{ id: string, projectCount: number, size: number }>}
   */
  async create({ auto = false, note = '' } = {}) {
    const [projects, docs, existing] = await Promise.all([
      this.workspace.read('projects'),
      this.workspace.read('docs'),
      this.workspace.read(backupPaths.index),
    ]);
    const id = createId('bak');
    const patch = {};
    const summary = {};
    let size = 0;
    let projectCount = 0;
    if (isPlainObject(projects)) {
      for (const key of Object.keys(projects)) {
        const meta = projects[key];
        const doc = isPlainObject(docs) ? docs[key] : null;
        if (!metaToEntry(decodeKey(key), meta) || !isPlainObject(doc) || !doc.boq) continue;
        const json = JSON.stringify({ meta, bundle: encodeDocBundle(doc) });
        patch[`${this.abs(backupPaths.data(id))}/${key}`] = json;
        summary[key] = sanitizeTree({ name: String(meta.name || 'Proyek Tanpa Nama'), grandTotal: Number(meta.grandTotal) || 0 });
        size += json.length;
        projectCount += 1;
      }
    }
    const who = this.workspace.who();
    patch[this.abs(backupPaths.entry(id))] = sanitizeTree({
      at: this.driver.timestamp,
      auto: auto || undefined,
      by: who.name,
      note: note || undefined,
      projectCount,
      size,
      sourceUpdatedAt: latestUpdate(projects),
      projects: projectCount ? summary : undefined,
    });

    // Rotasi: kuota backup otomatis & manual terpisah, yang terlama dibuang lebih dulu.
    const all = decodeIndex(existing);
    const sameKind = all.filter((entry) => entry.auto === auto);
    const cap = auto ? this.limits.autoBackups : this.limits.manualBackups;
    for (const entry of sameKind.slice(Math.max(0, cap - 1))) {
      patch[this.abs(backupPaths.entry(entry.id))] = null;
      patch[this.abs(backupPaths.data(entry.id))] = null;
    }

    await this.driver.write(patch);
    return { id, projectCount, size };
  }

  /**
   * Backup otomatis bila sudah waktunya. Aman dipanggil berkali-kali dari banyak perangkat.
   * @returns {Promise<null | { id, projectCount, size }>} null bila tidak ada yang perlu dibuat
   */
  async maybeAutoBackup() {
    const now = this.driver.now();
    const [index, projects] = await Promise.all([this.workspace.read(backupPaths.index), this.workspace.read('projects')]);
    const autos = decodeIndex(index).filter((entry) => entry.auto);
    const last = autos[0];
    if (last && now - last.at < this.limits.backupIntervalMs) return null;
    const changedAt = latestUpdate(projects);
    if (changedAt === 0) return null; // workspace kosong
    if (last && changedAt <= last.sourceUpdatedAt) return null; // tidak ada perubahan sejak backup terakhir

    const who = this.workspace.who();
    const lock = await this.driver.transact(this.abs(backupPaths.lock), (current) => {
      if (isPlainObject(current) && now - (Number(current.at) || 0) < LOCK_TTL_MS && current.by !== who.id) return undefined;
      return { by: who.id, at: now };
    });
    if (!lock.committed) return null;
    try {
      // Periksa ulang setelah memegang kunci: perangkat lain mungkin baru saja selesai.
      const fresh = decodeIndex(await this.workspace.read(backupPaths.index)).filter((entry) => entry.auto)[0];
      if (fresh && now - fresh.at < this.limits.backupIntervalMs) return null;
      return await this.create({ auto: true, note: 'Backup otomatis terjadwal' });
    } finally {
      await this.driver.write({ [this.abs(backupPaths.lock)]: null }).catch(() => {});
    }
  }

  /** Isi satu proyek dalam backup: `{ meta, bundle }` atau null. */
  async readProject(backupId, projectId) {
    return decodeDatum(await this.workspace.read(backupPaths.datum(backupId, projectId)));
  }

  /** Seluruh isi backup dalam format file backup Library (bisa diimpor lewat "Impor JSON"). */
  async exportFile(backupId) {
    const raw = await this.workspace.read(backupPaths.data(backupId));
    const out = [];
    if (isPlainObject(raw)) {
      for (const key of Object.keys(raw)) {
        const datum = decodeDatum(raw[key]);
        const entry = datum && metaToEntry(decodeKey(key), datum.meta);
        if (!entry) continue;
        out.push({ ...entry, ...bundleToSnapshot(datum.bundle), revisions: [] });
      }
    }
    out.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return out;
  }

  /**
   * Memulihkan satu proyek dari backup. Isi proyek saat ini (bila ada) lebih dulu disimpan
   * sebagai revisi otomatis, sehingga pemulihan sendiri bisa dibatalkan lewat Riwayat Versi.
   * Proyek yang sudah dihapus dibuat kembali (sampah & tombstone-nya dibersihkan).
   */
  async restoreProject(backupId, projectId, { backupAt } = {}) {
    const datum = await this.readProject(backupId, projectId);
    if (!datum) throw new Error('Isi proyek tidak ditemukan di backup ini.');
    const ws = this.workspace;
    const [currentMeta, current] = await Promise.all([ws.read(`projects/${encodeKey(projectId)}`), ws.readDocBundle(projectId)]);
    const exists = isPlainObject(currentMeta) && !!current;
    const label = backupAt ? new Date(backupAt).toLocaleString('id-ID') : 'backup';

    if (exists) {
      const state = docToState(current.boq);
      await ws.addRevision(
        projectId,
        {
          timestamp: toMillis(currentMeta.updatedAt, Date.now()),
          note: `Otomatis: sebelum dipulihkan dari backup ${label}`,
          ...calcTotals(state),
          stateSnapshot: state,
          scheduleSnapshot: bundleToSnapshot(current).scheduleSnapshot,
        },
        { auto: true }
      );
    }

    const docPath = ws.abs(`docs/${encodeKey(projectId)}`);
    const target = sanitizeTree({ boq: datum.bundle.boq, schedule: datum.bundle.schedule, calc: datum.bundle.calc });
    // Diff per field (bukan menimpa utuh) agar sesi edit yang sedang terbuka menerima perubahan
    // sebagai pembaruan biasa.
    const patch = exists ? prefixPatch(diffTree(current, target), docPath) : { [docPath]: target };
    const metaBase = ws.abs(`projects/${encodeKey(projectId)}`);
    const restoredMeta = sanitizeTree({
      ...datum.meta,
      status: exists ? currentMeta.status : datum.meta.status,
      revisionCount: exists ? currentMeta.revisionCount : 0,
      updatedAt: this.driver.timestamp,
      updatedBy: ws.who(),
    });
    if (exists) Object.assign(patch, prefixPatch(restoredMeta, metaBase));
    else patch[metaBase] = restoredMeta;
    if (!exists) {
      patch[ws.abs(`trash/${encodeKey(projectId)}`)] = null;
      patch[ws.abs(`trashData/${encodeKey(projectId)}`)] = null;
      patch[ws.abs(`tombstones/${encodeKey(projectId)}`)] = null;
    }
    if (!isEmptyPatch(patch)) await ws.write(patch, { docId: projectId });
    return { name: String(datum.meta.name || ''), recreated: !exists };
  }

  delete(backupId) {
    return this.driver.write({
      [this.abs(backupPaths.entry(backupId))]: null,
      [this.abs(backupPaths.data(backupId))]: null,
    });
  }
}
