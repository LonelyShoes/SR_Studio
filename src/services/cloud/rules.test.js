import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MemoryServer } from './drivers/memoryDriver.js';
import { createRulesEngine } from './testing/rulesSimulator.js';
import { buildRules, DEFAULT_OWNER_EMAIL, GRANT_TTL_MS, rulesJson } from './rulesSpec.js';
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
const CLIENT = authOf('u-client', 'budi@contoh.com');
const CLIENT2 = authOf('u-client2', 'sari@contoh.com');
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

function device(server, auth, { role = 'client', name = 'Pengguna' } = {}) {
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
  [abs('members/u-client')]: { role: 'client', email: 'budi@contoh.com', name: 'Budi' },
  [abs('members/u-client2')]: { role: 'client', email: 'sari@contoh.com', name: 'Sari' },
};

async function withProject(server) {
  const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
  const created = master.workspace.createProject({ state: sampleState('Rumah A') });
  await created.done;
  return { master, id: created.id };
}

const denied = (promise) => expect(promise).rejects.toThrow(/PERMISSION_DENIED/);

describe('database.rules.json', () => {
  it('sama persis dengan keluaran rulesSpec.buildRules() (jalankan npm run rules:build)', () => {
    const onDisk = readFileSync(new URL('../../../database.rules.json', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(onDisk).toBe(rulesJson());
  });

  it('menutup seluruh database secara bawaan', () => {
    const { rules } = buildRules();
    expect(rules['.read']).toBe(false);
    expect(rules['.write']).toBe(false);
    expect(rules.sr_studio_library.$ws['.write']).toBe(false);
  });
});

describe('Security Rules: pihak luar', () => {
  it('tanpa login tidak bisa membaca maupun menulis data proyek', async () => {
    const server = setup(members);
    const { id } = await withProject(server);
    const anon = device(server, null);

    await denied(anon.driver.read(abs(paths.projects)));
    await denied(anon.driver.read(abs(paths.doc(id))));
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
    await denied(stranger.driver.write({ [abs(`${paths.doc(id)}/boq/project/name`)]: 'X' }));
    await denied(stranger.driver.write({ [abs(paths.member(STRANGER.uid))]: { role: 'client' } }));
    await denied(stranger.driver.write({ [abs(paths.member(STRANGER.uid))]: { role: 'master' } }));
    // Tidak bisa memalsukan permintaan atas nama orang lain atau email lain.
    await denied(stranger.driver.write({ [abs(paths.request(CLIENT.uid))]: { email: 'budi@contoh.com', name: 'B', at: server.clock } }));
    await denied(stranger.access.requestAccess({ uid: STRANGER.uid, email: 'bos@contoh.com', name: 'Bos' }));
  });

  it('permintaan akses hanya dari email terverifikasi dan hanya terbaca pemiliknya + Master', async () => {
    const server = setup(members);
    const unverified = device(server, authOf('u-new', 'baru@contoh.com', false));
    await denied(unverified.access.requestAccess({ uid: 'u-new', email: 'baru@contoh.com', name: 'Baru' }));

    const stranger = device(server, STRANGER);
    await stranger.access.requestAccess({ uid: STRANGER.uid, email: STRANGER.token.email, name: 'Orang' });
    expect(await stranger.driver.read(abs(paths.request(STRANGER.uid)))).toMatchObject({ name: 'Orang' });

    const client = device(server, CLIENT);
    await denied(client.driver.read(abs(paths.requests)));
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

  it('Master menyetujui, mengubah peran, dan mencabut anggota', async () => {
    const server = setup({ [abs('members/u-owner')]: { role: 'master', email: DEFAULT_OWNER_EMAIL } });
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const stranger = device(server, STRANGER);
    await stranger.access.requestAccess({ uid: STRANGER.uid, email: STRANGER.token.email, name: 'Orang' });

    await master.access.approve({ uid: STRANGER.uid, email: STRANGER.token.email, name: 'Orang' }, 'client', 'Rafi');
    expect(await stranger.driver.read(abs(paths.member(STRANGER.uid)))).toMatchObject({ role: 'client' });
    expect(await stranger.driver.read(abs(paths.request(STRANGER.uid)))).toBeNull();
    expect(await stranger.driver.read(abs(paths.projects))).toBeNull(); // kini boleh membaca

    await master.access.setRole(STRANGER.uid, 'master');
    // Peran di luar daftar ditolak aturan validasi, bahkan bila ditulis Master.
    await denied(master.driver.write({ [abs(`${paths.member(STRANGER.uid)}/role`)]: 'root' }));
    expect(() => master.access.setRole(STRANGER.uid, 'root')).toThrow(/Peran/);
    await master.access.removeMember(STRANGER.uid);
    await denied(stranger.driver.read(abs(paths.projects)));
  });

  it('data versi lama hanya terbaca Master dan tidak bisa ditulis siapa pun', async () => {
    const server = setup({ ...members, [`${LEGACY_LIBRARY_PATH}/updatedAt`]: 123 });
    const master = device(server, OWNER, { role: 'master' });
    const client = device(server, CLIENT);
    expect(await master.driver.read(`${LEGACY_LIBRARY_PATH}/updatedAt`)).toBe(123);
    await denied(client.driver.read(LEGACY_LIBRARY_PATH));
    await denied(master.driver.write({ [`${LEGACY_LIBRARY_PATH}/updatedAt`]: 1 }));
  });
});

describe('Security Rules: Klien', () => {
  it('Klien tanpa izin hanya membaca; tidak bisa menyunting, mengangkat diri, atau memalsukan izin', async () => {
    const server = setup(members);
    const { id } = await withProject(server);
    const client = device(server, CLIENT, { name: 'Budi' });

    expect(await client.workspace.readProjectSnapshot(id)).not.toBeNull();
    await denied(client.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: 'Diubah' }));
    await denied(client.workspace.createProject({ state: sampleState('Baru') }).done);
    await denied(client.driver.write({ [abs(`${paths.member(CLIENT.uid)}/role`)]: 'master' }));
    await denied(client.driver.write({ [abs(paths.grant(CLIENT.uid))]: { code: '000000', otpId: '', at: server.clock, expiresAt: server.clock + 1000 } }));
    await denied(client.driver.read(abs(paths.otpKeys)));
    await denied(client.driver.read(abs('trash')));
    await denied(client.workspace.issueOtp());
  });

  it('presence & log aktivitas: hanya milik sendiri', async () => {
    const server = setup(members);
    const client = device(server, CLIENT, { name: 'Budi' });
    const other = device(server, CLIENT2, { name: 'Sari' });

    await client.driver.write({ [abs(paths.presenceOf('s-budi'))]: { id: 'dev', uid: CLIENT.uid, name: 'Budi' } });
    await denied(other.driver.write({ [abs(paths.presenceOf('s-budi'))]: null }));
    await denied(other.driver.write({ [abs(paths.presenceOf('s-palsu'))]: { uid: CLIENT.uid, name: 'Budi palsu' } }));

    const entry = client.workspace.logActivity({ type: 'otp.redeem' });
    await settle();
    expect(await other.driver.read(abs(paths.activityEntry(entry)))).toMatchObject({ by: { uid: CLIENT.uid } });
    await denied(other.driver.write({ [abs(`${paths.activityEntry(entry)}/count`)]: 99 }));
    await denied(other.driver.write({ [abs(paths.activityEntry('palsu'))]: { type: 'x', by: { uid: CLIENT.uid } } }));
  });

  it('OTP: salah → ditolak, terlalu cepat → dibatasi, benar → izin; kode hangus setelah dipakai', async () => {
    const server = setup(members);
    const { master, id } = await withProject(server);
    const client = device(server, CLIENT, { name: 'Budi' });
    const other = device(server, CLIENT2, { name: 'Sari' });

    const otp = await master.workspace.issueOtp();
    const wrong = otp.code === '123456' ? '654321' : '123456';

    const bad = await client.workspace.redeemOtp(wrong, 'uji');
    expect(bad).toMatchObject({ success: false });
    expect(bad.message).toMatch(/salah/);

    const tooFast = await client.workspace.redeemOtp(otp.code, 'uji');
    expect(tooFast.message).toMatch(/Terlalu cepat/);

    server.advance(3500);
    const ok = await client.workspace.redeemOtp(otp.code, 'uji');
    expect(ok).toMatchObject({ success: true });
    expect(await master.driver.read(abs(paths.otpKeys))).toBeNull();
    expect(await client.driver.read(abs(paths.otp))).toMatchObject({ id: otp.id, used: { uid: CLIENT.uid } });

    // Klien lain tidak bisa memakai kode yang sama.
    const reused = await other.workspace.redeemOtp(otp.code, 'uji');
    expect(reused).toMatchObject({ success: false });
    expect(reused.message).toMatch(/hangus/);

    // Dengan izin: menyunting & membuat proyek boleh.
    await client.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: 'Diubah Klien' });
    const draft = client.workspace.createProject({ state: sampleState('Draf Budi'), status: 'draft' });
    await draft.done;
    // ...tetapi menghapus proyek tersimpan & mengosongkan Sampah tetap hak Master.
    await denied(client.workspace.deleteProject(id));
    await client.workspace.deleteProject(draft.id); // draf boleh dibuang (masuk Sampah)
    await denied(client.workspace.purgeTrash(draft.id));
    await denied(client.workspace.restoreFromTrash(draft.id));
    await master.workspace.restoreFromTrash(draft.id);

    // Izin kedaluwarsa → tulisan ditolak lagi.
    server.advance(GRANT_TTL_MS);
    await denied(client.driver.write({ [abs(`${paths.boq(id)}/project/name`)]: 'Lewat batas' }));
  });

  it('OTP kedaluwarsa atau sudah diganti Master tidak bisa ditukar', async () => {
    const server = setup(members);
    const master = device(server, OWNER, { role: 'master', name: 'Rafi' });
    const client = device(server, CLIENT, { name: 'Budi' });

    const old = await master.workspace.issueOtp();
    const fresh = await master.workspace.issueOtp();
    if (old.code !== fresh.code) {
      const replaced = await client.workspace.redeemOtp(old.code, 'uji');
      expect(replaced.success).toBe(false);
      server.advance(3500);
    }

    server.advance(31 * 60 * 1000);
    const expired = await client.workspace.redeemOtp(fresh.code, 'uji');
    expect(expired.success).toBe(false);
    expect(expired.message).toMatch(/kedaluwarsa/);
  });

  it('izin tidak bisa diperpanjang melebihi batas atau dibuat tanpa menghapus kode', async () => {
    const server = setup(members);
    const master = device(server, OWNER, { role: 'master' });
    const client = device(server, CLIENT);
    const otp = await master.workspace.issueOtp();
    await client.driver.write({ [abs(paths.otpAttempt(CLIENT.uid))]: { at: client.driver.timestamp, code: otp.code } });

    const grant = (expiresAt) => ({ code: otp.code, otpId: otp.id, at: client.driver.timestamp, expiresAt });
    // Tanpa menghapus kode (bisa dipakai ulang) → ditolak.
    await denied(client.driver.write({ [abs(paths.grant(CLIENT.uid))]: grant(server.clock + 1000) }));
    // Masa berlaku terlalu panjang → ditolak.
    await denied(
      client.driver.write({
        [abs(paths.grant(CLIENT.uid))]: grant(server.clock + GRANT_TTL_MS * 10),
        [abs(paths.otpKey(`c${otp.code}`))]: null,
      })
    );
    // Klien lain tidak bisa menghapus kode milik orang lain begitu saja.
    const other = device(server, CLIENT2);
    await denied(other.driver.write({ [abs(paths.otpKey(`c${otp.code}`))]: null }));
  });
});
