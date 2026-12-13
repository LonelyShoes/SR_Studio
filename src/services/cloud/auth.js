/**
 * AuthService — sesi login Firebase Authentication + keanggotaan workspace → status gerbang UI.
 *
 * Status (`snapshot.status`):
 *   unconfigured  VITE_FIREBASE_API_KEY belum diisi
 *   loading       SDK / sesi login sedang dimuat
 *   signedOut     belum masuk
 *   unverified    sudah masuk, email belum diverifikasi (Security Rules mensyaratkan email terverifikasi)
 *   checking      memeriksa keanggotaan di database
 *   noAccess      akun valid tetapi belum menjadi anggota (minta akses / pemilik mengaktifkan Master)
 *   member        anggota → aplikasi dibuka dengan `member.role`
 *   error         gagal memuat (pesan di `snapshot.error`)
 *
 * Peran terakhir disimpan di perangkat sehingga aplikasi tetap bisa dibuka saat offline; peran
 * sebenarnya selalu ditegakkan server lewat Security Rules.
 */

import { getCachedMembership, setCachedMembership } from './identity.js';

const INITIAL = Object.freeze({
  status: 'loading',
  user: null,
  member: null,
  request: null,
  isOwner: false,
  error: null,
  offlineMember: false,
});

const AUTH_ERRORS = {
  'auth/invalid-credential': 'Email atau kata sandi salah.',
  'auth/wrong-password': 'Email atau kata sandi salah.',
  'auth/user-not-found': 'Email atau kata sandi salah.',
  'auth/invalid-email': 'Format email tidak valid.',
  'auth/missing-password': 'Masukkan kata sandi.',
  'auth/email-already-in-use': 'Email ini sudah terdaftar. Silakan masuk atau gunakan "Lupa kata sandi".',
  'auth/weak-password': 'Kata sandi terlalu lemah (minimal 8 karakter).',
  'auth/too-many-requests': 'Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.',
  'auth/network-request-failed': 'Tidak ada koneksi internet.',
  'auth/user-disabled': 'Akun ini dinonaktifkan oleh pengelola.',
  'auth/operation-not-allowed':
    'Login email/kata sandi belum diaktifkan di Firebase Console (Authentication → Sign-in method).',
  'auth/api-key-not-valid': 'Konfigurasi Firebase (API key) tidak valid.',
  'auth/invalid-api-key': 'Konfigurasi Firebase (API key) tidak valid.',
  'auth/unauthorized-domain': 'Domain aplikasi ini belum diizinkan di Firebase Authentication.',
};

export function describeAuthError(error) {
  const code = error?.code || '';
  if (AUTH_ERRORS[code]) return AUTH_ERRORS[code];
  if (code.startsWith('auth/api-key')) return AUTH_ERRORS['auth/invalid-api-key'];
  if (/permission[_ ]denied/i.test(`${code} ${error?.message || ''}`)) {
    return 'Ditolak server: akun ini tidak memiliki izin untuk tindakan tersebut.';
  }
  return error?.message || String(error || 'Terjadi kesalahan.');
}

/**
 * Mengambil `mode` & `oobCode` dari tautan email Firebase yang ditempel pengguna. Halaman bawaan
 * Firebase gagal di proyek ini (apiKey di tautan ditolak API) dan URL aksi template tidak bisa diubah,
 * jadi tautan diproses oleh halaman aksi aplikasi sendiri.
 * @returns {{ mode: string, code: string } | null}
 */
export function parseEmailLink(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  let params;
  try {
    params = new URL(raw).searchParams;
  } catch {
    params = new URLSearchParams(raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : raw);
  }
  const mode = params.get('mode');
  const code = params.get('oobCode');
  return mode && code ? { mode, code } : null;
}

/** Pesan untuk kode tautan email yang tidak bisa dipakai. */
export function describeActionError(error) {
  const code = error?.code || '';
  if (code === 'auth/invalid-action-code') {
    return 'Tautan ini sudah tidak berlaku atau sudah pernah dipakai. Minta tautan baru dari aplikasi (hanya tautan di email TERBARU yang berlaku).';
  }
  if (code === 'auth/expired-action-code') return 'Tautan ini sudah kedaluwarsa. Minta tautan baru dari aplikasi.';
  return describeAuthError(error);
}

const MIN_PASSWORD = 8;

