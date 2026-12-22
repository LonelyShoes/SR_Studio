import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { paths } from './keys.js';
import { WORKSPACE_ROOT } from './config.js';
import { DocumentsClient } from './documents.js';
import { DEFAULT_COMPANY } from '../../utils/company.js';

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
const authOf = (uid, email) => ({ uid, token: { email, email_verified: true } });
const OWNER = authOf('u-owner', DEFAULT_OWNER_EMAIL);
const EDITOR = authOf('u-editor', 'edi@contoh.com');
const VIEWER = authOf('u-viewer', 'vina@contoh.com');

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
  return { driver, docs: new DocumentsClient({ workspace }) };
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
const DEC = new Date('2026-12-22T09:00:00');

describe('Kop surat & penomoran + Security Rules', () => {
  it('profil: bawaan untuk semua, hanya Master yang menyimpan; gambar harus data URL', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const viewer = device(server, VIEWER, { name: 'Vina' });

    const initial = await latest((cb) => viewer.docs.watchCompany(cb));
    expect(initial.stored).toBe(false);
    expect(initial.company.name).toBe(DEFAULT_COMPANY.name);

    await master.docs.saveCompany({ ...DEFAULT_COMPANY, name: 'CV Karya Bangun', city: 'Solo', logo: 'data:image/jpeg;base64,AAAA' });
    const saved = await latest((cb) => viewer.docs.watchCompany(cb));
    expect(saved).toMatchObject({ stored: true, company: { name: 'CV Karya Bangun', city: 'Solo', logo: 'data:image/jpeg;base64,AAAA' } });

    await denied(viewer.docs.saveCompany({ ...DEFAULT_COMPANY, name: 'Diubah' }));
    await denied(device(server, EDITOR, { role: 'editor' }).docs.saveCompany({ ...DEFAULT_COMPANY, name: 'Diubah' }));
    await denied(master.driver.write({ [abs(`${paths.companySettings}/logo`)]: 'javascript:alert(1)' }));
  });

  it('nomor terbit berurutan per jenis & tahun; register hanya bisa ditambah', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const viewer = device(server, VIEWER, { name: 'Vina' });

    const first = await editor.docs.issueNumber({ type: 'sph', company: DEFAULT_COMPANY, projectId: 'p1', projectName: 'Rumah A', date: DEC });
    const second = await editor.docs.issueNumber({ type: 'sph', company: DEFAULT_COMPANY, projectId: 'p2', projectName: 'Rumah B', date: DEC });
    const po = await editor.docs.issueNumber({ type: 'spo', company: DEFAULT_COMPANY, projectId: 'p1', date: DEC });
    expect([first.number, second.number, po.number]).toEqual(['001/SPH-EST/SR-STU/XII/2026', '002/SPH-EST/SR-STU/XII/2026', '001/SPO/SR-STU/XII/2026']);
    const nextYear = await editor.docs.issueNumber({ type: 'sph', company: DEFAULT_COMPANY, date: new Date('2027-01-03T09:00:00') });
    expect(nextYear.number).toBe('001/SPH-EST/SR-STU/I/2027');

    // Penghitung tidak bisa dimundurkan/dilompati Editor, dan Peninjau tidak bisa menerbitkan.
    await denied(editor.driver.write({ [abs(paths.docCounter('sph', 2026))]: 10 }));
    await denied(editor.driver.write({ [abs(paths.docCounter('sph', 2026))]: 1 }));
    await denied(viewer.docs.issueNumber({ type: 'sph', company: DEFAULT_COMPANY, date: DEC }));

    // Master mengatur nomor berikutnya (melanjutkan penomoran lama).
    await master.docs.setNextNumber('sph', 2026, 25);
    expect((await editor.docs.issueNumber({ type: 'sph', company: DEFAULT_COMPANY, date: DEC })).number).toBe('025/SPH-EST/SR-STU/XII/2026');

    // Register: per proyek & tidak bisa diubah/dihapus Editor.
    const forP1 = await latest((cb) => viewer.docs.watchIssued(cb, undefined, { projectId: 'p1' }));
    expect(forP1.map((entry) => entry.number).sort()).toEqual(['001/SPH-EST/SR-STU/XII/2026', '001/SPO/SR-STU/XII/2026']);
    expect(forP1[0].by).toEqual({ uid: EDITOR.uid, name: 'Edi' });
    await denied(editor.driver.write({ [abs(paths.issuedDoc(first.id))]: null }));
    await denied(editor.driver.write({ [abs(`${paths.issuedDoc(first.id)}/number`)]: 'palsu' }));
    await denied(editor.driver.write({ [abs(paths.issuedDoc('no_palsu'))]: { type: 'sph', number: 'X', by: { uid: OWNER.uid, name: 'Rafi' } } }));
    const counters = await latest((cb) => viewer.docs.watchCounters(cb));
    expect(counters).toEqual({ sph: { 2026: 25, 2027: 1 }, spo: { 2026: 1 } });
  });
});
