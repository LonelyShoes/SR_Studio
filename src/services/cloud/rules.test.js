import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL, rulesJson } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { AccessClient } from './access.js';
import { paths } from './keys.js';
import { LEGACY_LIBRARY_PATH, WORKSPACE_ROOT } from './config.js';
import { blankState, ensureOrder } from '../../utils/normalize.js';

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;

const authOf = (uid, email, verified = true) => ({ uid, token: { email, email_verified: verified } });
const OWNER = authOf('u-owner', DEFAULT_OWNER_EMAIL);
const EDITOR = authOf('u-editor', 'edi@contoh.com');
const VIEWER = authOf('u-viewer', 'vina@contoh.com');
const LEGACY = authOf('u-legacy', 'lama@contoh.com');
const STRANGER = authOf('u-stranger', 'orang@lain.com');

function sampleState(name) {
  const state = blankState('2026-02-02');
  state.project.name = name;
  state.categories[0].items[0].volume = 3;
  return ensureOrder(state);
}

/** Server dengan aturan aktif. `seed` ditulis langsung (melewati aturan), seperti data yang sudah ada. */
function setup(seed = {}) {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  if (Object.keys(seed).length) server.apply(seed);
  server.rules = rules;
  return server;
}

function device(server, auth, { role = 'viewer', name = 'Pengguna' } = {}) {
  const driver = server.connect({ auth });
  const workspace = new WorkspaceClient({
    driver,
    outbox: new Outbox({ prefix: `outbox-${auth?.uid || 'anon'}` }),
    getIdentity: () => ({ id: `dev-${auth?.uid || 'anon'}`, uid: auth?.uid, sessionId: `s-${auth?.uid || 'anon'}`, name, role }),
    readTimeoutMs: 200,
  });
  return { driver, workspace, access: new AccessClient({ driver }) };
}

const members = {
  [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' },
  [abs('members/u-editor')]: { role: 'editor', email: 'edi@contoh.com', name: 'Edi' },
  [abs('members/u-viewer')]: { role: 'viewer', email: 'vina@contoh.com', name: 'Vina' },
  [abs('members/u-legacy')]: { role: 'client', email: 'lama@contoh.com', name: 'Klien lama' },
};

async function withProject(server, name = 'Rumah A', status = 'saved') {
  const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
  const created = master.workspace.createProject({ state: sampleState(name), status });
  await created.done;
  return { master, id: created.id };
}

const denied = (promise) => expect(promise).rejects.toThrow(/PERMISSION_DENIED/);
const editName = (dev, id, name) => dev.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: name });

