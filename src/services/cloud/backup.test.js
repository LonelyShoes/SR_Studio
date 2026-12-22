import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { BackupClient, backupPaths } from './backup.js';
import { LIMITS, WORKSPACE_ROOT } from './config.js';
import { docToState } from './codec.js';
import { paths } from './keys.js';
import { blankState, ensureOrder } from '../../utils/normalize.js';

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
const HOUR = 60 * 60 * 1000;

function sampleState(name, volume = 2) {
  const state = blankState('2026-02-02');
  state.project.name = name;
  state.categories[0].items[0].volume = volume;
  return ensureOrder(state);
}

function connect(server, { auth = null, role = 'master', name = 'Rafi', limits = LIMITS } = {}) {
  const driver = server.connect({ auth });
  const workspace = new WorkspaceClient({
    driver,
    outbox: new Outbox({ prefix: `outbox-${auth?.uid || 'x'}` }),
    getIdentity: () => ({ id: `dev-${auth?.uid || 'x'}`, uid: auth?.uid, sessionId: `s-${auth?.uid || 'x'}`, name, role }),
    readTimeoutMs: 200,
    limits,
  });
  return { driver, workspace, backups: new BackupClient({ workspace, limits }) };
}

const volumeOf = async (workspace, id) => docToState((await workspace.readDocBundle(id)).boq).categories[0].items[0].volume;

