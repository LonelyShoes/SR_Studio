import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL } from './rulesSpec.js';
import { createMemoryStorage } from './outbox.js';
import { SyncEngine } from './engine.js';
import { LEGACY_LIBRARY_PATH, WORKSPACE_ROOT } from './config.js';
import { createLocalStore } from '../storage/localStore.js';
import { createLibraryCache } from '../storage/libraryCache.js';
import { CalculatorStore } from '../../hooks/usePersistentCalculatorState.js';
import { blankState, calcTotals, ensureOrder } from '../../utils/normalize.js';

/**
 * Engine lengkap di bawah Security Rules (simulator): memastikan alur aplikasi nyata — bootstrap,
 * migrasi, presence, aktivitas, OTP — tidak tersandung aturan untuk Master maupun Klien.
 */

const tick = (ms = 1000) => vi.advanceTimersByTimeAsync(ms);
const abs = (relative) => `${WORKSPACE_ROOT}/${relative}`;

function seededServer(seed) {
  const server = new MemoryServer(undefined, { rules: createRulesEngine(buildRules()) });
  const rules = server.rules;
  server.rules = null;
  server.apply(seed);
  server.rules = rules;
  return server;
}

function createDevice(server, { auth, role, name }) {
  const ui = { state: blankState('2026-01-01'), schedule: null, docId: null, toasts: [] };
  const identity = { id: `dev-${auth.uid}`, uid: auth.uid, sessionId: `s-${auth.uid}`, name, role };
  const calcStore = new CalculatorStore(null);
  const device = { ui, identity };
  const engine = new SyncEngine({
    createDriver: async () => {
      device.driver = server.connect({ auth });
      return device.driver;
    },
    store: createLocalStore(createMemoryStorage()),
    cache: createLibraryCache(null),
    calcStore,
    getIdentity: () => identity,
    hooks: {
      applyBoq: (updater) => {
        ui.state = ensureOrder(updater(ui.state));
        engine.setLocalBoq(ui.state, ui.docId);
      },
      applySchedule: (updater) => {
        ui.schedule = updater(ui.schedule);
        engine.setLocalSchedule(ui.schedule, ui.docId);
      },
      onDocChange: (docId, info) => {
        ui.docId = docId;
        if (info.reason === 'open') ui.state = info.state || blankState('2026-01-01');
        engine.setLocalBoq(ui.state, ui.docId);
      },
      notify: (text, type) => ui.toasts.push({ text, type }),
    },
  });
  device.engine = engine;
  device.edit = (mutator) => {
    ui.state = ensureOrder(mutator(ui.state));
    engine.setLocalBoq(ui.state, ui.docId);
  };
  engine.resume(null, { state: ui.state, schedule: null });
  engine.setCanWrite(role === 'master');
  engine.start();
  return device;
}

const OWNER = { uid: 'u-owner', token: { email: DEFAULT_OWNER_EMAIL, email_verified: true } };
const CLIENT = { uid: 'u-client', token: { email: 'budi@contoh.com', email_verified: true } };

function legacyBlob() {
  const state = blankState('2026-02-02');
  state.project.name = 'Proyek Lama';
  state.categories[0].items[0].volume = 4;
  const snapshot = ensureOrder(state);
  return {
    updatedAt: '2026-10-30T08:13:01.533Z',
    library: [{ id: 'proj_lama', name: 'Proyek Lama', updatedAt: '2026-10-01T00:00:00.000Z', stateSnapshot: snapshot, ...calcTotals(snapshot) }],
  };
}

describe('SyncEngine di bawah Security Rules', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Master: bootstrap & migrasi data lama berjalan; Klien: membaca tanpa galat dan tanpa menulis', async () => {
    const server = seededServer({
      [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' },
      [abs('members/u-client')]: { role: 'client', email: 'budi@contoh.com', name: 'Budi' },
      [LEGACY_LIBRARY_PATH]: legacyBlob(),
    });

    const master = createDevice(server, { auth: OWNER, role: 'master', name: 'Rafi' });
    await tick(3000);
    expect(master.engine.getSnapshot()).toMatchObject({ phase: 'synced', error: null });
    expect(master.engine.getSnapshot().library.map((entry) => entry.id)).toEqual(['proj_lama']);

    const client = createDevice(server, { auth: CLIENT, role: 'client', name: 'Budi' });
    await tick(3000);
    const snapshot = client.engine.getSnapshot();
    expect(snapshot).toMatchObject({ phase: 'synced', error: null });
    expect(snapshot.library.map((entry) => entry.id)).toEqual(['proj_lama']);
    expect(snapshot.presence.map((session) => session.name).sort()).toEqual(['Budi', 'Rafi']);
    expect(client.ui.toasts.filter((toast) => toast.type === 'error')).toEqual([]);

    // Tanpa izin, ketikan Klien tidak menjadi draf di cloud.
    client.edit((prev) => ({ ...prev, project: { ...prev.project, name: 'Coba Klien' } }));
    await tick(2000);
    expect(master.engine.getSnapshot().library).toHaveLength(1);
  });

  it('Klien menukar OTP lewat engine lalu suntingannya tersinkron ke Master', async () => {
    const server = seededServer({
      [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL, name: 'Rafi' },
      [abs('members/u-client')]: { role: 'client', email: 'budi@contoh.com', name: 'Budi' },
    });
    const master = createDevice(server, { auth: OWNER, role: 'master', name: 'Rafi' });
    const client = createDevice(server, { auth: CLIENT, role: 'client', name: 'Budi' });
    await tick(3000);

    const otp = await master.engine.issueOtp();
    const redeemed = await client.engine.redeemOtp(otp.code, 'membuka BoQ');
    expect(redeemed).toMatchObject({ success: true });
    client.engine.setCanWrite(true);

    client.edit((prev) => ({ ...prev, project: { ...prev.project, name: 'Rumah Budi' } }));
    await tick(3000);
    expect(master.engine.getSnapshot().library).toMatchObject([{ name: 'Rumah Budi', status: 'draft' }]);
    expect(client.ui.toasts.filter((toast) => toast.type === 'error')).toEqual([]);
    expect(master.engine.getSnapshot().otp).toMatchObject({ id: otp.id, used: { uid: CLIENT.uid } });
  });
});
