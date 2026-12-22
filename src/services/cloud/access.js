/**
 * AccessClient — keanggotaan workspace di atas driver RTDB.
 *
 *   members/<uid>   { role: 'master' | 'editor' | 'viewer', email, name, addedAt, addedBy }  (ditulis Master)
 *                   peran default workspace; pengecualian per proyek ada di projectAccess (workspace.js)
 *   requests/<uid>  { email, name, at }   permintaan akses dari akun ber-email terverifikasi
 *   accessRequests/<uid>/<proyek>  { role, name, email, projectName, at, status?, decidedAt?, decidedBy? }
 *                   permintaan akses Editor/Tim Lapangan pada satu proyek (satu ketukan); Master memutuskan
 *
 * Semua batasan (siapa boleh menulis apa) ditegakkan oleh Security Rules (`rulesSpec.js`);
 * kelas ini hanya membentuk tulisan yang benar dan menerjemahkan datanya untuk UI.
 */

import { WORKSPACE_ROOT } from './config.js';
import { decodeKey, paths } from './keys.js';
import { isPlainObject, sanitizeTree } from './tree.js';
import { isRole, normalizeRole } from './identity.js';

const text = (value, max = 80) => String(value ?? '').trim().slice(0, max);

function toMember(uid, value) {
  if (!isPlainObject(value) || !isRole(value.role)) return null;
  return {
    uid,
    role: normalizeRole(value.role),
    legacyRole: value.role === 'client',
    email: text(value.email, 120),
    name: text(value.name, 60),
    addedAt: Number(value.addedAt) || 0,
    addedBy: text(value.addedBy, 60),
  };
}

function toRequest(uid, value) {
  if (!isPlainObject(value)) return null;
  return { uid, email: text(value.email, 120), name: text(value.name, 60), at: Number(value.at) || 0 };
}

export const PROJECT_REQUEST_ROLES = Object.freeze(['editor', 'lapangan']);

function toProjectRequest(uid, projectId, value) {
  if (!isPlainObject(value) || !PROJECT_REQUEST_ROLES.includes(value.role)) return null;
  return {
    key: `${uid}/${projectId}`,
    uid,
    projectId,
    role: value.role,
    name: text(value.name, 60),
    email: text(value.email, 120),
    projectName: text(value.projectName, 120),
    at: Number(value.at) || 0,
    status: value.status === 'approved' || value.status === 'rejected' ? value.status : 'pending',
    decidedAt: Number(value.decidedAt) || 0,
    decidedBy: text(value.decidedBy, 60),
  };
}

function projectRequestList(uid, value) {
  if (!isPlainObject(value)) return [];
  return Object.keys(value)
    .map((key) => toProjectRequest(uid, decodeKey(key), value[key]))
    .filter(Boolean);
}

export class AccessClient {
  constructor({ driver, root = WORKSPACE_ROOT }) {
    this.driver = driver;
    this.root = root;
  }

  abs(relative) {
    return `${this.root}/${relative}`;
  }

  /* ---------------------------------------------------------------- Akun sendiri */

  /** @param {(member: ReturnType<typeof toMember>) => void} callback  null = bukan anggota */
  watchMembership(uid, callback, onError) {
    return this.driver.listen(this.abs(paths.member(uid)), (value) => callback(toMember(uid, value)), onError);
  }

  watchOwnRequest(uid, callback, onError) {
    return this.driver.listen(this.abs(paths.request(uid)), (value) => callback(toRequest(uid, value)), onError);
  }

  requestAccess({ uid, email, name }) {
    return this.driver.write({
      [this.abs(paths.request(uid))]: { email, name: text(name, 60) || email, at: this.driver.timestamp },
    });
  }

  cancelRequest(uid) {
    return this.driver.write({ [this.abs(paths.request(uid))]: null });
  }

  /** Pemilik workspace (email terverifikasi sesuai Security Rules) mengaktifkan dirinya sebagai Master. */
  claimOwnership({ uid, email, name }) {
    return this.driver.write({
      [this.abs(paths.member(uid))]: sanitizeTree({
        role: 'master',
        email,
        name: text(name, 60),
        addedAt: this.driver.timestamp,
        addedBy: 'Pemilik workspace',
      }),
      [this.abs(paths.request(uid))]: null,
    });
  }

  /* ---------------------------------------------------------------- Pengelolaan (Master) */

  watchMembers(callback, onError) {
    return this.driver.listen(
      this.abs(paths.members),
      (value) => {
        const list = [];
        if (isPlainObject(value)) {
          for (const key of Object.keys(value)) {
            const member = toMember(decodeKey(key), value[key]);
            if (member) list.push(member);
          }
        }
        const order = { master: 0, editor: 1, viewer: 2 };
        list.sort((a, b) => order[a.role] - order[b.role] || a.name.localeCompare(b.name));
        callback(list);
      },
      onError
    );
  }

  watchRequests(callback, onError) {
    return this.driver.listen(
      this.abs(paths.requests),
      (value) => {
        const list = [];
        if (isPlainObject(value)) {
          for (const key of Object.keys(value)) {
            const request = toRequest(decodeKey(key), value[key]);
            if (request) list.push(request);
          }
        }
        list.sort((a, b) => a.at - b.at);
        callback(list);
      },
      onError
    );
  }

