import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { AccessClient } from './access.js';
import { AuthService, describeAuthError, parseEmailLink } from './auth.js';
import { createMemoryStorage } from './outbox.js';
import { createLocalStore } from '../storage/localStore.js';
import { STORAGE_KEYS, WORKSPACE_ROOT } from './config.js';

const settle = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** Firebase Auth tiruan: akun disimpan di memori, status login disiarkan ke pendengar. */
function fakeAuthApi() {
  const accounts = new Map();
  const listeners = new Set();
  let current = null;
  let counter = 0;
  const emit = () => listeners.forEach((listener) => listener(current ? { ...current } : null));
  return {
    accounts,
    get current() {
      return current;
    },
    onUserChanged(listener) {
      listeners.add(listener);
      queueMicrotask(() => listener(current ? { ...current } : null));
      return () => listeners.delete(listener);
    },
    async signIn(email, password) {
      const account = accounts.get(email);
      if (!account || account.password !== password) throw Object.assign(new Error('x'), { code: 'auth/invalid-credential' });
      current = account.user;
      emit();
    },
    async signUp(email, password, displayName) {
      if (accounts.has(email)) throw Object.assign(new Error('x'), { code: 'auth/email-already-in-use' });
      counter += 1;
      const user = { uid: `u${counter}`, email, emailVerified: false, displayName };
      accounts.set(email, { password, user });
      current = user;
      emit();
    },
    async sendVerification() {},
    async refresh() {
      return current ? { ...current } : null;
    },
    async updateDisplayName() {},
    async resetPassword() {},
    async signOut() {
      current = null;
      emit();
    },
    verify(email) {
      accounts.get(email).user.emailVerified = true;
    },
    codes: new Map(),
    async applyActionCode(code) {
      const email = this.codes.get(code);
      if (!email) throw Object.assign(new Error('x'), { code: 'auth/invalid-action-code' });
      this.codes.delete(code);
      this.verify(email);
    },
    async verifyPasswordResetCode(code) {
      if (!this.codes.has(code)) throw Object.assign(new Error('x'), { code: 'auth/expired-action-code' });
      return this.codes.get(code);
    },
    async confirmPasswordReset(code, password) {
      const email = await this.verifyPasswordResetCode(code);
      accounts.get(email).password = password;
      this.codes.delete(code);
    },
  };
}

function setup({ seed = {} } = {}) {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  if (Object.keys(seed).length) server.apply(seed);
  server.rules = rules;

  const api = fakeAuthApi();
  const store = createLocalStore(createMemoryStorage());
  // Driver database selalu membawa token akun yang sedang login (seperti SDK asli).
  const accessFor = () => {
    const user = api.current;
    const auth = user ? { uid: user.uid, token: { email: user.email, email_verified: user.emailVerified } } : null;
    return new AccessClient({ driver: server.connect({ auth }) });
  };
  const service = new AuthService({
    configured: true,
    loadApi: async () => api,
    getAccess: async () => accessFor(),
    ownerEmail: DEFAULT_OWNER_EMAIL,
    store,
  });
  return { server, api, store, service, accessFor };
}