export class AuthService {
  /**
   * @param {object} options
   * @param {boolean} options.configured
   * @param {() => Promise<ReturnType<import('./firebaseApp.js').createAuthApi>>} options.loadApi
   * @param {() => Promise<import('./access.js').AccessClient>} options.getAccess
   * @param {string} options.ownerEmail
   * @param {object} [options.store] penyimpanan lokal (cache peran)
   */
  constructor({ configured, loadApi, getAccess, ownerEmail, store }) {
    this.configured = configured;
    this.loadApi = loadApi;
    this.getAccess = getAccess;
    this.ownerEmail = String(ownerEmail || '').toLowerCase();
    this.store = store;
    this.snapshot = INITIAL;
    this.listeners = new Set();
    this.api = null;
    this.watchers = [];
    this.generation = 0;
    this.started = false;
  }

  subscribe = (listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  #set(partial) {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const listener of [...this.listeners]) listener();
  }

  start() {
    if (this.started) return;
    this.started = true;
    if (!this.configured) {
      this.#set({ status: 'unconfigured' });
      return;
    }
    this.apiPromise = this.loadApi()
      .then((api) => {
        this.api = api;
        api.onUserChanged((user) => this.#onUser(user));
        return api;
      })
      .catch((error) => {
        this.started = false;
        this.apiPromise = null;
        this.#set({ status: 'error', error: `Layanan login gagal dimuat: ${describeAuthError(error)}` });
        throw error;
      });
    this.apiPromise.catch(() => {});
  }

  /** Menunggu SDK login siap (dipakai halaman tautan email yang dibuka langsung). */
  async #ensureApi() {
    if (this.api) return this.api;
    if (!this.configured) throw new Error('Login belum dikonfigurasi (VITE_FIREBASE_API_KEY).');
    this.start();
    if (!this.apiPromise) throw new Error('Layanan login belum siap. Periksa koneksi internet.');
    return this.apiPromise;
  }