  approve(request, role, approvedBy) {
    if (!isRole(role) || role === 'client') throw new Error('Peran tidak dikenal.');
    return this.driver.write({
      [this.abs(paths.member(request.uid))]: sanitizeTree({
        role,
        email: request.email,
        name: text(request.name, 60),
        addedAt: this.driver.timestamp,
        addedBy: text(approvedBy, 60),
      }),
      [this.abs(paths.request(request.uid))]: null,
    });
  }

  reject(uid) {
    return this.driver.write({ [this.abs(paths.request(uid))]: null });
  }

  /* ---------------------------------------------------------------- Permintaan akses proyek */

  /** Master: semua permintaan akses proyek (terbaru di depan). */
  watchProjectRequests(callback, onError) {
    return this.driver.listen(
      this.abs(paths.accessRequests),
      (value) => {
        const list = [];
        if (isPlainObject(value)) for (const uidKey of Object.keys(value)) list.push(...projectRequestList(decodeKey(uidKey), value[uidKey]));
        list.sort((a, b) => b.at - a.at);
        callback(list);
      },
      onError
    );
  }

  /** Permintaan milik sendiri (status menunggu/disetujui/ditolak). */
  watchOwnProjectRequests(uid, callback, onError) {
    return this.driver.listen(
      this.abs(paths.accessRequestsOf(uid)),
      (value) => callback(projectRequestList(uid, value).sort((a, b) => b.at - a.at)),
      onError
    );
  }

  /** Satu ketukan: meminta peran Editor/Tim Lapangan di satu proyek (menimpa permintaan sebelumnya). */
  requestProjectAccess({ uid, email, name, projectId, projectName, role = 'editor' }) {
    if (!PROJECT_REQUEST_ROLES.includes(role)) throw new Error('Peran permintaan tidak dikenal.');
    return this.driver.write({
      [this.abs(paths.accessRequest(uid, projectId))]: sanitizeTree({
        role,
        name: text(name, 60) || text(email, 60) || 'Anggota',
        email: text(email, 120) || undefined,
        projectName: text(projectName, 120) || undefined,
        at: this.driver.timestamp,
      }),
    });
  }

  /** Membatalkan permintaan / menutup pemberitahuan keputusan. */
  clearProjectRequest(uid, projectId) {
    return this.driver.write({ [this.abs(paths.accessRequest(uid, projectId))]: null });
  }

  /** Master: menyetujui → pengecualian peran proyek ditetapkan, permintaan ditandai disetujui. */
  approveProjectRequest(request, decidedBy) {
    const base = this.abs(paths.accessRequest(request.uid, request.projectId));
    return this.driver.write({
      [this.abs(paths.projectAccessOf(request.projectId, request.uid))]: request.role,
      [`${base}/status`]: 'approved',
      [`${base}/decidedAt`]: this.driver.timestamp,
      [`${base}/decidedBy`]: text(decidedBy, 60) || 'Master',
    });
  }

  rejectProjectRequest(request, decidedBy) {
    const base = this.abs(paths.accessRequest(request.uid, request.projectId));
    return this.driver.write({
      [`${base}/status`]: 'rejected',
      [`${base}/decidedAt`]: this.driver.timestamp,
      [`${base}/decidedBy`]: text(decidedBy, 60) || 'Master',
    });
  }

  /** Mengubah peran default workspace ('master' | 'editor' | 'viewer'). */
  setRole(uid, role) {
    if (!isRole(role) || role === 'client') throw new Error('Peran tidak dikenal.');
    return this.driver.write({ [`${this.abs(paths.member(uid))}/role`]: role });
  }

  /** Mencabut keanggotaan beserta seluruh pengecualian aksesnya di tiap proyek. */
  removeMember(uid, projectIds = []) {
    const patch = { [this.abs(paths.member(uid))]: null, [this.abs(paths.accessRequestsOf(uid))]: null };
    for (const id of projectIds) patch[this.abs(paths.projectAccessOf(id, uid))] = null;
    return this.driver.write(patch);
  }

  /**
   * Migrasi model OTP (4.0) → peran per proyek (dijalankan perangkat Master, idempoten):
   * anggota 'client' menjadi Peninjau ('viewer'); sisa kode OTP & izin tulis dihapus.
   * @returns {Promise<{ converted: number, cleaned: boolean }>}
   */
  async migrateLegacyAccess() {
    const [members, security, grants] = await Promise.all([
      this.driver.read(this.abs(paths.members)),
      this.driver.read(this.abs(paths.legacySecurity)),
      this.driver.read(this.abs(paths.legacyGrants)),
    ]);
    const patch = {};
    let converted = 0;
    if (isPlainObject(members)) {
      for (const key of Object.keys(members)) {
        if (members[key]?.role === 'client') {
          patch[`${this.abs(paths.members)}/${key}/role`] = 'viewer';
          converted += 1;
        }
      }
    }
    const cleaned = security != null || grants != null;
    if (security != null) patch[this.abs(paths.legacySecurity)] = null;
    if (grants != null) patch[this.abs(paths.legacyGrants)] = null;
    if (Object.keys(patch).length) await this.driver.write(patch);
    return { converted, cleaned };
  }
}
