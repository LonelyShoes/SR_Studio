import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { MonitorClient } from './monitor.js';
import { paths } from './keys.js';
import { WORKSPACE_ROOT } from './config.js';

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
const authOf = (uid, email) => ({ uid, token: { email, email_verified: true } });
const OWNER = authOf('u-owner', DEFAULT_OWNER_EMAIL);
const EDITOR = authOf('u-editor', 'edi@contoh.com');
const STRANGER = authOf('u-stranger', 'orang@lain.com');

function setup() {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  server.apply({
    [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' },
    [abs('members/u-editor')]: { role: 'editor', email: 'edi@contoh.com', name: 'Edi' },
  });
  server.rules = rules;
  return server;
}

function device(server, auth, { role = 'viewer', name = 'Pengguna' } = {}) {
  const driver = server.connect({ auth });
  const workspace = new WorkspaceClient({
    driver,
    outbox: new Outbox({ prefix: `outbox-${auth.uid}` }),
    getIdentity: () => ({ id: `dev-${auth.uid}`, uid: auth.uid, sessionId: `s-${auth.uid}`, name, role }),
    readTimeoutMs: 200,
  });
  return { driver, monitor: new MonitorClient({ workspace }) };
}

const denied = (promise) => expect(promise).rejects.toThrow(/PERMISSION_DENIED/);
const latest = async (subscribe) => {
  let value;
  const stop = subscribe((next) => {
    value = next;
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  stop();
  return value;
};

describe('Laporan error + Security Rules', () => {
  it('anggota menambah atas nama sendiri; hanya Master membaca & menghapus', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });

    await editor.monitor.report({ message: 'TypeError: x is undefined', stack: 'at f (a.js:1:1)', kind: 'render', version: '4.17.0', route: '#/proyek/p/rab', ua: 'Chrome' });
    const list = await latest((cb) => master.monitor.watch(cb));
    expect(list).toEqual([expect.objectContaining({ message: 'TypeError: x is undefined', kind: 'render', version: '4.17.0', uid: EDITOR.uid, name: 'Edi', route: '#/proyek/p/rab' })]);

    await expect(editor.driver.read(abs(paths.errors))).rejects.toThrow(/PERMISSION_DENIED/);
    await denied(editor.driver.write({ [abs(paths.errorEntry(list[0].id))]: null }));
    await denied(editor.driver.write({ [abs(`${paths.errorEntry(list[0].id)}/message`)]: 'diubah' }));
    await denied(editor.driver.write({ [abs(paths.errorEntry('palsu'))]: { at: { '.sv': 'timestamp' }, message: 'x', uid: OWNER.uid } }));
    await denied(editor.driver.write({ [abs(paths.errorEntry('besar'))]: { at: { '.sv': 'timestamp' }, message: 'x'.repeat(501), uid: EDITOR.uid } }));
    await denied(device(server, STRANGER).monitor.report({ message: 'bukan anggota' }));

    await master.monitor.remove([list[0].id]);
    expect(await latest((cb) => master.monitor.watch(cb))).toEqual([]);
  });

  it('Master membuang error yang melewati masa simpan', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const rules = server.rules;
    server.rules = null;
    server.apply({
      [abs(paths.errorEntry('e1'))]: { at: 1000, message: 'lama', uid: EDITOR.uid },
      [abs(paths.errorEntry('e2'))]: { at: Date.now(), message: 'baru', uid: EDITOR.uid },
    });
    server.rules = rules;
    expect(await master.monitor.prune(30 * 24 * 3600 * 1000)).toBe(1);
    expect((await latest((cb) => master.monitor.watch(cb))).map((e) => e.message)).toEqual(['baru']);
  });
});
