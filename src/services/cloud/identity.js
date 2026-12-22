/**
 * Identitas perangkat & sesi.
 *
 * Akun & peran berasal dari Firebase Authentication + `members/<uid>` di database (lihat
 * `access.js` dan `rulesSpec.js`). Modul ini hanya mengurus id perangkat (dipakai untuk presence,
 * kepemilikan draf, dan titik sinkron lokal) serta nama tampilan.
 */

import { STORAGE_KEYS } from './config.js';
import { randomHex } from './crypto.js';
import { localStore } from '../storage/localStore.js';

/** Peran workspace. 'client' (versi 4.0) setara Peninjau dan dinormalkan oleh `normalizeRole`. */
export const ROLES = Object.freeze({ master: 'master', editor: 'editor', viewer: 'viewer' });

export const ROLE_LABELS = Object.freeze({ master: 'Master', editor: 'Editor', viewer: 'Peninjau', lapangan: 'Tim Lapangan' });
/** Peran khusus per proyek: melihat proyek + mengirim laporan lapangan, tanpa mengubah RAB/jadwal. */
export const FIELD_ROLE = 'lapangan';

export function normalizeRole(role) {
  if (role === ROLES.master || role === ROLES.editor || role === ROLES.viewer) return role;
  if (role === 'client') return ROLES.viewer;
  return null;
}

export const isRole = (role) => normalizeRole(role) !== null;

export const isProjectRole = (role) => role === ROLES.editor || role === ROLES.viewer || role === FIELD_ROLE;

/**
 * Peran efektif sebuah akun pada satu proyek.
 * @param {string|null} workspaceRole  peran default (`members/<uid>/role`)
 * @param {string|undefined} override  pengecualian `projectAccess/<proyek>/<uid>`
 */
export function effectiveProjectRole(workspaceRole, override) {
  const role = normalizeRole(workspaceRole);
  if (!role) return null;
  if (role === ROLES.master) return ROLES.master;
  return isProjectRole(override) ? override : role;
}

export const canEditRole = (role) => role === ROLES.master || role === ROLES.editor;
/** Boleh membuat laporan lapangan di proyek: Master, Editor, atau Tim Lapangan proyek itu. */
export const canReportRole = (role) => canEditRole(role) || role === FIELD_ROLE;

let cachedClientId = null;
const sessionSuffix = randomHex(3);

/** Id perangkat yang menetap (per browser). */
export function getClientId(store = localStore) {
  if (cachedClientId) return cachedClientId;
  let id = store.getRaw(STORAGE_KEYS.clientId);
  if (!id || !/^[a-z0-9]{8,32}$/.test(id)) {
    id = randomHex(8);
    store.setRaw(STORAGE_KEYS.clientId, id);
  }
  cachedClientId = id;
  return id;
}

/** Id sesi (per tab/pemuatan halaman) — dipakai untuk presence. */
export const getSessionId = (store = localStore) => `${getClientId(store)}-${sessionSuffix}`;

export function defaultDisplayName(role, clientId = getClientId()) {
  const tag = clientId.slice(-4).toUpperCase();
  return `${ROLE_LABELS[normalizeRole(role)] || 'Pengguna'} ${tag}`;
}

export const cleanDisplayName = (name) => String(name || '').trim().replace(/\s+/g, ' ').slice(0, 40);

export function getStoredDisplayName(store = localStore) {
  const name = store.getRaw(STORAGE_KEYS.displayName);
  return typeof name === 'string' ? name.trim().slice(0, 40) : '';
}

export function setStoredDisplayName(name, store = localStore) {
  const clean = cleanDisplayName(name);
  if (clean) store.setRaw(STORAGE_KEYS.displayName, clean);
  else store.remove(STORAGE_KEYS.displayName);
  return clean;
}

/** Membersihkan sisa peran versi tanpa akun (dipilih di perangkat, tidak lagi berlaku). */
export function clearLegacyRole(store = localStore) {
  store.remove(STORAGE_KEYS.role);
  store.remove(STORAGE_KEYS.legacyMasterDevice);
  store.remove(STORAGE_KEYS.legacyCloudConfig);
  store.remove(STORAGE_KEYS.legacyActiveOtp);
  store.remove(STORAGE_KEYS.legacyUsedOtps);
  store.remove('sr_studio_master_otp_v3');
  store.remove('sr_studio_master_otp_v4');
}

/** Peran terakhir yang diketahui untuk akun ini (agar aplikasi tetap bisa dibuka saat offline). */
export function getCachedMembership(uid, store = localStore) {
  const cached = store.get(STORAGE_KEYS.membership);
  return cached && cached.uid === uid && isRole(cached.role) ? { ...cached, role: normalizeRole(cached.role) } : null;
}

export function setCachedMembership(membership, store = localStore) {
  if (membership && membership.uid && isRole(membership.role)) {
    store.set(STORAGE_KEYS.membership, { uid: membership.uid, role: normalizeRole(membership.role) });
  } else {
    store.remove(STORAGE_KEYS.membership);
  }
}
