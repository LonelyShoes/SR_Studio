/**
 * Harness uji browser (HANYA dimuat bila build memakai VITE_E2E_HARNESS=1).
 *
 * Mengganti Firebase dengan server memori + simulator Security Rules + akun tiruan, sehingga UI
 * setelah login bisa diuji di browser sungguhan tanpa menyentuh Firebase produksi.
 * Akun dipilih lewat query `?as=master|editor|viewer|lapangan` (bawaan: master).
 *
 * Data awal:
 *   - Proyek A & Proyek B (tersimpan).
 *   - Vina (Peninjau) mendapat akses Editor di Proyek A.
 *   - Edi (Editor) dibatasi menjadi Peninjau di Proyek B.
 *   - Pak Mandor (Peninjau) menjadi Tim Lapangan di Proyek A.
 */

import { MemoryServer } from '../drivers/memoryDriver.js';
import { createRulesEngine } from './rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from '../rulesSpec.js';
import { WorkspaceClient } from '../workspace.js';
import { Outbox } from '../outbox.js';
import { WORKSPACE_ROOT } from '../config.js';
import { blankState, ensureOrder } from '../../../utils/normalize.js';

export const E2E_USERS = Object.freeze({
  master: { uid: 'e2e-master', email: DEFAULT_OWNER_EMAIL, displayName: 'Rafi (Master)', role: 'master' },
  editor: { uid: 'e2e-editor', email: 'edi@contoh.com', displayName: 'Edi (Editor)', role: 'editor' },
  viewer: { uid: 'e2e-viewer', email: 'vina@contoh.com', displayName: 'Vina (Peninjau)', role: 'viewer' },
  lapangan: { uid: 'e2e-field', email: 'mandor@contoh.com', displayName: 'Pak Mandor', role: 'viewer' },
});

function project(name, volume) {
  const state = blankState('2026-12-01');
  state.project.name = name;
  state.project.client = 'Klien Uji';
  state.categories[0].items[0].volume = volume;
  return ensureOrder(state);
}

export function createHarness(search = globalThis.location?.search || '') {
  const key = new URLSearchParams(search).get('as');
  const user = E2E_USERS[key] || E2E_USERS.master;
  const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;

  const server = new MemoryServer();
  const seedDriver = server.connect();
  const seed = new WorkspaceClient({
    driver: seedDriver,
    outbox: new Outbox({ prefix: 'e2e-seed' }),
    getIdentity: () => ({ id: 'seed', uid: E2E_USERS.master.uid, sessionId: 'seed', name: 'Rafi (Master)', role: 'master' }),
  });
  const members = {};
  for (const member of Object.values(E2E_USERS)) {
    members[abs(`members/${member.uid}`)] = { role: member.role, email: member.email, name: member.displayName };
  }
  server.apply(members);
  const a = seed.createProject({ id: 'proj_e2e_a', state: project('Proyek A', 3) });
  const b = seed.createProject({ id: 'proj_e2e_b', state: project('Proyek B', 5) });
  server.apply({
    [abs(`projectAccess/${a.id}/${E2E_USERS.viewer.uid}`)]: 'editor',
    [abs(`projectAccess/${b.id}/${E2E_USERS.editor.uid}`)]: 'viewer',
    [abs(`projectAccess/${a.id}/${E2E_USERS.lapangan.uid}`)]: 'lapangan',
  });
  server.rules = createRulesEngine(buildRules());

  const auth = { uid: user.uid, token: { email: user.email, email_verified: true } };
  const driver = server.connect({ auth });
  const described = { uid: user.uid, email: user.email, emailVerified: true, displayName: user.displayName };

  const authApi = {
    onUserChanged(callback) {
      queueMicrotask(() => callback(described));
      return () => {};
    },
    currentUser: () => described,
    async signIn() {},
    async signUp() {},
    async sendVerification() {},
    async refresh() {
      return described;
    },
    async updateDisplayName() {},
    async resetPassword() {},
    async applyActionCode() {},
    async verifyPasswordResetCode() {
      return user.email;
    },
    async confirmPasswordReset() {},
    async signOut() {},
  };

  // Akses dari konsol browser untuk pemeriksaan uji (mis. membaca isi server).
  globalThis.__SR_E2E__ = { server, user };
  return { driver, authApi, server, user };
}
