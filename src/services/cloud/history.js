/**
 * Riwayat perubahan per item (cloud, terbaca semua anggota workspace).
 *
 *   itemHistory/<docId>/<pushId> = {
 *     at, by: { id, uid, name }, ref, kind, op, label,
 *     catId?, catName?, itemKey?, itemCount?,
 *     changes?: { <field>: { from, to } },   (op 'update')
 *     snapshot?: string                        (JSON record utuh untuk op 'add' / 'remove')
 *   }
 *
 * Dicatat oleh perangkat yang MENGIRIM perubahan (saat kanal BoQ mem-flush patch), sebagai tulisan
 * terpisah yang tidak pernah menghalangi sinkronisasi dokumen: bila ditolak (mis. aturan database
 * belum diperbarui) perubahan dokumen tetap tersimpan, hanya catatannya yang hilang.
 *
 * Edit beruntun pengguna yang sama pada item yang sama dalam `historyCoalesceMs` digabung menjadi
 * satu entri (nilai "dari" tetap yang paling awal), sehingga mengetik "125" tidak menjadi 3 entri.
 */

import { LIMITS } from './config.js';
import { itemRef, summarizePatch } from './changes.js';
import { decodeKey, paths } from './keys.js';
import { isEmptyPatch, isPlainObject, sanitizeTree } from './tree.js';

const clip = (value, max) => {
  const text = typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

/** Gabungan dua set perubahan field: "dari" paling awal, "ke" paling akhir; yang kembali ke semula dibuang. */
export function mergeChanges(first, second) {
  const out = {};
  for (const [field, change] of Object.entries(first || {})) out[field] = { ...change };
  for (const [field, change] of Object.entries(second || {})) {
    out[field] = out[field] ? { from: out[field].from, to: change.to } : { ...change };
  }
  for (const field of Object.keys(out)) if (out[field].from === out[field].to) delete out[field];
  return Object.keys(out).length ? out : null;
}

export function encodeEntry(record, who, at) {
  return sanitizeTree({
    at,
    by: { id: who.id, uid: who.uid, name: clip(who.name, 80) },
    ref: clip(record.ref, 300),
    kind: record.kind,
    op: record.op,
    label: clip(record.label, 200),
    catId: record.catId,
    catName: record.catName ? clip(record.catName, 120) : undefined,
    itemKey: record.itemKey,
    itemCount: record.itemCount || undefined,
    changes: record.changes || undefined,
    snapshot: record.snapshot ? JSON.stringify(record.snapshot) : undefined,
  });
}

export function decodeEntry(id, raw) {
  if (!isPlainObject(raw) || typeof raw.ref !== 'string') return null;
  let snapshot = null;
  if (typeof raw.snapshot === 'string') {
    try {
      snapshot = JSON.parse(raw.snapshot);
    } catch {
      snapshot = null;
    }
  }
  const changes = {};
  if (isPlainObject(raw.changes)) {
    for (const field of Object.keys(raw.changes)) {
      const change = raw.changes[field];
      if (isPlainObject(change)) changes[field] = { from: change.from ?? '', to: change.to ?? '' };
    }
  }
  return {
    id,
    at: Number(raw.at) || 0,
    by: {
      id: String(raw.by?.id || ''),
      uid: String(raw.by?.uid || ''),
      name: String(raw.by?.name || 'Pengguna'),
    },
    ref: raw.ref,
    kind: ['item', 'category', 'project', 'doc'].includes(raw.kind) ? raw.kind : 'item',
    op: ['add', 'remove', 'update'].includes(raw.op) ? raw.op : 'update',
    label: String(raw.label || ''),
    catId: raw.catId !== undefined ? String(raw.catId) : undefined,
    catName: raw.catName ? String(raw.catName) : undefined,
    itemKey: raw.itemKey !== undefined ? String(raw.itemKey) : undefined,
    itemCount: Number(raw.itemCount) || 0,
    changes: Object.keys(changes).length ? changes : undefined,
    snapshot: snapshot || undefined,
  };
}

function decodeList(value) {
  const list = [];
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      const entry = decodeEntry(decodeKey(key), value[key]);
      if (entry) list.push(entry);
    }
  }
  list.sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  return list;
}