describe('BackupClient', () => {
  it('membuat backup per proyek dan mengekspornya dalam format file backup Library', async () => {
    const server = new MemoryServer();
    const { workspace, backups } = connect(server);
    const a = workspace.createProject({ state: sampleState('Rumah A', 3) });
    const b = workspace.createProject({ state: sampleState('Ruko B', 5) });
    await Promise.all([a.done, b.done]);

    const result = await backups.create({ note: 'uji' });
    expect(result.projectCount).toBe(2);
    expect(result.size).toBeGreaterThan(0);

    const [entry] = await backups.list();
    expect(entry).toMatchObject({ id: result.id, auto: false, by: 'Rafi', projectCount: 2, note: 'uji' });
    expect(entry.projects.map((p) => p.name).sort()).toEqual(['Ruko B', 'Rumah A']);

    const file = await backups.exportFile(result.id);
    expect(file).toHaveLength(2);
    const rumah = file.find((p) => p.name === 'Rumah A');
    expect(rumah.stateSnapshot.categories[0].items[0].volume).toBe(3);
    expect(rumah.revisions).toEqual([]);
  });

  it('backup otomatis hanya dibuat bila sudah waktunya DAN ada perubahan', async () => {
    const server = new MemoryServer();
    const { workspace, backups } = connect(server);
    expect(await backups.maybeAutoBackup()).toBeNull(); // workspace kosong

    const a = workspace.createProject({ state: sampleState('Rumah A') });
    await a.done;
    const first = await backups.maybeAutoBackup();
    expect(first?.projectCount).toBe(1);

    server.clock += 2 * HOUR;
    await workspace.updateProjectFields(a.id, { updatedAt: server.clock });
    expect(await backups.maybeAutoBackup()).toBeNull(); // belum 24 jam

    server.clock += 25 * HOUR;
    expect(await backups.maybeAutoBackup()).not.toBeNull(); // ada perubahan & sudah lewat sehari

    server.clock += 25 * HOUR;
    expect(await backups.maybeAutoBackup()).toBeNull(); // tidak ada perubahan sejak backup terakhir
    expect((await backups.list()).filter((entry) => entry.auto)).toHaveLength(2);
  });

  it('kunci mencegah dua perangkat Master membuat backup bersamaan', async () => {
    const server = new MemoryServer();
    const one = connect(server, { auth: { uid: 'u1' } });
    const two = connect(server, { auth: { uid: 'u2' } });
    await one.workspace.createProject({ state: sampleState('Rumah A') }).done;
    server.apply({ [abs(backupPaths.lock)]: { by: 'dev-u1', at: server.clock } });
    expect(await two.backups.maybeAutoBackup()).toBeNull();
    expect(await one.backups.maybeAutoBackup()).not.toBeNull(); // pemegang kunci sendiri boleh lanjut
    expect(server.tree.sr_studio_v3 && (await one.driver.read(abs(backupPaths.lock)))).toBeNull();
  });

  it('merotasi backup otomatis & manual dengan kuota terpisah', async () => {
    const server = new MemoryServer();
    const limits = { ...LIMITS, autoBackups: 2, manualBackups: 1 };
    const { workspace, backups } = connect(server, { limits });
    await workspace.createProject({ state: sampleState('Rumah A') }).done;
    for (let i = 0; i < 3; i++) {
      server.clock += 1000;
      await backups.create({ auto: true });
    }
    server.clock += 1000;
    await backups.create();
    server.clock += 1000;
    const lastManual = await backups.create();
    const list = await backups.list();
    expect(list.filter((entry) => entry.auto)).toHaveLength(2);
    expect(list.filter((entry) => !entry.auto).map((entry) => entry.id)).toEqual([lastManual.id]);
    // Isi backup yang dirotasi ikut terhapus.
    const data = await workspace.read('backupData');
    expect(Object.keys(data)).toHaveLength(3);
  });

  it('memulihkan proyek yang ada (dengan revisi otomatis) dan membuat kembali proyek yang dihapus', async () => {
    const server = new MemoryServer();
    const { workspace, backups } = connect(server);
    const a = workspace.createProject({ state: sampleState('Rumah A', 3) });
    const b = workspace.createProject({ state: sampleState('Ruko B', 5) });
    await Promise.all([a.done, b.done]);
    const backup = await backups.create();

    await workspace.replaceDoc(a.id, { state: sampleState('Rumah A', 99) });
    await workspace.deleteProject(b.id);
    expect(await volumeOf(workspace, a.id)).toBe(99);

    const restored = await backups.restoreProject(backup.id, a.id, { backupAt: Date.now() });
    expect(restored).toEqual({ name: 'Rumah A', recreated: false });
    expect(await volumeOf(workspace, a.id)).toBe(3);
    const revisions = await workspace.loadRevisions(a.id);
    expect(revisions).toHaveLength(1);
    expect(revisions[0].auto).toBe(true);
    expect(revisions[0].stateSnapshot.categories[0].items[0].volume).toBe(99);

    const recreated = await backups.restoreProject(backup.id, b.id);
    expect(recreated.recreated).toBe(true);
    expect(await volumeOf(workspace, b.id)).toBe(5);
    expect(await workspace.read(paths.tombstone(b.id))).toBeNull();
    expect(await workspace.read(paths.trashed(b.id))).toBeNull();
    const meta = await workspace.read(paths.project(b.id));
    expect(meta.name).toBe('Ruko B');
    expect(meta.createdAt).toBeDefined();
  });

  it('Security Rules: backup hanya bisa dibaca & ditulis Master', async () => {
    const OWNER = { uid: 'u-owner', token: { email: DEFAULT_OWNER_EMAIL, email_verified: true } };
    const EDITOR = { uid: 'u-editor', token: { email: 'edi@contoh.com', email_verified: true } };
    const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
    const rules = server.rules;
    server.rules = null;
    server.apply({
      [abs('members/u-owner')]: { role: 'master' },
      [abs('members/u-editor')]: { role: 'editor' },
    });
    server.rules = rules;

    const master = connect(server, { auth: OWNER });
    await master.workspace.createProject({ state: sampleState('Rumah A') }).done;
    const made = await master.backups.create();
    expect(made.projectCount).toBe(1);

    const editor = connect(server, { auth: EDITOR, role: 'editor', name: 'Edi' });
    await expect(editor.backups.list()).rejects.toThrow(/PERMISSION_DENIED/);
    await expect(editor.backups.create()).rejects.toThrow(/PERMISSION_DENIED/);
    await expect(editor.backups.delete(made.id)).rejects.toThrow(/PERMISSION_DENIED/);
  });
});
