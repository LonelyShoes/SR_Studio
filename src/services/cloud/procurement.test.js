import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { paths } from './keys.js';
import { WORKSPACE_ROOT } from './config.js';
import { blankState, ensureOrder } from '../../utils/normalize.js';
import { ProcurementClient } from './procurement.js';
import { buildProcurementRows, materialKey } from '../../utils/procurement.js';

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
const authOf = (uid, email) => ({ uid, token: { email, email_verified: true } });
const OWNER = authOf('u-owner', DEFAULT_OWNER_EMAIL);
const EDITOR = authOf('u-editor', 'edi@contoh.com');
const VIEWER = authOf('u-viewer', 'vina@contoh.com');
const FIELD = authOf('u-field', 'lapangan@contoh.com');

function setup() {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  server.apply({
    [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' },
    [abs('members/u-editor')]: { role: 'editor', email: 'edi@contoh.com', name: 'Edi' },
    [abs('members/u-viewer')]: { role: 'viewer', email: 'vina@contoh.com', name: 'Vina' },
    [abs('members/u-field')]: { role: 'viewer', email: 'lapangan@contoh.com', name: 'Pak Mandor' },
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
  return { driver, workspace, procurement: new ProcurementClient({ workspace }) };
}

const denied = (promise) => expect(promise).rejects.toThrow(/PERMISSION_DENIED/);
const SEMEN = { name: 'Semen Portland (PC)', unit: 'kg' };
const MAT = materialKey(SEMEN.name, SEMEN.unit);

async function withProject(server) {
  const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
  const state = blankState('2026-02-02');
  state.project.name = 'Rumah A';
  const created = master.workspace.createProject({ state: ensureOrder(state) });
  await created.done;
  await master.workspace.setProjectAccess(created.id, FIELD.uid, 'lapangan');
  return { master, id: created.id };
}

const snapshot = async (dev, id) => {
  let value = null;
  const stop = dev.procurement.watch(id, (records) => {
    value = records;
  });
  await new Promise((resolve) => setTimeout(resolve, 5));
  stop();
  return value;
};

describe('Pengadaan + Security Rules', () => {
  it('Editor: penawaran, pilih, satuan beli, pesanan & penerimaan; Peninjau hanya membaca', async () => {
    const server = setup();
    const { id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const viewer = device(server, VIEWER, { name: 'Vina' });

    const q1 = await editor.procurement.addQuote(id, MAT, SEMEN, { supplier: 'TB Maju', price: 1800, date: '2026-12-01' });
    await editor.procurement.addQuote(id, MAT, SEMEN, { supplier: 'TB Jaya', price: 1700 });
    await editor.procurement.choose(id, MAT, SEMEN, q1);
    await editor.procurement.setBuyUnit(id, MAT, SEMEN, { unit: 'sak', factor: 40 });
    await editor.procurement.addOrder(id, MAT, SEMEN, { supplier: 'TB Maju', qty: 2000, price: 1800, date: '2026-12-02', ref: 'PO-001' });
    await editor.procurement.addReceipt(id, MAT, SEMEN, { qty: 800, date: '2026-12-04', ref: 'SJ-17' });

    const records = await snapshot(viewer, id);
    const [row] = buildProcurementRows([{ ...SEMEN, quantity: 4000, estimatedCost: 7000000 }], records);
    expect(row).toMatchObject({ ordered: 2000, received: 800, status: 'sebagian', buy: { unit: 'sak', factor: 40 }, buyStored: true });
    expect(row.chosen.supplier).toBe('TB Maju');
    expect(row.best.supplier).toBe('TB Jaya');
    expect(row.orders[0]).toMatchObject({ ref: 'PO-001', by: { uid: EDITOR.uid, name: 'Edi' } });

    await denied(viewer.procurement.addQuote(id, MAT, SEMEN, { supplier: 'X', price: 1 }));
    await denied(viewer.procurement.addReceipt(id, MAT, SEMEN, { qty: 1, date: '2026-12-05' }));
  });

  it('Tim Lapangan mencatat penerimaan miliknya, tidak bisa menawar/memesan/menghapus milik orang lain', async () => {
    const server = setup();
    const { id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const field = device(server, FIELD, { name: 'Pak Mandor' });

    await editor.procurement.setBuyUnit(id, MAT, SEMEN, { unit: 'sak', factor: 40 });
    const editorReceipt = await editor.procurement.addReceipt(id, MAT, SEMEN, { qty: 400, date: '2026-12-03' });
    const own = await field.procurement.addReceipt(id, MAT, SEMEN, { qty: 1200, date: '2026-12-04', ref: 'SJ-18' });
    // Satuan beli yang sudah diatur Editor tetap utuh.
    expect(await field.driver.read(abs(`${paths.procurementOf(id, MAT)}/info/buy`))).toEqual({ unit: 'sak', factor: 40 });

    await denied(field.procurement.addQuote(id, MAT, SEMEN, { supplier: 'TB Mandor', price: 1500 }));
    await denied(field.procurement.addOrder(id, MAT, SEMEN, { qty: 10, price: 1, date: '2026-12-04' }));
    await denied(field.procurement.choose(id, MAT, SEMEN, 'apa-saja'));
    await denied(field.procurement.removeReceipt(id, MAT, editorReceipt));
    await field.procurement.removeReceipt(id, MAT, own);

    // Editor boleh mengoreksi penerimaan siapa pun.
    const again = await field.procurement.addReceipt(id, MAT, SEMEN, { qty: 1000, date: '2026-12-05' });
    await editor.procurement.removeReceipt(id, MAT, again);
    const receipts = await editor.driver.read(abs(`${paths.procurementOf(id, MAT)}/receipts`));
    expect(Object.keys(receipts)).toEqual([editorReceipt]);
  });

  it('validasi data & ikut terbuang saat proyek dihapus permanen', async () => {
    const server = setup();
    const { master, id } = await withProject(server);
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const base = abs(paths.procurementOf(id, MAT));
    await denied(editor.driver.write({ [`${base}/quotes/q1`]: { supplier: 'X', price: -5 } }));
    await denied(editor.driver.write({ [`${base}/orders/o1`]: { qty: 0, price: 10, date: '2026-12-01' } }));
    await denied(editor.driver.write({ [`${base}/receipts/r1`]: { qty: 5, date: 'kemarin', by: { uid: EDITOR.uid } } }));
    await expect(editor.procurement.addOrder(id, MAT, SEMEN, { qty: 0, price: 1, date: '2026-12-01' })).rejects.toThrow(/lebih dari 0/);

    await editor.procurement.addQuote(id, MAT, SEMEN, { supplier: 'TB Maju', price: 1800 });
    await master.workspace.purgeTrash(id);
    expect(await master.driver.read(abs(paths.procurementAll(id)))).toBeNull();
  });
});