  #stopWatchers() {
    for (const stop of this.watchers.splice(0)) stop();
  }

  #onUser(user) {
    this.generation += 1;
    this.#stopWatchers();
    if (!user) {
      this.#set({ ...INITIAL, status: 'signedOut' });
      return;
    }
    const isOwner = Boolean(user.email) && user.email.toLowerCase() === this.ownerEmail;
    if (!user.emailVerified) {
      this.#set({ ...INITIAL, status: 'unverified', user, isOwner });
      return;
    }

    const cached = getCachedMembership(user.uid, this.store);
    this.#set({
      ...INITIAL,
      user,
      isOwner,
      status: cached ? 'member' : 'checking',
      member: cached ? { uid: user.uid, role: cached.role, email: user.email, name: user.displayName } : null,
      offlineMember: Boolean(cached),
    });
    this.#watchAccess(user, this.generation);
  }

  async #watchAccess(user, generation) {
    let access;
    try {
      access = await this.getAccess();
    } catch (error) {
      if (generation !== this.generation) return;
      if (this.snapshot.status !== 'member') {
        this.#set({ status: 'error', error: `Database belum dapat dihubungi: ${describeAuthError(error)}` });
      }
      return;
    }
    if (generation !== this.generation) return;

    const onError = (error) => {
      if (generation !== this.generation) return;
      // Dengan peran tersimpan aplikasi tetap terbuka (mode offline); tanpa itu tampilkan galat.
      if (this.snapshot.status !== 'member') this.#set({ status: 'error', error: describeAuthError(error) });
    };

    this.watchers.push(
      access.watchMembership(
        user.uid,
        (member) => {
          if (generation !== this.generation) return;
          setCachedMembership(member, this.store);
          if (member) this.#set({ status: 'member', member, offlineMember: false, error: null });
          else this.#set({ status: 'noAccess', member: null, offlineMember: false, error: null });
        },
        onError
      ),
      access.watchOwnRequest(
        user.uid,
        (request) => {
          if (generation === this.generation) this.#set({ request });
        },
        () => {}
      )
    );
  }

  /* ---------------------------------------------------------------- Tindakan */

  async #run(task, describe = describeAuthError) {
    try {
      const message = await task();
      return { ok: true, message: message || '' };
    } catch (error) {
      return { ok: false, message: describe(error) };
    }
  }

  #requireApi() {
    if (!this.api) throw new Error('Layanan login belum siap. Periksa koneksi internet.');
    return this.api;
  }

  signIn(email, password) {
    return this.#run(() => this.#requireApi().signIn(String(email || '').trim(), String(password || '')));
  }

  signUp({ name, email, password }) {
    return this.#run(async () => {
      const cleanName = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      if (!cleanName) throw new Error('Isi nama Anda (terlihat oleh pengguna lain).');
      if (String(password || '').length < MIN_PASSWORD) throw Object.assign(new Error('weak'), { code: 'auth/weak-password' });
      await this.#requireApi().signUp(String(email || '').trim(), String(password), cleanName);
      return 'Akun dibuat. Kami mengirim tautan verifikasi ke email Anda.';
    });
  }

  resetPassword(email) {
    return this.#run(async () => {
      const clean = String(email || '').trim();
      if (!clean) throw new Error('Isi email akun Anda terlebih dahulu.');
      await this.#requireApi().resetPassword(clean);
      return `Tautan atur ulang kata sandi dikirim ke ${clean} (bila email tersebut terdaftar).`;
    });
  }

  resendVerification() {
    return this.#run(async () => {
      await this.#requireApi().sendVerification();
      return 'Email verifikasi dikirim ulang. Periksa juga folder spam.';
    });
  }

  /** Dipanggil setelah pengguna mengeklik tautan verifikasi di emailnya. */
  refreshVerification() {
    return this.#run(async () => {
      const user = await this.#requireApi().refresh();
      if (!user?.emailVerified) throw new Error('Email belum terverifikasi. Buka tautan di email Anda lalu coba lagi.');
      this.#onUser(user);
      return 'Email terverifikasi.';
    });
  }

  /* ---------------------------------------------------------------- Tautan dari email */

  /** Menerapkan kode verifikasi email; bila akun yang sama sedang masuk di browser ini, statusnya diperbarui. */
  applyEmailVerification(code) {
    return this.#run(async () => {
      const api = await this.#ensureApi();
      await api.applyActionCode(String(code || ''));
      const user = await api.refresh().catch(() => null);
      if (user) this.#onUser(user);
      return 'Email berhasil diverifikasi.';
    }, describeActionError);
  }

  /** @returns {Promise<{ ok: boolean, message: string, email?: string }>} */
  async checkPasswordResetCode(code) {
    try {
      const api = await this.#ensureApi();
      const email = await api.verifyPasswordResetCode(String(code || ''));
      return { ok: true, message: '', email };
    } catch (error) {
      return { ok: false, message: describeActionError(error) };
    }
  }

  confirmPasswordReset(code, password) {
    return this.#run(async () => {
      if (String(password || '').length < MIN_PASSWORD) throw Object.assign(new Error('weak'), { code: 'auth/weak-password' });
      await (await this.#ensureApi()).confirmPasswordReset(String(code || ''), String(password));
      return 'Kata sandi baru tersimpan. Silakan masuk dengan kata sandi tersebut.';
    }, describeActionError);
  }

  requestAccess(name) {
    return this.#run(async () => {
      const { user } = this.snapshot;
      if (!user) throw new Error('Masuk terlebih dahulu.');
      const access = await this.getAccess();
      await access.requestAccess({ uid: user.uid, email: user.email, name: String(name || user.displayName || '').trim() });
      return 'Permintaan akses terkirim. Tunggu persetujuan Master.';
    });
  }

  cancelRequest() {
    return this.#run(async () => {
      const { user } = this.snapshot;
      if (!user) return '';
      await (await this.getAccess()).cancelRequest(user.uid);
      return 'Permintaan akses dibatalkan.';
    });
  }

  claimOwnership(name) {
    return this.#run(async () => {
      const { user, isOwner } = this.snapshot;
      if (!user || !isOwner) throw new Error('Hanya akun pemilik workspace yang dapat mengaktifkan Master pertama.');
      await (await this.getAccess()).claimOwnership({ uid: user.uid, email: user.email, name: name || user.displayName });
      return 'Akun Anda aktif sebagai Master.';
    });
  }

  updateDisplayName(name) {
    if (!this.api) return Promise.resolve();
    return this.api.updateDisplayName(name).catch(() => {});
  }

  async signOut() {
    setCachedMembership(null, this.store);
    if (this.api) await this.api.signOut();
  }
}