describe('AuthService: gerbang login & keanggotaan', () => {
  it('tanpa API key → unconfigured; belum login → signedOut', async () => {
    const unconfigured = new AuthService({ configured: false, loadApi: async () => null, getAccess: async () => null, ownerEmail: '' });
    unconfigured.start();
    expect(unconfigured.getSnapshot().status).toBe('unconfigured');

    const { service } = setup();
    service.start();
    await settle();
    expect(service.getSnapshot().status).toBe('signedOut');
  });

  it('daftar → wajib verifikasi email → minta akses → disetujui Master → member', async () => {
    const { service, api, server, store } = setup({
      seed: { [`${WORKSPACE_ROOT}/members/u-master`]: { role: 'master', email: DEFAULT_OWNER_EMAIL } },
    });
    service.start();
    await settle();

    expect((await service.signUp({ name: 'Budi', email: 'budi@contoh.com', password: 'pendek' })).message).toMatch(/minimal 8/);
    const created = await service.signUp({ name: 'Budi', email: 'budi@contoh.com', password: 'rahasia-123' });
    expect(created.ok).toBe(true);
    await settle();
    expect(service.getSnapshot().status).toBe('unverified');
    expect((await service.refreshVerification()).ok).toBe(false);

    api.verify('budi@contoh.com');
    expect((await service.refreshVerification()).ok).toBe(true);
    await settle();
    expect(service.getSnapshot().status).toBe('noAccess');
    expect(service.getSnapshot().isOwner).toBe(false);
    expect((await service.claimOwnership('Budi')).ok).toBe(false);

    expect((await service.requestAccess('Budi Lapangan')).ok).toBe(true);
    await settle();
    expect(service.getSnapshot().request).toMatchObject({ email: 'budi@contoh.com', name: 'Budi Lapangan' });

    // Master menyetujui dari perangkat lain.
    const masterAccess = new AccessClient({
      driver: server.connect({ auth: { uid: 'u-master', token: { email: DEFAULT_OWNER_EMAIL, email_verified: true } } }),
    });
    await masterAccess.approve(service.getSnapshot().request, 'viewer', 'Rafi');
    await settle();
    expect(service.getSnapshot()).toMatchObject({ status: 'member', member: { role: 'viewer' } });
    expect(store.get(STORAGE_KEYS.membership)).toMatchObject({ role: 'viewer' });

    // Master menaikkan peran → status sesi ikut berubah seketika.
    await masterAccess.setRole(service.getSnapshot().user.uid, 'editor');
    await settle();
    expect(service.getSnapshot().member.role).toBe('editor');

    // Akses dicabut → kembali ke noAccess, cache peran dihapus.
    await masterAccess.removeMember(service.getSnapshot().user.uid);
    await settle();
    expect(service.getSnapshot().status).toBe('noAccess');
    expect(store.get(STORAGE_KEYS.membership)).toBeNull();
  });

  it('pemilik workspace mengaktifkan dirinya sebagai Master pertama', async () => {
    const { service, api } = setup();
    service.start();
    await settle();
    await service.signUp({ name: 'Rafi', email: DEFAULT_OWNER_EMAIL, password: 'rahasia-123' });
    api.verify(DEFAULT_OWNER_EMAIL);
    await service.refreshVerification();
    await settle();
    expect(service.getSnapshot()).toMatchObject({ status: 'noAccess', isOwner: true });
    expect((await service.claimOwnership('Rafi')).ok).toBe(true);
    await settle();
    expect(service.getSnapshot()).toMatchObject({ status: 'member', member: { role: 'master' } });
  });

  it('peran tersimpan membuat aplikasi tetap terbuka saat database belum terjangkau', async () => {
    const { api, store } = setup();
    api.accounts.set('budi@contoh.com', { password: 'x', user: { uid: 'u9', email: 'budi@contoh.com', emailVerified: true, displayName: 'Budi' } });
    store.set(STORAGE_KEYS.membership, { uid: 'u9', role: 'client' }); // cache versi 4.0
    const offline = new AuthService({
      configured: true,
      loadApi: async () => api,
      getAccess: () => new Promise(() => {}), // database tidak pernah tersambung
      ownerEmail: DEFAULT_OWNER_EMAIL,
      store,
    });
    offline.start();
    await settle();
    await api.signIn('budi@contoh.com', 'x');
    await settle();
    expect(offline.getSnapshot()).toMatchObject({ status: 'member', member: { role: 'viewer' }, offlineMember: true });

    await offline.signOut();
    await settle();
    expect(offline.getSnapshot().status).toBe('signedOut');
    expect(store.get(STORAGE_KEYS.membership)).toBeNull();
  });

  it('tautan email: verifikasi sekali pakai memperbarui sesi; atur ulang sandi memeriksa kode', async () => {
    const { service, api } = setup();
    service.start();
    await settle();
    await service.signUp({ name: 'Budi', email: 'budi@contoh.com', password: 'rahasia-123' });
    await settle();
    expect(service.getSnapshot().status).toBe('unverified');

    api.codes.set('kode-verifikasi', 'budi@contoh.com');
    expect((await service.applyEmailVerification('kode-verifikasi')).ok).toBe(true);
    await settle();
    expect(service.getSnapshot().status).toBe('noAccess');
    const reused = await service.applyEmailVerification('kode-verifikasi');
    expect(reused.ok).toBe(false);
    expect(reused.message).toMatch(/TERBARU/);

    expect((await service.checkPasswordResetCode('tidak-ada')).message).toMatch(/kedaluwarsa/);
    api.codes.set('kode-reset', 'budi@contoh.com');
    expect(await service.checkPasswordResetCode('kode-reset')).toMatchObject({ ok: true, email: 'budi@contoh.com' });
    expect((await service.confirmPasswordReset('kode-reset', 'pendek')).ok).toBe(false);
    expect((await service.confirmPasswordReset('kode-reset', 'sandi-baru-123')).ok).toBe(true);
    expect(api.accounts.get('budi@contoh.com').password).toBe('sandi-baru-123');
  });

  it('mengenali tautan email yang ditempel (utuh, tanpa skema, atau dengan spasi)', () => {
    const link =
      'https://sr-tool-94937.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=AbC_12-x&apiKey=AQ.Ab8&lang=id';
    expect(parseEmailLink(link)).toEqual({ mode: 'verifyEmail', code: 'AbC_12-x' });
    expect(parseEmailLink(`  ${link}\n`)).toEqual({ mode: 'verifyEmail', code: 'AbC_12-x' });
    expect(parseEmailLink('sr-tool-94937.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=Z9')).toEqual({ mode: 'resetPassword', code: 'Z9' });
    expect(parseEmailLink('https://contoh.com/tanpa-kode')).toBeNull();
    expect(parseEmailLink('')).toBeNull();
  });

  it('menerjemahkan galat Firebase Auth ke pesan yang jelas', () => {
    expect(describeAuthError({ code: 'auth/invalid-credential' })).toMatch(/salah/);
    expect(describeAuthError({ code: 'auth/operation-not-allowed' })).toMatch(/Sign-in method/);
    expect(describeAuthError(new Error('PERMISSION_DENIED: x'))).toMatch(/Ditolak server/);
  });
});
