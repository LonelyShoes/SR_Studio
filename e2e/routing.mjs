// Uji browser tautan langsung & tombol Back (4.12.0) memakai harness e2e.
// node e2e/routing.mjs (setelah build harness) atau `npm run test:e2e -- routing`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4194'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const BASE = 'http://localhost:4194/';

async function open(as, hash = '') {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:4194' });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`${BASE}?as=${as}${hash}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  return { context, page, problems };
}
const hashOf = (page) => page.evaluate(() => window.location.hash);
const projectLabel = (page) => page.locator('header').first().innerText().then((text) => text.replace(/\s+/g, ' '));
const waitHash = (page, hash) => page.waitForFunction((expected) => window.location.hash === expected, hash, { timeout: 8000 });

try {
  /* ------------------------------------------------------------ Tautan awal */
  const { context, page, problems } = await open('master', '#/proyek/proj_e2e_b/kurva-s');
  await page.getByRole('region', { name: 'Kurva S lanjutan' }).waitFor({ timeout: 15000 });
  check('Tautan #/proyek/B/kurva-s membuka Proyek B di tab Kurva S', /Proyek B/.test(await projectLabel(page)) && (await hashOf(page)) === '#/proyek/proj_e2e_b/kurva-s');
  check('Judul tab peramban memuat proyek & bagian', (await page.title()) === 'Proyek B · Kurva S — SR Studio', await page.title());

  /* ------------------------------------------------------------ Navigasi → riwayat */
  await page.getByRole('button', { name: 'Laporan', exact: true }).first().click();
  await waitHash(page, '#/proyek/proj_e2e_b/laporan');
  await page.getByRole('button', { name: 'Pengadaan', exact: true }).first().click();
  await waitHash(page, '#/proyek/proj_e2e_b/pengadaan');
  check('Pindah tab memperbarui URL', true);
  await page.goBack();
  await page.getByTestId('field-reports').waitFor({ timeout: 8000 });
  check('Back → tab sebelumnya (Laporan)', (await hashOf(page)) === '#/proyek/proj_e2e_b/laporan');
  await page.goBack();
  await page.getByRole('region', { name: 'Kurva S lanjutan' }).waitFor({ timeout: 8000 });
  check('Back lagi → Kurva S', (await hashOf(page)) === '#/proyek/proj_e2e_b/kurva-s');
  await page.goForward();
  await page.getByTestId('field-reports').waitFor({ timeout: 8000 });
  check('Forward → Laporan', (await hashOf(page)) === '#/proyek/proj_e2e_b/laporan');

  /* ------------------------------------------------------------ Antar proyek */
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await waitHash(page, '#/proyek/proj_e2e_b/library');
  const cardA = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await cardA.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await waitHash(page, '#/proyek/proj_e2e_a/rab');
  check('Membuka Proyek A dari Library → #/proyek/A/rab', /Proyek A/.test(await projectLabel(page)));
  await page.goBack();
  await waitHash(page, '#/proyek/proj_e2e_b/library');
  await page.waitForFunction(() => /Proyek B/.test(document.querySelector('header')?.innerText || ''), null, { timeout: 8000 });
  check('Back → kembali ke Proyek B (Library)', true);

  /* ------------------------------------------------------------ Hash diketik manual */
  await page.evaluate(() => {
    window.location.hash = '#/proyek/proj_e2e_a/pengadaan';
  });
  await page.getByTestId('procurement').waitFor({ timeout: 8000 });
  check('Mengubah hash manual → Proyek A, Pengadaan', /Proyek A/.test(await projectLabel(page)));

  /* ------------------------------------------------------------ Salin tautan */
  await page.getByRole('button', { name: 'Salin tautan halaman ini' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  check('Salin tautan halaman (tanpa parameter lain)', copied === `${BASE}#/proyek/proj_e2e_a/pengadaan`, copied);
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek B' }) }).getByRole('button', { name: 'Salin tautan proyek' }).click();
  const copiedCard = await page.evaluate(() => navigator.clipboard.readText());
  check('Salin tautan dari kartu Library', copiedCard === `${BASE}#/proyek/proj_e2e_b`, copiedCard);
  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Tautan tidak sah / terkunci */
  {
    const missing = await open('master', '#/proyek/tidak-ada/rab');
    await missing.page.getByText('Proyek pada tautan tidak ditemukan', { exact: false }).waitFor({ timeout: 10000 });
    check('Tautan proyek tak dikenal → pesan jelas', true);
    await missing.context.close();

    const editor = await open('editor', '#/proyek/proj_e2e_b/rab');
    await editor.page.getByText('Tab pada tautan khusus Editor', { exact: false }).waitFor({ timeout: 10000 });
    await waitHash(editor.page, '#/proyek/proj_e2e_b/dashboard');
    check('Peran Peninjau di proyek: tab RAB dari tautan dialihkan ke Dashboard', /Proyek B/.test(await projectLabel(editor.page)));
    check('Peninjau: tanpa galat halaman', editor.problems.length === 0, editor.problems.join(' | '));
    await editor.context.close();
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
