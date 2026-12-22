import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL, ITEM_HISTORY_RETENTION_MS } from './rulesSpec.js';
import { Outbox } from './outbox.js';
import { WorkspaceClient } from './workspace.js';
import { HistoryClient, mergeChanges } from './history.js';
import { LIMITS, WORKSPACE_ROOT } from './config.js';
import { stateToDoc } from './codec.js';
import { paths } from './keys.js';
import { diffTree, sanitizeTree } from './tree.js';
import * as actions from '../../context/boqActions.js';
import { blankState, ensureOrder } from '../../utils/normalize.js';

const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;
const authOf = (uid, email) => ({ uid, token: { email, email_verified: true } });
const OWNER = authOf('u-owner', DEFAULT_OWNER_EMAIL);
const EDITOR = authOf('u-editor', 'edi@contoh.com');
const VIEWER = authOf('u-viewer', 'vina@contoh.com');
const tree = (state) => sanitizeTree(stateToDoc(state));

function setup() {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  server.apply({
    [abs('members/u-owner')]: { role: 'master' },
    [abs('members/u-editor')]: { role: 'editor' },
    [abs('members/u-viewer')]: { role: 'viewer' },
  });
  server.rules = rules;
  return server;
}

function device(server, auth, { role, name }) {
  const driver = server.connect({ auth });
  const workspace = new WorkspaceClient({
    driver,
    outbox: new Outbox({ prefix: `o-${auth.uid}` }),
    getIdentity: () => ({ id: `dev-${auth.uid}`, uid: auth.uid, sessionId: `s-${auth.uid}`, name, role }),
    readTimeoutMs: 200,
  });
  return { driver, workspace, history: new HistoryClient({ workspace }) };
}

/** Patch volume item pertama dari `from` ke `to` (seperti yang dikirim kanal BoQ). */
function volumePatch(from, to) {
  const base = ensureOrder(blankState('2026-01-01'));
  const [cat] = base.categories;
  const before = from ? actions.setItemVolume(base, cat.id, cat.items[0].key, String(from)) : base;
  const after = actions.setItemVolume(before, cat.id, cat.items[0].key, String(to));
  return { base: tree(before), patch: diffTree(tree(before), tree(after)), itemKey: cat.items[0].key };
}

const entries = (server, docId) => server.tree?.sr_studio_v3?.[WORKSPACE_ROOT.split('/')[1]]?.itemHistory?.[docId] || {};

describe('HistoryClient & Security Rules itemHistory', () => {
  it('Editor mencatat entri miliknya; Peninjau membaca tetapi tidak bisa menulis', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const { id: docId } = master.workspace.createProject({ state: ensureOrder(blankState('2026-01-01')) });

    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const { base, patch } = volumePatch(0, 5);
    expect(await editor.history.record(docId, base, patch)).toBe(true);
    const [entry] = Object.values(entries(server, docId));
    expect(entry).toMatchObject({ by: { uid: 'u-editor', name: 'Edi' }, op: 'update', changes: { volume: { from: 0, to: 5 } } });

    const viewer = device(server, VIEWER, { role: 'viewer', name: 'Vina' });
    const seen = [];
    viewer.history.watchDoc(docId, (list) => seen.push(list));
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.at(-1)).toHaveLength(1);
    expect(await viewer.history.record(docId, base, patch)).toBe(false); // ditolak aturan, tanpa melempar galat
  });

  it('tidak bisa mengubah/menghapus entri orang lain, kecuali sudah melewati masa simpan', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const { id: docId } = master.workspace.createProject({ state: ensureOrder(blankState('2026-01-01')) });
    const { base, patch } = volumePatch(0, 5);
    await master.history.record(docId, base, patch);
    const [entryId] = Object.keys(entries(server, docId));

    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const path = abs(paths.itemHistoryEntry(docId, entryId));
    await expect(editor.driver.write({ [path]: null })).rejects.toThrow(/PERMISSION_DENIED/);
    await expect(editor.driver.write({ [`${path}/label`]: 'palsu' })).rejects.toThrow(/PERMISSION_DENIED/);
    // Menyamar sebagai orang lain ditolak.
    await expect(
      editor.driver.write({ [abs(paths.itemHistoryEntry(docId, 'x1'))]: { at: editor.driver.timestamp, by: { uid: 'u-owner' }, ref: 'item:a', op: 'update' } })
    ).rejects.toThrow(/PERMISSION_DENIED/);

    server.advance(ITEM_HISTORY_RETENTION_MS + 5 * 60 * 1000);
    expect(await editor.history.prune(docId)).toBe(1);
    expect(entries(server, docId)).toEqual({});
  });

  it('Editor yang dibatasi menjadi Peninjau di proyek itu tidak bisa mencatat riwayat', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const { id: docId } = master.workspace.createProject({ state: ensureOrder(blankState('2026-01-01')) });
    await master.workspace.setProjectAccess(docId, 'u-editor', 'viewer');
    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    const { base, patch } = volumePatch(0, 5);
    expect(await editor.history.record(docId, base, patch)).toBe(false);
    expect(entries(server, docId)).toEqual({});
  });

  it('menggabung edit beruntun di jendela waktu, lalu membuat entri baru sesudahnya', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const { id: docId } = master.workspace.createProject({ state: ensureOrder(blankState('2026-01-01')) });
    const first = volumePatch(0, 1);
    const second = volumePatch(1, 12);
    await master.history.record(docId, first.base, first.patch);
    await master.history.record(docId, second.base, second.patch);
    expect(Object.values(entries(server, docId)).map((entry) => entry.changes.volume)).toEqual([{ from: 0, to: 12 }]);

    server.advance(LIMITS.historyCoalesceMs + 1000);
    const third = volumePatch(12, 20);
    await master.history.record(docId, third.base, third.patch);
    expect(Object.keys(entries(server, docId))).toHaveLength(2);
  });

  it('Editor boleh membuang seluruh riwayat DRAF, tetapi tidak riwayat proyek tersimpan', async () => {
    const server = setup();
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const saved = master.workspace.createProject({ state: ensureOrder(blankState('2026-01-01')) });
    const draft = master.workspace.createProject({ state: ensureOrder(blankState('2026-01-01')), status: 'draft' });
    const { base, patch } = volumePatch(0, 5);
    await master.history.record(saved.id, base, patch);
    await master.history.record(draft.id, base, patch);

    const editor = device(server, EDITOR, { role: 'editor', name: 'Edi' });
    await expect(editor.driver.write({ [abs(paths.itemHistory(saved.id))]: null })).rejects.toThrow(/PERMISSION_DENIED/);
    await editor.driver.write({ [abs(paths.itemHistory(draft.id))]: null });
    expect(entries(server, draft.id)).toEqual({});
    expect(Object.keys(entries(server, saved.id))).toHaveLength(1);
  });

  it('mergeChanges', () => {
    expect(mergeChanges({ volume: { from: 0, to: 1 } }, { volume: { from: 1, to: 5 }, harga: { from: 10, to: 20 } })).toEqual({
      volume: { from: 0, to: 5 },
      harga: { from: 10, to: 20 },
    });
    expect(mergeChanges({ volume: { from: 0, to: 1 } }, { volume: { from: 1, to: 0 } })).toBeNull();
  });
});
