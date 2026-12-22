// Uji browser pencarian global lintas proyek & item (4.15.0) memakai harness e2e.
// node e2e/search.mjs (setelah build harness) atau `npm run test:e2e -- search`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4197'], { stdio: 'ignore' });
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
  await page.goto(`http://localhost:4197/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.evaluate(() => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    const item = (uraian, satuan, harga, volume, order) => ({ code: '', uraian, satuan, harga, hargaDefault: harga, volume, custom: true, order });
    srv.apply({
      [`sr_studio_v3/${ws}/docs/proj_e2e_a/boq/cats/tanah_pondasi/items/e2e-bata`]: item('Pasangan dinding bata merah 1:4', 'm2', 150000, 20, 50),
      [`sr_studio_v3/${ws}/docs/proj_e2e_b/boq/cats/struktur/items/e2e-bata`]: item('Pasangan bata merah 1:2 trasram', 'm2', 160000, 50, 60),
    });
    srv.rules = rules;
  });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const card = (page, name) => page.locator('article').filter({ has: page.getByRole('heading', { name }) });
const palette = (page) => page.getByRole('dialog', { name: 'Pencarian global' });
async function search(page, text) {
  await page.keyboard.press('Control+k');
  await palette(page).waitFor({ timeout: 8000 });
  await palette(page).getByLabel('Cari modul, proyek, atau item').fill(text);
}
const projectLabel = (page) => page.locator('header').first().innerText();

try {
  /* ------------------------------------------------------------ Master */
  const { context, page, problems } = await open('master');
  await card(page, 'Proyek A').getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  // Saring RAB Proyek A sampai semua item tersembunyi.
  await page.getByPlaceholder(/Cari item/i).first().fill('tidak-ada-yang-cocok').catch(() => {});

  await search(page, 'bata merah');
  const list = palette(page).getByRole('listbox', { name: 'Hasil pencarian' });
  await list.getByRole('option', { name: /Pasangan bata merah 1:2 trasram — Proyek B/ }).waitFor({ timeout: 10000 });
  const options = await list.getByRole('option').allInnerTexts();
  const itemOptions = options.filter((text) => /Pasangan/.test(text));
  check('Item lintas proyek: Proyek A (aktif) & Proyek B (dimuat)', itemOptions.length === 2 && itemOptions.some((t) => /Proyek A/.test(t)) && itemOptions.some((t) => /Proyek B/.test(t)), JSON.stringify(itemOptions).slice(0, 300));
  check('Hasil memuat volume & nilai', itemOptions.some((t) => /50 m2/.test(t) && /Rp 8\.000\.000/.test(t)));

  // Keyboard: pilih item Proyek B.
  const indexB = itemOptions.findIndex((t) => /trasram/.test(t));
  const allTexts = options;
  const target = allTexts.findIndex((t) => /trasram/.test(t));
  for (let i = 0; i < target; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const rowB = page.locator('tr[data-row-key="struktur/e2e-bata"]');
  await rowB.waitFor({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('tr[data-row-key="struktur/e2e-bata"]')?.getAttribute('aria-current') === 'true', null, { timeout: 8000 });
  const inView = await page
    .waitForFunction(() => {
      const box = document.querySelector('tr[data-row-key="struktur/e2e-bata"]').getBoundingClientRect();
      return box.top >= 0 && box.bottom <= window.innerHeight;
    }, null, { timeout: 5000 })
    .then(() => true, () => false);
  check('Enter → Proyek B, tab RAB, baris tujuan tersorot & terlihat', /Proyek B/.test(await projectLabel(page)) && inView && indexB >= 0, `inView=${inView}`);

  // Kembali ke Proyek A lewat pencarian proyek, lalu lompat ke item yang tersembunyi saringan.
  await search(page, 'proyek a');
  await palette(page).getByRole('option', { name: /^Proyek A/ }).click();
  await page.waitForFunction(() => /Proyek A/.test(document.querySelector('header')?.innerText || ''), null, { timeout: 8000 });
  await page.getByRole('button', { name: 'RAB', exact: false }).first().click().catch(() => {});
  await search(page, 'dinding bata');
  await palette(page).getByRole('option', { name: /Pasangan dinding bata merah 1:4 — Proyek A/ }).click();
  const rowA = page.locator('tr[data-row-key="tanah_pondasi/e2e-bata"]');
  await rowA.waitFor({ timeout: 10000 });
  const flashedA = await page.waitForFunction(() => document.querySelector('[data-row-key="tanah_pondasi/e2e-bata"]')?.getAttribute('aria-current') === 'true', null, { timeout: 8000 }).then(() => true, () => false);
  check('Item di proyek aktif: kategori dibuka & saringan dibersihkan', flashedA);

  // Item kosong (template) hanya bila diminta.
  await search(page, 'juru ukur');
  await page.waitForTimeout(400);
  const before = await palette(page).getByRole('option', { name: /Juru Ukur —/ }).count();
  await palette(page).getByLabel('termasuk item belum diisi').check();
  await palette(page).getByRole('option', { name: /Juru Ukur — Proyek B/ }).first().waitFor({ timeout: 8000 });
  const after = await palette(page).getByRole('option', { name: /Juru Ukur —/ }).count();
  check('Item belum diisi disembunyikan kecuali dicentang', before === 0 && after >= 2, `${before} → ${after}`);

  // Modul tetap bisa dicari.
  await palette(page).getByLabel('Cari modul, proyek, atau item').fill('atap');
  await palette(page).getByRole('option', { name: /Atap/ }).first().click();
  await page.waitForTimeout(500);
  check('Modul tetap bisa dicari & dibuka', !(await palette(page).count()));
  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Peninjau di Proyek B */
  {
    const viewer = await open('editor');
    await search(viewer.page, 'trasram');
    await palette(viewer.page).getByRole('option', { name: /trasram — Proyek B/ }).click();
    await viewer.page.getByText('tab RAB khusus Editor', { exact: false }).waitFor({ timeout: 8000 });
    check('Peninjau: proyek dibuka untuk ditinjau + keterangan', /Proyek B/.test(await projectLabel(viewer.page)));
    check('Peninjau: tanpa galat halaman', viewer.problems.length === 0, viewer.problems.join(' | '));
    await viewer.context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await search(mobile.page, 'bata');
    await palette(mobile.page).getByRole('option').first().waitFor({ timeout: 10000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: pencarian tanpa scroll horizontal', overflow <= 1, `${overflow}px`);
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
