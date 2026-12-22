// Uji browser permintaan akses satu ketukan & pemberitahuan (4.13.0) memakai harness e2e.
// node e2e/access-requests.mjs (setelah build harness) atau `npm run test:e2e -- access-requests`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const root = ROOT;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4195'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  // Pemberitahuan sistem dicatat (bukan ditampilkan) agar bisa diperiksa.
  await page.addInitScript(() => {
    window.__notified = [];
    class FakeNotification {
      static permission = 'granted';
      static requestPermission = async () => 'granted';
      constructor(title, options) {
        window.__notified.push({ title, body: options?.body, via: 'window' });
      }
    }
    window.Notification = FakeNotification;
    if (navigator.serviceWorker) {
      navigator.serviceWorker.getRegistration = async () => ({
        showNotification: async (title, options) => window.__notified.push({ title, body: options?.body, actions: (options?.actions || []).map((a) => a.action), via: 'sw' }),
      });
    }
  });
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4195/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const tree = (page) => page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]);
const serverWrite = (page, patch) =>
  page.evaluate((relative) => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    const absolute = {};
    for (const [key, value] of Object.entries(relative)) absolute[`sr_studio_v3/${ws}/${key}`] = value === '__now__' ? Date.now() : value;
    srv.apply(absolute);
    srv.rules = rules;
  }, patch);
const card = (page, name) => page.locator('article').filter({ has: page.getByRole('heading', { name }) });

try {
  /* ------------------------------------------------------------ Pemohon (Peninjau di Proyek B) */
  {
    const { context, page, problems } = await open('viewer');
    const cardB = card(page, 'Proyek B');
    await cardB.getByRole('button', { name: 'Minta akses Editor untuk Proyek B' }).click();
    await cardB.getByText('Menunggu persetujuan').waitFor({ timeout: 8000 });
    let data = await tree(page);
    const request = data.accessRequests?.['e2e-viewer']?.proj_e2e_b || {};
    check('Satu ketukan: permintaan Editor tersimpan (tanpa status)', request.role === 'editor' && request.projectName === 'Proyek B' && !request.status, JSON.stringify(request));
    check('Proyek A (sudah Editor) tidak menampilkan tombol permintaan', (await card(page, 'Proyek A').getByRole('button', { name: /Minta akses Editor/ }).count()) === 0);

    await page.getByRole('button', { name: /^Pemberitahuan/ }).click();
    const panel = page.getByRole('dialog', { name: 'Pemberitahuan' });
    check('Lonceng pemohon: status menunggu', /menunggu/.test(await panel.innerText()));
    await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();

    // Master menyetujui (di perangkat lain).
    await serverWrite(page, {
      'projectAccess/proj_e2e_b/e2e-viewer': 'editor',
      'accessRequests/e2e-viewer/proj_e2e_b/status': 'approved',
      'accessRequests/e2e-viewer/proj_e2e_b/decidedAt': '__now__',
      'accessRequests/e2e-viewer/proj_e2e_b/decidedBy': 'Rafi',
    });
    await page.getByText('Anda kini Editor di "Proyek B".').waitFor({ timeout: 8000 });
    await cardB.getByRole('button', { name: /Buka & Revisi di BoQ/ }).waitFor({ timeout: 8000 });
    const badge = await page.getByRole('button', { name: 'Pemberitahuan (1)' }).count();
    check('Keputusan tiba: toast, lencana lonceng, kartu kini bisa disunting', badge === 1);
    await page.getByRole('button', { name: /^Pemberitahuan/ }).click();
    await panel.getByRole('button', { name: 'Tutup', exact: true }).click();
    await page.waitForTimeout(300);
    data = await tree(page);
    check('Menutup pemberitahuan menghapus catatan permintaan', !data.accessRequests?.['e2e-viewer']?.proj_e2e_b);
    check('Pemohon: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  /* ------------------------------------------------------------ Master */
  {
    const { context, page, problems } = await open('master');
    await page.getByRole('button', { name: /^Pemberitahuan/ }).waitFor({ timeout: 8000 });
    await serverWrite(page, {
      'requests/u-baru': { email: 'baru@contoh.com', name: 'Budi Baru', at: '__now__' },
      'accessRequests/e2e-field/proj_e2e_b': { role: 'editor', name: 'Pak Mandor', projectName: 'Proyek B', at: '__now__' },
    });
    await page.getByRole('button', { name: 'Pemberitahuan (2)' }).waitFor({ timeout: 8000 });
    check('Master: lencana 2 permintaan & toast', (await page.getByText('Pak Mandor meminta akses Editor di "Proyek B".').count()) >= 1);
    await page.getByRole('button', { name: /^Pemberitahuan/ }).click();
    const panel = page.getByRole('dialog', { name: 'Pemberitahuan' });
    await panel.getByRole('button', { name: 'Setujui Pak Mandor di Proyek B' }).click();
    await page.waitForTimeout(400);
    await panel.getByLabel('Peran untuk Budi Baru').selectOption('editor');
    await panel.getByRole('button', { name: 'Setujui', exact: true }).click();
    await page.waitForTimeout(400);
    let data = await tree(page);
    check('Setujui akses proyek: peran proyek ditetapkan & permintaan ditandai', data.projectAccess?.proj_e2e_b?.['e2e-field'] === 'editor' && data.accessRequests?.['e2e-field']?.proj_e2e_b?.status === 'approved');
    check('Setujui bergabung sebagai Editor', data.members?.['u-baru']?.role === 'editor' && !data.requests?.['u-baru']);
    check('Log aktivitas persetujuan', JSON.stringify(data.activity || {}).includes('access.approve'));
    check('Panel kosong setelah semua diputuskan', /Tidak ada permintaan yang menunggu/.test(await panel.innerText()));

    // Pemberitahuan sistem saat latar belakang + tombol Setujui dari pemberitahuan (pesan service worker).
    await panel.getByRole('button', { name: 'Aktifkan' }).click();
    await panel.getByRole('button', { name: 'Aktif' }).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Tutup pemberitahuan' }).click();
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
    await serverWrite(page, { 'accessRequests/e2e-viewer/proj_e2e_b': { role: 'lapangan', name: 'Vina', projectName: 'Proyek B', at: '__now__' } });
    await page.waitForFunction(() => window.__notified.length > 0, null, { timeout: 8000 });
    const notified = await page.evaluate(() => window.__notified);
    check('Pemberitahuan sistem dengan tombol Setujui/Tolak', notified[0]?.title === 'Permintaan akses proyek' && JSON.stringify(notified[0]?.actions) === '["approve","reject"]', JSON.stringify(notified));
    await page.evaluate(() =>
      navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'sr-notification', action: 'approve', kind: 'project', ref: 'e2e-viewer/proj_e2e_b' } }))
    );
    await page.waitForTimeout(500);
    data = await tree(page);
    check('Setujui langsung dari pemberitahuan', data.projectAccess?.proj_e2e_b?.['e2e-viewer'] === 'lapangan' && data.accessRequests?.['e2e-viewer']?.proj_e2e_b?.status === 'approved');
    check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('viewer', { width: 390, height: 844 });
    await mobile.page.evaluate(() => window.scrollTo(0, 0));
    await mobile.page.getByRole('button', { name: /^Pemberitahuan/ }).click();
    await mobile.page.getByRole('dialog', { name: 'Pemberitahuan' }).waitFor({ timeout: 8000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: panel pemberitahuan tanpa scroll horizontal', overflow <= 1, `${overflow}px`);
    check('HP: tanpa galat halaman', mobile.problems.length === 0, mobile.problems.join(' | '));
    await mobile.context.close();
  }
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 600));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