describe('database.rules.json', () => {
  it('sama persis dengan keluaran rulesSpec.buildRules() (jalankan npm run rules:build)', () => {
    const onDisk = readFileSync(new URL('../../../database.rules.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk).toBe(rulesJson());
  });

  it('menutup seluruh database secara bawaan & tidak lagi memuat cabang OTP', () => {
    const { rules } = buildRules();
    expect(rules['.read']).toBe(false);
    expect(rules['.write']).toBe(false);
    expect(rules.sr_studio_library.$ws['.write']).toBe(false);
    expect(rules.sr_studio_v3.$ws.grants).toBeUndefined();
    expect(rules.sr_studio_v3.$ws.security).toBeUndefined();
  });
});

describe('Security Rules: pihak luar', () => {
  it('tanpa login tidak bisa membaca maupun menulis data proyek', async () => {
    const server = setup(members);
    const { id } = await withProject(server);
    const anon = device(server, null);

    await denied(anon.driver.read(abs(paths.projects)));
    await denied(anon.driver.read(abs(paths.doc(id))));
    await denied(anon.driver.read(abs(paths.projectAccessAll)));
    await denied(anon.driver.write({ [abs(`${paths.project(id)}/name`)]: 'Dirusak' }));
    await denied(anon.driver.write({ [abs(paths.member('u-anon'))]: { role: 'master' } }));
    await denied(anon.driver.write({ [`${WORKSPACE_ROOT}`]: null }));
    await denied(anon.driver.write({ ['lain/apa-saja']: 1 }));
  });

  it('akun login yang bukan anggota tidak bisa membaca proyek atau mengangkat dirinya', async () => {
    const server = setup(members);
    const { id } = await withProject(server);
    const stranger = device(server, STRANGER);

    await denied(stranger.driver.read(abs(paths.projects)));
    await denied(stranger.driver.read(abs(paths.members)));
    await denied(editName(stranger, id, 'X'));
    for (const role of ['viewer', 'editor', 'master']) {
      await denied(stranger.driver.write({ [abs(paths.member(STRANGER.uid))]: { role } }));
    }
    await denied(stranger.driver.write({ [abs(paths.projectAccessOf(id, STRANGER.uid))]: 'editor' }));
    await denied(stranger.driver.write({ [abs(paths.request(EDITOR.uid))]: { email: 'edi@contoh.com', name: 'E', at: server.clock } }));
    await denied(stranger.access.requestAccess({ uid: STRANGER.uid, email: 'bos@contoh.com', name: 'Bos' }));
  });

  it('permintaan akses hanya dari email terverifikasi dan hanya terbaca pemiliknya + Master', async () => {
    const server = setup(members);
    const unverified = device(server, authOf('u-new', 'baru@contoh.com', false));
    await denied(unverified.access.requestAccess({ uid: 'u-new', email: 'baru@contoh.com', name: 'Baru' }));

    const stranger = device(server, STRANGER);
    await stranger.access.requestAccess({ uid: STRANGER.uid, email: STRANGER.token.email, name: 'Orang' });
    expect(await stranger.driver.read(abs(paths.request(STRANGER.uid)))).toMatchObject({ name: 'Orang' });

    await denied(device(server, EDITOR).driver.read(abs(paths.requests)));
    const master = device(server, OWNER, { role: 'master' });
    let requests = [];
    master.access.watchRequests((list) => { requests = list; });
    await settle();
    expect(requests.map((r) => r.uid)).toEqual([STRANGER.uid]);
  });
});

describe('Security Rules: pemilik & Master', () => {
  it('pemilik ber-email terverifikasi bisa menjadi Master pertama; email belum terverifikasi tidak', async () => {
    const server = setup();
    const unverifiedOwner = device(server, authOf('u-owner', DEFAULT_OWNER_EMAIL, false));
    await denied(unverifiedOwner.access.claimOwnership({ uid: 'u-owner', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' }));

    const ownerCaps = device(server, authOf('u-owner', DEFAULT_OWNER_EMAIL.toUpperCase()));
    await ownerCaps.access.claimOwnership({ uid: 'u-owner', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' });
    let me = null;
    ownerCaps.access.watchMembership('u-owner', (member) => { me = member; });
    await settle();
    expect(me).toMatchObject({ role: 'master', name: 'Rafi' });
  });

  it('Master menyetujui (Peninjau/Editor), mengubah peran, mengatur akses proyek, dan mencabut anggota', async () => {
    const server = setup({ [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL } });
    const { master, id } = await withProject(server);
    const stranger = device(server, STRANGER);
    await stranger.access.requestAccess({ uid: STRANGER.uid, email: STRANGER.token.email, name: 'Orang' });

    await master.access.approve({ uid: STRANGER.uid, email: STRANGER.token.email, name: 'Orang' }, 'viewer', 'Rafi');
    expect(await stranger.driver.read(abs(paths.member(STRANGER.uid)))).toMatchObject({ role: 'viewer' });
    expect(await stranger.driver.read(abs(paths.request(STRANGER.uid)))).toBeNull();
    expect(await stranger.driver.read(abs(paths.projects))).not.toBeNull();
    await denied(editName(stranger, id, 'Peninjau mencoba'));

    await master.workspace.setProjectAccess(id, STRANGER.uid, 'editor');
    await editName(stranger, id, 'Kini Editor proyek ini');

    // Peran di luar daftar ditolak aturan validasi, bahkan bila ditulis Master.
    await denied(master.driver.write({ [abs(`${paths.member(STRANGER.uid)}/role`)]: 'root' }));
    await denied(master.driver.write({ [abs(paths.projectAccessOf(id, STRANGER.uid))]: 'master' }));
    expect(() => master.access.setRole(STRANGER.uid, 'client')).toThrow(/Peran/);

    await master.access.setRole(STRANGER.uid, 'editor');
    await master.access.removeMember(STRANGER.uid, [id]);
    await denied(stranger.driver.read(abs(paths.projects)));
    expect(await master.driver.read(abs(paths.projectAccess(id)))).toBeNull();
  });

  it('data versi lama hanya terbaca Master dan tidak bisa ditulis siapa pun', async () => {
    const server = setup({ ...members, [`${LEGACY_LIBRARY_PATH}/updatedAt`]: 123 });
    const master = device(server, OWNER, { role: 'master' });
    expect(await master.driver.read(`${LEGACY_LIBRARY_PATH}/updatedAt`)).toBe(123);
    await denied(device(server, EDITOR).driver.read(LEGACY_LIBRARY_PATH));
    await denied(master.driver.write({ [`${LEGACY_LIBRARY_PATH}/updatedAt`]: 1 }));
  });
});

describe('Security Rules: Editor & Peninjau', () => {
  it('Peninjau (termasuk peran lama "client") hanya membaca; tidak bisa menyunting atau menaikkan peran', async () => {
    const server = setup(members);
    const { id } = await withProject(server);

    for (const [auth, label] of [[VIEWER, 'viewer'], [LEGACY, 'client']]) {
      const viewer = device(server, auth, { role: label });
      expect(await viewer.workspace.readProjectSnapshot(id)).not.toBeNull();
      expect(await viewer.driver.read(abs(paths.projectAccessAll))).toBeNull();
      await denied(editName(viewer, id, 'Diubah'));
      await denied(viewer.workspace.createProject({ state: sampleState('Baru') }).done);
      await denied(viewer.workspace.addRevision(id, { timestamp: 1, note: 'x', stateSnapshot: sampleState('x') }));
      await denied(viewer.driver.write({ [abs(`${paths.member(auth.uid)}/role`)]: 'editor' }));
      await denied(viewer.driver.write({ [abs(paths.projectAccessOf(id, auth.uid))]: 'editor' }));
      await denied(viewer.driver.read(abs('trash')));
      // Sisa cabang OTP lama tidak lagi memberi jalan masuk.
      await denied(viewer.driver.write({ [abs(`grants/${auth.uid}`)]: { code: '000000', otpId: '', at: server.clock, expiresAt: server.clock + 1000 } }));
    }
  });

  it('Editor menyunting & membuat proyek, tetapi tidak menghapus proyek tersimpan, memulihkan, atau mengatur akses', async () => {
    const server = setup(members);
    const { master, id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });

    await editName(editor, id, 'Disunting Editor');
    await editor.workspace.addRevision(id, { timestamp: 1, note: 'cek', stateSnapshot: sampleState('cek') });
    const draft = editor.workspace.createProject({ state: sampleState('Draf Edi'), status: 'draft' });
    await draft.done;
    const saved = editor.workspace.createProject({ state: sampleState('Proyek Edi') });
    await saved.done;

    await denied(editor.workspace.deleteProject(id));
    await editor.workspace.deleteProject(draft.id); // draf boleh dibuang (masuk Sampah)
    await denied(editor.workspace.purgeTrash(draft.id));
    await denied(editor.workspace.restoreFromTrash(draft.id));
    await denied(editor.workspace.setProjectAccess(id, VIEWER.uid, 'editor'));
    await denied(editor.access.setRole(VIEWER.uid, 'editor'));
    await master.workspace.restoreFromTrash(draft.id);
  });

  it('pengecualian per proyek: Peninjau jadi Editor di satu proyek, Editor dibatasi jadi Peninjau di proyek lain', async () => {
    const server = setup(members);
    const { master, id: projectA } = await withProject(server, 'Proyek A');
    const created = master.workspace.createProject({ state: sampleState('Proyek B') });
    await created.done;
    const projectB = created.id;

    const viewer = device(server, VIEWER, { role: 'viewer' });
    const editor = device(server, EDITOR, { role: 'editor' });

    await master.workspace.setProjectAccess(projectA, VIEWER.uid, 'editor');
    await master.workspace.setProjectAccess(projectB, EDITOR.uid, 'viewer');

    await editName(viewer, projectA, 'Vina menyunting A');
    await denied(editName(viewer, projectB, 'Vina mencoba B'));
    await editName(editor, projectA, 'Edi menyunting A');
    await denied(editName(editor, projectB, 'Edi dibatasi di B'));
    await denied(editor.workspace.addRevision(projectB, { timestamp: 1, note: 'x', stateSnapshot: sampleState('x') }));

    // Pengecualian dihapus → kembali ke peran default.
    await master.workspace.setProjectAccess(projectA, VIEWER.uid, null);
    await master.workspace.setProjectAccess(projectB, EDITOR.uid, null);
    await denied(editName(viewer, projectA, 'Vina lagi'));
    await editName(editor, projectB, 'Edi lagi di B');

    // Pengecualian Editor tidak memberi hak membuat proyek baru.
    await master.workspace.setProjectAccess(projectA, VIEWER.uid, 'editor');
    await denied(viewer.workspace.createProject({ state: sampleState('Baru Vina') }).done);
  });

  it('presence & log aktivitas: hanya milik sendiri, berlaku untuk semua peran', async () => {
    const server = setup(members);
    const viewer = device(server, VIEWER, { name: 'Vina' });
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });

    await viewer.driver.write({ [abs(paths.presenceOf('s-vina'))]: { id: 'dev', uid: VIEWER.uid, name: 'Vina' } });
    await denied(editor.driver.write({ [abs(paths.presenceOf('s-vina'))]: null }));
    await denied(editor.driver.write({ [abs(paths.presenceOf('s-palsu'))]: { uid: VIEWER.uid, name: 'Vina palsu' } }));

    const entry = viewer.workspace.logActivity({ type: 'project.open' });
    await settle();
    expect(await editor.driver.read(abs(paths.activityEntry(entry)))).toMatchObject({ by: { uid: VIEWER.uid } });
    await denied(editor.driver.write({ [abs(`${paths.activityEntry(entry)}/count`)]: 99 }));
    await denied(editor.driver.write({ [abs(paths.activityEntry('palsu'))]: { type: 'x', by: { uid: VIEWER.uid } } }));
  });
});

describe('Migrasi model OTP → peran per proyek', () => {
  it('Master mengubah anggota "client" menjadi Peninjau dan membersihkan sisa OTP; idempoten', async () => {
    const server = setup({
      ...members,
      [abs('security/otp')]: { id: 'x', createdAt: 1, expiresAt: 2 },
      [abs('security/otpKeys/c123456')]: { id: 'x' },
      [abs('grants/u-legacy')]: { code: '123456', expiresAt: 2 },
    });
    const master = device(server, OWNER, { role: 'master' });
    expect(await master.access.migrateLegacyAccess()).toEqual({ converted: 1, cleaned: true });
    expect(await master.driver.read(abs(paths.member('u-legacy')))).toMatchObject({ role: 'viewer' });
    expect(await master.driver.read(abs('security'))).toBeNull();
    expect(await master.driver.read(abs('grants'))).toBeNull();
    expect(await master.access.migrateLegacyAccess()).toEqual({ converted: 0, cleaned: false });

    // Selain Master tidak bisa menjalankan migrasi.
    await denied(device(server, EDITOR).access.migrateLegacyAccess());
  });
});
