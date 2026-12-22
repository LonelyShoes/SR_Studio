// Uji browser modul AHSP (4.4.0) memakai harness e2e (server memori + simulator aturan).
// node e2e/ahsp.mjs (setelah build harness) atau `npm run test:e2e -- ahsp`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4186'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4186/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await card.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}

const serverItem = (page, uraian) =>
  page.evaluate((name) => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    for (const cat of Object.values(ws.docs.proj_e2e_a.boq.cats)) {
      for (const item of Object.values(cat.items || {})) if (item.uraian === name) return item;
    }
    return null;
  }, uraian);
const row = (page, uraian) => page.locator('tbody tr').filter({ has: page.locator(`input[value="${uraian}"]`) }).first();
const priceText = async (page, uraian) => ((await row(page, uraian).getByTitle(/Harga dihitung dari analisa/).innerText()) || '').trim();
const GALIAN = 'Galian tanah biasa sedalam s.d. 1 m';

try {
  const { context, page, problems } = await open('master');

  /* -------------------------------------------------------------- Tambah dari pustaka */
  await page.getByRole('button', { name: /Pekerjaan dari AHSP/ }).click();
  const picker = page.getByRole('dialog', { name: /Tambah pekerjaan dari analisa/ });
  await picker.waitFor({ timeout: 5000 });
  await picker.getByLabel('Cari analisa').fill('galian sedalam 1');
  await picker.getByRole('button', { name: new RegExp(GALIAN) }).click();
  const preview = (await picker.innerText()).replace(/\s+/g, ' ');
  check('Pratinjau: rincian koefisien & harga satuan Rp 124.300', /0,75 OH/.test(preview) && /Rp 124\.300/.test(preview), preview.slice(0, 120));
  check('Kategori tujuan mengikuti analisa', (await picker.locator('select').last().inputValue()) === 'tanah_pondasi');
  await picker.getByLabel('Volume awal').fill('10');
  await picker.getByRole('button', { name: /Tambahkan ke RAB/ }).click();
  await picker.waitFor({ state: 'detached', timeout: 5000 });
  await row(page, GALIAN).waitFor({ timeout: 5000 });
  check('Item muncul di RAB dengan harga dari analisa', /124\.300/.test(await priceText(page, GALIAN)), await priceText(page, GALIAN));
  await page.waitForTimeout(2200);
  const saved = await serverItem(page, GALIAN);
  check('Tersimpan ke cloud: harga, volume & analisa (source "AHSP:")', saved?.harga === 124300 && saved?.volume === 10 && String(saved?.source).startsWith('AHSP:'), JSON.stringify({ h: saved?.harga, v: saved?.volume }));

  /* -------------------------------------------------------------- Edit koefisien */
  await row(page, GALIAN).getByRole('button', { name: /Analisa harga/ }).click();
  const editor = page.getByRole('dialog', { name: /Analisa harga satuan/ });
  await editor.waitFor({ timeout: 5000 });
  const koef = editor.getByLabel('Koefisien Pekerja');
  await koef.click();
  await koef.fill('0,9');
  const editorText = (await editor.innerText()).replace(/\s+/g, ' ');
  check('Editor: F berubah langsung (0,9 OH → Rp 148.225)', /Rp 148\.225/.test(editorText), editorText.slice(-160));
  check('Editor: kolom kebutuhan untuk volume 10', /9 OH/.test(editorText));
  await page.screenshot({ path: path.join(TMP, 'ahsp-editor.png') });
  await editor.getByRole('button', { name: /Simpan/ }).click();
  await editor.waitFor({ state: 'detached', timeout: 5000 });
  check('Simpan: harga item RAB jadi 148.225', /148\.225/.test(await priceText(page, GALIAN)));

  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('Undo mengembalikan analisa & harga (124.300)', /124\.300/.test(await priceText(page, GALIAN)));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(2500);
  check('Redo (148.225) & tersinkron', /148\.225/.test(await priceText(page, GALIAN)) && (await serverItem(page, GALIAN))?.harga === 148225);

  /* -------------------------------------------------------------- Riwayat analisa */
  await row(page, GALIAN).getByRole('button', { name: new RegExp(`Riwayat perubahan ${GALIAN}`) }).click();
  const history = page.getByRole('dialog', { name: /Riwayat item/ });
  await history.waitFor({ timeout: 5000 });
  await history.getByText(/Koef\. Pekerja/).waitFor({ timeout: 5000 });
  const historyText = (await history.innerText()).replace(/\s+/g, ' ');
  check('Riwayat menampilkan perubahan koefisien yang terbaca', /Koef\. Pekerja: 0,75 → 0,9/.test(historyText), historyText.slice(0, 200));
  await page.screenshot({ path: path.join(TMP, 'ahsp-history.png') });
  await history.getByRole('button', { name: 'Tutup' }).click();

  /* -------------------------------------------------------------- Perangkat lama mengubah harga langsung */
  await page.evaluate((name) => {
    const srv = globalThis.__SR_E2E__.server;
    const wsKey = Object.keys(srv.tree.sr_studio_v3)[0];
    const cats = srv.tree.sr_studio_v3[wsKey].docs.proj_e2e_a.boq.cats;
    for (const [catKey, cat] of Object.entries(cats)) {
      for (const [itemKey, item] of Object.entries(cat.items || {})) {
        if (item.uraian !== name) continue;
        const rules = srv.rules;
        srv.rules = null;
        srv.apply({ [`sr_studio_v3/${wsKey}/docs/proj_e2e_a/boq/cats/${catKey}/items/${itemKey}/harga`]: 999 });
        srv.rules = rules;
      }
    }
  }, GALIAN);
  await page.waitForTimeout(800);
  const flagged = row(page, GALIAN).getByTitle(/Harga berbeda dari hasil analisa/);
  check('Harga yang diubah perangkat lama ditandai berbeda dari analisa', (await flagged.count()) === 1);
  await row(page, GALIAN).getByRole('button', { name: /Analisa harga/ }).click();
  const editor3 = page.getByRole('dialog', { name: /Analisa harga satuan/ });
  await editor3.getByText(/berbeda dari hasil analisa ini/).waitFor({ timeout: 5000 });
  await editor3.getByRole('button', { name: /Simpan/ }).click();
  await editor3.waitFor({ state: 'detached', timeout: 5000 });
  check('Simpan menyelaraskan harga kembali ke hasil analisa', /148\.225/.test(await priceText(page, GALIAN)));

  /* -------------------------------------------------------------- Analisa kustom */
  const pondasiAdd = page.locator('div').filter({ has: page.getByPlaceholder(/Tambah item kustom/) }).getByRole('button', { name: 'AHSP' }).first();
  await pondasiAdd.click();
  const picker2 = page.getByRole('dialog', { name: /Tambah pekerjaan dari analisa/ });
  await picker2.getByRole('button', { name: /Analisa kustom/ }).click();
  await picker2.getByPlaceholder(/Pasang batu alam/).fill('Pasang batu alam dinding');
  await picker2.getByRole('button', { name: /Tambahkan ke RAB/ }).click();
  const editor2 = page.getByRole('dialog', { name: /Analisa harga satuan/ });
  await editor2.waitFor({ timeout: 5000 });
  check('Analisa kustom: editor terbuka otomatis', true);
  const search = editor2.getByLabel('Cari komponen dari daftar harga');
  await search.fill('tukang batu');
  await editor2.getByRole('button', { name: /Tukang Batu/ }).first().click();
  await editor2.getByLabel('Koefisien Tukang Batu').fill('0,5');
  await search.fill('semen portland');
  await editor2.getByRole('button', { name: /M\.52 Semen Portland/ }).first().click();
  await editor2.getByLabel('Koefisien Semen Portland').fill('0,1');
  await editor2.getByLabel('Tambah komponen bahan manual').click();
  const manual = editor2.getByLabel('Uraian komponen');
  await manual.fill('Batu alam andesit');
  check('Komponen manual: spasi antar kata tetap saat mengetik', (await manual.inputValue()) === 'Batu alam andesit');
  await editor2.getByLabel('Harga dasar Batu alam andesit').fill('150.000');
  await editor2.getByLabel('Koefisien Batu alam andesit').fill('1,05');
  const text2 = (await editor2.innerText()).replace(/\s+/g, ' ');
  // (0,5 × 160.000 + 0,1 × 69.950 + 1,05 × 150.000) × 1,1 = (80.000 + 6.995 + 157.500) × 1,1 = 268.944,5 → 268.945
  check('Analisa kustom: total benar (Rp 268.945)', /Rp 268\.945/.test(text2), text2.slice(-140));
  await editor2.getByRole('button', { name: /Simpan/ }).click();
  await editor2.waitFor({ state: 'detached', timeout: 5000 });
  check('Item kustom berharga hasil analisa', /268\.945/.test(await priceText(page, 'Pasang batu alam dinding')));

  /* -------------------------------------------------------------- Ekspor Excel */
  await page.waitForTimeout(2000);
  const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('button', { name: 'Download Excel' }).click();
  const download = await downloadPromise;
  const file = path.join(TMP, 'ahsp-export.xlsx');
  await download.saveAs(file);
  const workbook = XLSX.read(readFileSync(file));
  const sheet = workbook.Sheets['Analisa Harga Satuan'];
  const sheetText = sheet ? JSON.stringify(XLSX.utils.sheet_to_json(sheet, { header: 1 })) : '';
  check('Excel: lembar "Analisa Harga Satuan" berisi kedua item', Boolean(sheet) && sheetText.includes(GALIAN) && sheetText.includes('Pasang batu alam dinding'), workbook.SheetNames.join(', '));

  check('Tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* -------------------------------------------------------------- HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await mobile.page.getByRole('button', { name: /Pekerjaan dari AHSP/ }).click();
    const dlg = mobile.page.getByRole('dialog', { name: /Tambah pekerjaan dari analisa/ });
    await dlg.waitFor({ timeout: 5000 });
    await dlg.getByRole('button', { name: /Pasang lantai keramik 30/ }).click();
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: pemilih AHSP tanpa scroll horizontal halaman', overflow <= 1, `${overflow}px`);
    await mobile.page.screenshot({ path: path.join(TMP, 'ahsp-mobile.png') });
    check('HP: tanpa galat halaman', mobile.problems.length === 0, mobile.problems.join(' | '));
    await mobile.context.close();
  }
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 500));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