export class HistoryClient {
  /** @param {{ workspace: import('./workspace.js').WorkspaceClient, limits?: object }} options */
  constructor({ workspace, limits = LIMITS }) {
    this.workspace = workspace;
    this.driver = workspace.driver;
    this.limits = limits;
    this.recent = new Map(); // `${docId}|${ref}` → { id, startedAt, record }
    this.warned = false;
  }

  /**
   * Mencatat patch dokumen BoQ yang baru dikirim perangkat ini.
   * @param {string} docId
   * @param {object} base pohon dokumen sebelum patch
   * @param {object} patch `diffTree(base, local)` yang dikirim kanal
   */
  record(docId, base, patch) {
    let records;
    try {
      records = summarizePatch(base, patch).filter((record) => record.kind !== 'queue');
    } catch (error) {
      console.warn('[SR Studio] Riwayat perubahan tidak dapat diringkas:', error);
      return Promise.resolve(false);
    }
    if (records.length === 0) return Promise.resolve(false);

    const now = this.driver.now();
    const who = this.workspace.who();
    const windowMs = this.limits.historyCoalesceMs;
    for (const [key, value] of this.recent) if (now - value.startedAt >= windowMs) this.recent.delete(key);

    const out = {};
    for (const record of records) {
      const key = `${docId}|${record.ref}`;
      const prev = this.recent.get(key);
      if (record.op === 'update' && prev?.record.op === 'update' && now - prev.startedAt < windowMs) {
        const changes = mergeChanges(prev.record.changes, record.changes);
        const path = this.workspace.abs(paths.itemHistoryEntry(docId, prev.id));
        if (!changes) {
          // Nilai kembali seperti semula (mis. diketik lalu dihapus) → entri dibuang.
          out[path] = null;
          this.recent.delete(key);
          continue;
        }
        const merged = { ...record, changes };
        this.recent.set(key, { ...prev, record: merged });
        out[path] = encodeEntry(merged, who, this.driver.timestamp);
        continue;
      }
      const id = this.driver.newId();
      this.recent.set(key, { id, startedAt: now, record });
      out[this.workspace.abs(paths.itemHistoryEntry(docId, id))] = encodeEntry(record, who, this.driver.timestamp);
    }
    if (isEmptyPatch(out)) return Promise.resolve(false);
    return this.driver.write(out).then(
      () => true,
      (error) => {
        if (!this.warned) {
          this.warned = true;
          console.warn('[SR Studio] Riwayat perubahan tidak tersimpan (perubahan dokumen tetap aman):', error);
        }
        return false;
      }
    );
  }

  /** Perubahan terbaru seluruh dokumen (terbaru di depan). */
  watchDoc(docId, callback, onError, { limit = this.limits.historyFeed } = {}) {
    return this.driver.listen(this.workspace.abs(paths.itemHistory(docId)), (value) => callback(decodeList(value)), onError, {
      limitToLast: limit,
    });
  }

  /** Seluruh riwayat satu item (terbaru di depan). */
  watchItem(docId, itemKey, callback, onError) {
    return this.driver.listen(this.workspace.abs(paths.itemHistory(docId)), (value) => callback(decodeList(value)), onError, {
      orderByChild: 'ref',
      equalTo: itemRef(itemKey),
    });
  }

  /** Membuang entri yang melewati masa simpan (aturan database mengizinkan Editor menghapusnya). */
  async prune(docId) {
    const path = this.workspace.abs(paths.itemHistory(docId));
    const oldest = await this.driver.readOldest(path, 100);
    // Sedikit lebih ketat daripada aturan server agar selisih jam tidak membuat tulisan ditolak.
    const cutoff = this.driver.now() - this.limits.itemHistoryRetentionMs - 60 * 1000;
    const patch = {};
    for (const key of Object.keys(oldest)) {
      if ((Number(oldest[key]?.at) || 0) < cutoff) patch[`${path}/${key}`] = null;
    }
    if (!isEmptyPatch(patch)) await this.driver.write(patch);
    return Object.keys(patch).length;
  }
}
