// Uji browser "sedang diedit oleh…" & notifikasi perubahan (4.14.0) memakai harness e2e.
// node e2e/collab.mjs (setelah build harness) atau `npm run test:e2e -- collab`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4196'], { stdio: 'ignore' });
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
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4196/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  const cardA = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await cardA.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  return { context, page, problems };
}
const serverWrite = (page, patch) =>
  page.evaluate((relative) => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    const absolute = {};
    for (const [key, value] of Object.entries(relative)) absolute[`sr_studio_v3/${ws}/${key}`] = value;
    srv.apply(absolute);
    srv.rules = rules;
  }, patch);
const tree = (page) => page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]);
const row = (page, key) => page.locator(`[data-row-key="${key}"]`).first();

try {
  const { context, page, problems } = await open('master');
  const now = Date.now();
  const edi = { id: 'dev-edi', uid: 'e2e-editor', name: 'Edi (Editor)', role: 'editor', docId: 'proj_e2e_a', since: now, at: now };

  /* ------------------------------------------------------------ Orang lain sedang mengedit */
  await serverWrite(page, { 'presence/s-edi': { ...edi, focus: 'persiapan/persiapan-0', focusAt: now } });
  const indicator = row(page, 'persiapan/persiapan-0').getByRole('status', { name: 'Sedang diedit oleh Edi (Editor)' });
  await indicator.waitFor({ timeout: 8000 });
  const shadow = await row(page, 'persiapan/persiapan-0').evaluate((el) => el.style.boxShadow);
  check('Baris yang difokuskan Edi ditandai (inisial + garis warna)', /3px 0px 0px inset|inset 3px 0px 0px/.test(shadow) && (await indicator.innerText()).includes('E'), shadow);
  await serverWrite(page, { 'presence/s-edi': { ...edi, focus: 'persiapan/persiapan-0', focusAt: now - 11 * 60 * 1000 } });
  await indicator.waitFor({ state: 'detached', timeout: 8000 });
  check('Penanda fokus basi (>10 menit) diabaikan', true);
  await serverWrite(page, { 'presence/s-edi': { ...edi, docId: 'proj_e2e_b', focus: 'persiapan/persiapan-0', focusAt: now } });
  await page.waitForTimeout(500);
  check('Fokus di proyek lain tidak ditampilkan', (await row(page, 'persiapan/persiapan-0').getByRole('status').count()) === 0);

  /* ------------------------------------------------------------ Fokus sendiri diumumkan */
  await row(page, 'persiapan/persiapan-1').locator('input[type=number]').last().click();
  await page.waitForFunction(() => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    return Object.values(ws.presence || {}).some((s) => s.uid === 'e2e-master' && s.focus === 'persiapan/persiapan-1');
  }, null, { timeout: 8000 });
  check('Fokus baris sendiri diumumkan lewat presence', true);
  await page.getByRole('heading', { name: /Rencana Anggaran Biaya|BoQ|RAB/ }).first().click().catch(() => page.mouse.click(5, 5));
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.waitForFunction(() => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    return Object.values(ws.presence || {}).some((s) => s.uid === 'e2e-master' && !s.focus);
  }, null, { timeout: 8000 });
  check('Keluar dari baris → penanda fokus dihapus', true);

  /* ------------------------------------------------------------ Perubahan dari orang lain */
  await serverWrite(page, {
    'itemHistory/proj_e2e_a/h_edi_1': {
      at: Date.now(),
      by: { id: 'dev-edi', uid: 'e2e-editor', name: 'Edi (Editor)' },
      ref: 'persiapan/persiapan-2',
      kind: 'item',
      op: 'update',
      label: 'Mandor',
      catId: 'persiapan',
      itemKey: 'persiapan-2',
      changes: { volume: { from: 0, to: 2 } },
    },
  });
  await page.getByText('Edi (Editor) mengubah 1 isian RAB: Mandor').waitFor({ timeout: 8000 });
  const highlighted = row(page, 'persiapan/persiapan-2');
  await highlighted.getByText('✎ Edi').waitFor({ timeout: 5000 });
  check('Perubahan Edi: toast + baris disorot dengan nama', /bg-amber-100/.test(await highlighted.getAttribute('class')));
  await highlighted.getByText('✎ Edi').waitFor({ state: 'detached', timeout: 15000 });
  check('Sorotan hilang setelah beberapa detik', true);

  // Perubahan sendiri tidak memicu pemberitahuan.
  await row(page, 'persiapan/persiapan-3').locator('input[type=number]').last().fill('2');
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.waitForTimeout(3500);
  const data = await tree(page);
  const ownEntries = Object.values(data.itemHistory?.proj_e2e_a || {}).filter((entry) => entry.by?.uid === 'e2e-master');
  check('Suntingan sendiri tercatat di riwayat tanpa toast "mengubah"', ownEntries.length > 0 && (await page.getByText(/Rafi \(Master\) mengubah/).count()) === 0, `${ownEntries.length} entri`);
  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await serverWrite(mobile.page, { 'presence/s-edi': { ...edi, focus: 'persiapan/persiapan-0', focusAt: Date.now() } });
    await row(mobile.page, 'persiapan/persiapan-0').getByRole('status').waitFor({ timeout: 8000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: penanda di tabel tanpa scroll horizontal halaman', overflow <= 1, `${overflow}px`);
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
