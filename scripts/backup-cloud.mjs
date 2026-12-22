/**
 * Backup cloud di LUAR database (BACA-SAJA — tidak menulis apa pun ke Firebase).
 *
 *   SR_EMAIL=... SR_PASSWORD=... npm run backup:cloud
 *   SR_EMAIL=... SR_PASSWORD=... BACKUP_PASSPHRASE=... npm run backup:cloud      (terenkripsi)
 *   BACKUP_PASSPHRASE=... npm run backup:cloud -- --decrypt <berkas.enc.json>    (buka berkas terenkripsi)
 *
 * Hasil: `backups/sr-studio-backup-<tanggal>.json` (atau `.enc.json`) dalam format file backup
 * Library — bisa dipulihkan lewat tombol "Import JSON" di aplikasi. Akun yang dipakai cukup
 * anggota Peninjau (membaca proyek & dokumen); folder keluaran bisa diubah lewat BACKUP_DIR.
 * Laporan lapangan ikut disimpan per proyek (`fieldReports`: isi laporan & keterangan foto, tanpa
 * berkas fotonya agar ukuran backup tetap kecil) dan catatan pengadaan (`procurement`: penawaran, pesanan,
 * penerimaan per material).
 *
 * Dijalankan terjadwal oleh `.github/workflows/cloud-backup.yml` (artefak GitHub Actions).
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { DEFAULT_DATABASE_URL, FIREBASE_AUTH_CONFIG, WORKSPACE_ROOT } from '../src/services/cloud/config.js';
import { docToCalc, docToSchedule, docToState, metaToEntry } from '../src/services/cloud/codec.js';
import { decodeKey } from '../src/services/cloud/keys.js';
import { normalizeReport } from '../src/services/cloud/fieldReports.js';

const FORMAT = 'sr-studio-backup-enc-v1';

function keyFrom(passphrase, salt) {
  return scryptSync(passphrase, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

function encrypt(text, passphrase) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(passphrase, salt), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return JSON.stringify({
    format: FORMAT,
    kdf: 'scrypt-N32768-r8-p1',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  });
}

function decrypt(json, passphrase) {
  const box = JSON.parse(json);
  if (box.format !== FORMAT) throw new Error('Bukan berkas backup terenkripsi SR Studio.');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(passphrase, Buffer.from(box.salt, 'base64')), Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8');
}

async function signIn(email, password) {
  if (!FIREBASE_AUTH_CONFIG.apiKey) throw new Error('VITE_FIREBASE_API_KEY belum diisi (.env.local / secret CI).');
  const response = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(FIREBASE_AUTH_CONFIG.apiKey)}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) }
  );
  const body = await response.json();
  if (!response.ok) throw new Error(`Login gagal: ${body?.error?.message || response.status}`);
  return body.idToken;
}

async function readJson(path, idToken) {
  const response = await fetch(`${DEFAULT_DATABASE_URL}/${path}.json?auth=${encodeURIComponent(idToken)}`);
  if (response.status === 401) throw new Error(`Akses ${path} ditolak (401): akun belum menjadi anggota workspace.`);
  if (!response.ok) throw new Error(`Gagal membaca ${path}: HTTP ${response.status}`);
  return response.json();
}

const args = process.argv.slice(2);
const passphrase = process.env.BACKUP_PASSPHRASE || '';

if (args[0] === '--decrypt') {
  const file = args[1];
  if (!file || !passphrase) {
    console.error('Pemakaian: BACKUP_PASSPHRASE=... npm run backup:cloud -- --decrypt <berkas.enc.json>');
    process.exit(1);
  }
  const out = resolve(file.replace(/\.enc\.json$/i, '') + '.json');
  writeFileSync(out, decrypt(readFileSync(file, 'utf8'), passphrase));
  console.log(`Didekripsi → ${out}`);
  process.exit(0);
}

const { SR_EMAIL: email, SR_PASSWORD: password } = process.env;
if (!email || !password) {
  console.error('Isi SR_EMAIL dan SR_PASSWORD (akun anggota workspace, minimal Peninjau).');
  process.exit(1);
}

const idToken = await signIn(email, password);
const [projects, docs, reports, procurement] = await Promise.all([
  readJson(`${WORKSPACE_ROOT}/projects`, idToken),
  readJson(`${WORKSPACE_ROOT}/docs`, idToken),
  readJson(`${WORKSPACE_ROOT}/fieldReports`, idToken).catch(() => null),
  readJson(`${WORKSPACE_ROOT}/procurement`, idToken).catch(() => null),
]);
const reportsOf = (key) =>
  Object.entries(reports?.[key] || {})
    .map(([id, raw]) => normalizeReport(raw, decodeKey(id)))
    .sort((a, b) => a.date.localeCompare(b.date));

const library = [];
for (const key of Object.keys(projects || {})) {
  const entry = metaToEntry(decodeKey(key), projects[key]);
  const doc = docs?.[key];
  if (!entry || !doc?.boq) continue;
  library.push({
    ...entry,
    stateSnapshot: docToState(doc.boq),
    scheduleSnapshot: docToSchedule(doc.schedule),
    calcSnapshot: docToCalc(doc.calc),
    revisions: [],
    fieldReports: reportsOf(key),
    procurement: procurement?.[key] || {},
  });
}
library.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

const dir = resolve(process.env.BACKUP_DIR || 'backups');
mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const json = JSON.stringify(library, null, 2);
const file = join(dir, `sr-studio-backup-${stamp}${passphrase ? '.enc' : ''}.json`);
writeFileSync(file, passphrase ? encrypt(json, passphrase) : json);

console.log(`Backup ${library.length} proyek → ${basename(file)}${passphrase ? ' (terenkripsi AES-256-GCM)' : ''}`);
if (library.length === 0) {
  console.error('PERINGATAN: tidak ada proyek terbaca. Periksa peran akun backup.');
  process.exit(3);
}
