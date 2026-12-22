import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { AccessClient } from './access.js';
import { paths } from './keys.js';
import { WORKSPACE_ROOT } from './config.js';
import { blankState, ensureOrder } from '../../utils/normalize.js';

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
const authOf = (uid, email) => ({ uid, token: { email, email_verified: true } });
const OWNER = authOf('u-owner', DEFAULT_OWNER_EMAIL);
const EDITOR = authOf('u-editor', 'edi@contoh.com');
const VIEWER = authOf('u-viewer', 'vina@contoh.com');
const STRANGER = authOf('u-stranger', 'orang@lain.com');

function setup() {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  server.apply({
    [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' },
    [abs('members/u-editor')]: { role: 'editor', email: 'edi@contoh.com', name: 'Edi' },
    [abs('members/u-viewer')]: { role: 'viewer', email: 'vina@contoh.com', name: 'Vina' },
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
  return { driver, workspace, access: new AccessClient({ driver }) };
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

async function withProject(server, name = 'Rumah A') {
  const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
  const state = blankState('2026-02-02');
  state.project.name = name;
  const created = master.workspace.createProject({ state: ensureOrder(state) });
  await created.done;
  return { master, id: created.id };
}

describe('Permintaan akses proyek (satu ketukan)', () => {
  it('Peninjau meminta, Master menyetujui → langsung bisa menyunting', async () => {
    const server = setup();
    const { master, id } = await withProject(server);
    const viewer = device(server, VIEWER, { name: 'Vina' });
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });

    await viewer.access.requestProjectAccess({ uid: VIEWER.uid, email: 'vina@contoh.com', name: 'Vina', projectId: id, projectName: 'Rumah A' });
    const own = await latest((cb) => viewer.access.watchOwnProjectRequests(VIEWER.uid, cb));
    expect(own).toEqual([expect.objectContaining({ projectId: id, role: 'editor', status: 'pending', projectName: 'Rumah A' })]);

    // Hanya Master yang melihat semua permintaan; anggota lain tidak.
    const all = await latest((cb) => master.access.watchProjectRequests(cb));
    expect(all.map((request) => request.key)).toEqual([`${VIEWER.uid}/${id}`]);
    await expect(editor.driver.read(abs(paths.accessRequests))).rejects.toThrow(/PERMISSION_DENIED/);
    await expect(editor.driver.read(abs(paths.accessRequestsOf(VIEWER.uid)))).rejects.toThrow(/PERMISSION_DENIED/);

    await denied(viewer.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: 'Belum boleh' }));
    await master.access.approveProjectRequest(all[0], 'Rafi');
    expect(await master.driver.read(abs(paths.projectAccessOf(id, VIEWER.uid)))).toBe('editor');
    const decided = await latest((cb) => viewer.access.watchOwnProjectRequests(VIEWER.uid, cb));
    expect(decided[0]).toMatchObject({ status: 'approved', decidedBy: 'Rafi' });
    await viewer.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: 'Disunting Vina' });

    // Pemohon menutup pemberitahuan keputusan.
    await viewer.access.clearProjectRequest(VIEWER.uid, id);
    expect(await latest((cb) => viewer.access.watchOwnProjectRequests(VIEWER.uid, cb))).toEqual([]);
  });

  it('batasan: tidak bisa memutuskan sendiri, proyek harus ada, peran terbatas, bukan anggota ditolak', async () => {
    const server = setup();
    const { master, id } = await withProject(server);
    const viewer = device(server, VIEWER, { name: 'Vina' });
    const stranger = device(server, STRANGER, { name: 'Orang' });
    const base = abs(paths.accessRequest(VIEWER.uid, id));

    await denied(viewer.driver.write({ [base]: { role: 'editor', name: 'Vina', at: { '.sv': 'timestamp' }, status: 'approved' } }));
    await denied(viewer.driver.write({ [base]: { role: 'master', name: 'Vina', at: { '.sv': 'timestamp' } } }));
    await denied(viewer.access.requestProjectAccess({ uid: VIEWER.uid, name: 'Vina', projectId: 'proyek-tidak-ada' }));
    await denied(viewer.access.requestProjectAccess({ uid: EDITOR.uid, name: 'Palsu', projectId: id }));
    await denied(stranger.access.requestProjectAccess({ uid: STRANGER.uid, name: 'Orang', projectId: id }));
    expect(() => viewer.access.requestProjectAccess({ uid: VIEWER.uid, name: 'Vina', projectId: id, role: 'master' })).toThrow(/tidak dikenal/);

    // Tim Lapangan boleh diminta; Master menolak; pemohon tidak bisa mengubah keputusan menjadi disetujui.
    await viewer.access.requestProjectAccess({ uid: VIEWER.uid, name: 'Vina', projectId: id, role: 'lapangan' });
    const [request] = await latest((cb) => master.access.watchProjectRequests(cb));
    await master.access.rejectProjectRequest(request, 'Rafi');
    expect(await latest((cb) => viewer.access.watchOwnProjectRequests(VIEWER.uid, cb))).toEqual([expect.objectContaining({ role: 'lapangan', status: 'rejected' })]);
    await denied(viewer.driver.write({ [`${base}/status`]: 'approved' }));
    expect(await master.driver.read(abs(paths.projectAccessOf(id, VIEWER.uid)))).toBeNull();

    // Anggota dicabut → permintaannya ikut dibuang.
    await master.access.removeMember(VIEWER.uid, []);
    expect(await master.driver.read(abs(paths.accessRequestsOf(VIEWER.uid)))).toBeNull();
  });
});
