import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { paths } from './keys.js';
import { WORKSPACE_ROOT } from './config.js';
import { blankState, ensureOrder } from '../../utils/normalize.js';
import { canManageReport, FieldReportClient, MAX_PHOTOS, normalizeReport, workforceTotal } from './fieldReports.js';
import { canEditRole, canReportRole, effectiveProjectRole } from './identity.js';

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
const authOf = (uid, email) => ({ uid, token: { email, email_verified: true } });
const OWNER = authOf('u-owner', DEFAULT_OWNER_EMAIL);
const EDITOR = authOf('u-editor', 'edi@contoh.com');
const EDITOR2 = authOf('u-editor2', 'eka@contoh.com');
const VIEWER = authOf('u-viewer', 'vina@contoh.com');
const FIELD = authOf('u-field', 'lapangan@contoh.com');

const members = {
  [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' },
  [abs('members/u-editor')]: { role: 'editor', email: 'edi@contoh.com', name: 'Edi' },
  [abs('members/u-editor2')]: { role: 'editor', email: 'eka@contoh.com', name: 'Eka' },
  [abs('members/u-viewer')]: { role: 'viewer', email: 'vina@contoh.com', name: 'Vina' },
  [abs('members/u-field')]: { role: 'viewer', email: 'lapangan@contoh.com', name: 'Pak Mandor' },
};

function setup() {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  server.apply(members);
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
  return { driver, workspace, reports: new FieldReportClient({ workspace }) };
}

async function withProject(server) {
  const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
  const state = blankState('2026-02-02');
  state.project.name = 'Rumah A';
  const created = master.workspace.createProject({ state: ensureOrder(state) });
  await created.done;
  return { master, id: created.id };
}

const denied = (promise) => expect(promise).rejects.toThrow(/PERMISSION_DENIED/);
const jpeg = (size = 40) => `data:image/jpeg;base64,${'A'.repeat(size)}`;
const photo = (caption = '') => ({ dataUrl: jpeg(), caption, w: 1280, h: 960, size: 30 });
const draft = (extra = {}) => ({
  date: '2026-03-02',
  type: 'harian',
  weather: { pagi: 'cerah', siang: 'hujan' },
  workforce: { tukang: 3, pekerja: 5 },
  work: 'Pasang bata lantai 1',
  ...extra,
});

describe('normalizeReport', () => {
  it('mengisi bawaan & membatasi isian', () => {
    const report = normalizeReport({ date: 'kemarin', type: 'bulanan', weather: { pagi: 'badai' }, workforce: { tukang: -2, pekerja: '4.6' }, work: 'x'.repeat(5000) }, 'lap_1');
    expect(report.id).toBe('lap_1');
    expect(report.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(report.type).toBe('harian');
    expect(report.weather).toEqual({ pagi: '', siang: '', sore: '' });
    expect(report.workforce).toMatchObject({ tukang: 0, pekerja: 5 });
    expect(report.work).toHaveLength(4000);
    expect(workforceTotal(report)).toBe(5);
    expect(normalizeReport({ type: 'mingguan', week: 0, opname: { a: 140, b: '35.5', c: 'x' } }).week).toBe(1);
    expect(normalizeReport({ type: 'mingguan', opname: { a: 140, b: '35.5', c: 'x' } }).opname).toEqual({ a: 100, b: 35.5 });
    expect(normalizeReport({ type: 'harian', opname: { a: 10 } }).opname).toEqual({});
  });

  it('peran Tim Lapangan: melihat + melapor, tidak menyunting', () => {
    expect(effectiveProjectRole('viewer', 'lapangan')).toBe('lapangan');
    expect(effectiveProjectRole('editor', 'lapangan')).toBe('lapangan');
    expect(effectiveProjectRole('master', 'lapangan')).toBe('master');
    expect(canEditRole('lapangan')).toBe(false);
    expect(canReportRole('lapangan')).toBe(true);
    expect(canReportRole('viewer')).toBe(false);
    expect(canManageReport({ by: { uid: 'a' } }, { uid: 'a' })).toBe(true);
    expect(canManageReport({ by: { uid: 'a' } }, { uid: 'b' })).toBe(false);
    expect(canManageReport({ by: { uid: 'a' } }, { uid: 'b', isMaster: true })).toBe(true);
  });
});

describe('Laporan lapangan + Security Rules', () => {
  it('Editor membuat laporan berfoto; semua anggota membaca; Peninjau tidak bisa melapor', async () => {
    const server = setup();
    const { id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const viewer = device(server, VIEWER, { name: 'Vina' });

    const reportId = await editor.reports.save(id, draft(), { added: [photo('Dinding as A'), photo()] });
    const list = [];
    const stop = viewer.reports.watch(id, (value) => list.splice(0, list.length, ...value));
    await new Promise((resolve) => setTimeout(resolve, 10));
    stop();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: reportId, date: '2026-03-02', by: { uid: EDITOR.uid, name: 'Edi' }, workforce: { tukang: 3, pekerja: 5 } });
    expect(list[0].photos.map((p) => p.caption)).toEqual(['Dinding as A', '']);
    const photos = await viewer.reports.loadPhotos(id, reportId);
    expect(Object.values(photos)).toEqual([jpeg(), jpeg()]);

    await denied(viewer.reports.save(id, draft()));
  });

  it('Tim Lapangan proyek melapor tetapi tidak menyunting RAB; di proyek lain tidak bisa melapor', async () => {
    const server = setup();
    const { master, id } = await withProject(server);
    const other = master.workspace.createProject({ state: ensureOrder(blankState('2026-02-02')) });
    await other.done;
    await master.workspace.setProjectAccess(id, FIELD.uid, 'lapangan');
    const field = device(server, FIELD, { name: 'Pak Mandor' });

    const reportId = await field.reports.save(id, draft({ type: 'mingguan', week: 2, opname: { persiapan: 40 } }), { added: [photo()] });
    expect(await field.driver.read(abs(`${paths.fieldReport(id, reportId)}/opname/persiapan`))).toBe(40);
    await denied(field.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: 'Diubah lapangan' }));
    await denied(field.reports.save(other.id, draft()));

    // Editor yang dibatasi menjadi Tim Lapangan di proyek ini juga tidak bisa menyunting RAB-nya.
    await master.workspace.setProjectAccess(id, EDITOR.uid, 'lapangan');
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    await denied(editor.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: 'Diubah' }));
    await editor.reports.save(id, draft());
  });

  it('hanya penulis atau Master yang mengubah/menghapus; Master tercatat sebagai penyunting', async () => {
    const server = setup();
    const { master, id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const editor2 = device(server, EDITOR2, { role: 'editor', name: 'Eka' });
    const masterReports = new FieldReportClient({ workspace: master.workspace });

    const reportId = await editor.reports.save(id, draft(), { added: [photo('a'), photo('b')] });
    const read = async () => normalizeReport(await editor.driver.read(abs(paths.fieldReport(id, reportId))), reportId);
    const original = await read();

    await denied(editor2.reports.save(id, { ...original, work: 'Diubah Eka' }));
    await denied(editor2.reports.remove(id, reportId));
    await denied(editor2.driver.write({ [abs(paths.fieldPhoto(id, reportId, original.photos[0].id))]: jpeg() }));
    // Membuat laporan "atas nama" orang lain juga ditolak.
    await denied(editor2.driver.write({ [abs(paths.fieldReport(id, 'lap_palsu'))]: { date: '2026-03-03', type: 'harian', by: { uid: EDITOR.uid, name: 'Edi' } } }));

    // Penulis menyunting: hapus satu foto, tambah satu.
    await editor.reports.save(id, { ...original, work: 'Pasang bata + plester' }, { added: [photo('c')], removed: [original.photos[0].id] });
    const edited = await read();
    expect(edited.work).toBe('Pasang bata + plester');
    expect(edited.photos.map((p) => p.caption)).toEqual(['b', 'c']);
    expect(Object.keys(await editor.reports.loadPhotos(id, reportId))).toHaveLength(2);
    expect(edited.by).toEqual({ uid: EDITOR.uid, name: 'Edi' });

    await masterReports.save(id, { ...edited, issues: 'Material terlambat' });
    const byMaster = await editor.driver.read(abs(paths.fieldReport(id, reportId)));
    expect(byMaster.by).toEqual({ uid: EDITOR.uid, name: 'Edi' });
    expect(byMaster.editedBy).toMatchObject({ uid: OWNER.uid, name: 'Rafi' });

    await masterReports.remove(id, reportId);
    expect(await editor.driver.read(abs(paths.fieldReport(id, reportId)))).toBeNull();
    expect(await editor.driver.read(abs(paths.fieldPhotos(id, reportId)))).toBeNull();
  });

  it('validasi: tanggal, jenis, foto JPEG & ukuran, jumlah foto', async () => {
    const server = setup();
    const { id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const base = abs(paths.fieldReport(id, 'lap_x'));
    const by = { uid: EDITOR.uid, name: 'Edi' };
    await denied(editor.driver.write({ [base]: { date: '2-3-2026', type: 'harian', by } }));
    await denied(editor.driver.write({ [base]: { date: '2026-03-02', type: 'bulanan', by } }));
    await denied(editor.driver.write({ [abs(paths.fieldPhoto(id, 'lap_x', 'ft_1'))]: 'data:image/png;base64,AAAA' }));
    await denied(editor.driver.write({ [abs(paths.fieldPhoto(id, 'lap_x', 'ft_1'))]: jpeg(700001) }));
    await expect(editor.reports.save(id, draft(), { added: Array.from({ length: MAX_PHOTOS + 1 }, () => photo()) })).rejects.toThrow(/Maksimal/);
  });

  it('hapus permanen proyek dari Sampah ikut membuang laporan & foto', async () => {
    const server = setup();
    const { master, id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const reportId = await editor.reports.save(id, draft(), { added: [photo()] });
    await master.workspace.purgeTrash(id);
    expect(await master.driver.read(abs(paths.fieldReport(id, reportId)))).toBeNull();
    expect(await master.driver.read(abs(paths.fieldPhotos(id, reportId)))).toBeNull();
  });
});
