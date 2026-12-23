// Uji browser tabel BoQ ringan di HP (4.16.0) memakai harness e2e.
// node e2e/mobile-boq.mjs (setelah build harness) atau `npm run test:e2e -- mobile-boq`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4198'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1366, height: 900 };

async function open(viewport) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 640 });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('http://localhost:4198/?as=master', { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  // 45 item kustom di "Pekerjaan Struktur" untuk menguji pembagian halaman.
  await page.evaluate(() => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    const patch = {};
    for (let i = 1; i <= 45; i++) {
      patch[`sr_studio_v3/${ws}/docs/proj_e2e_a/boq/cats/struktur/items/hp-${i}`] = { code: '', uraian: `Item uji HP nomor ${i}`, satuan: 'm2', harga: 1000 * i, hargaDefault: 1000 * i, volume: i, custom: true, order: 100 + i };
    }
    srv.apply(patch);
    srv.rules = rules;
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  const cardA = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await cardA.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  await page.waitForTimeout(600);
  return { context, page, problems };
}
const countInputs = (page) => page.evaluate(() => document.querySelectorAll('[data-undo-scope] main input').length);
const tree = (page) => page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]);

try {
  const desktop = await open(DESKTOP);
  const desktopInputs = await countInputs(desktop.page);
  const desktopRows = await desktop.page.locator('tr[data-row-key]').count();
  await desktop.context.close();

  const { context, page, problems } = await open(PHONE);
  const phoneInputs = await countInputs(page);
  const phoneRows = await page.locator('li[data-row-key]').count();
  check('HP: tanpa tabel ratusan input (input jauh lebih sedikit)', desktopRows > 60 && phoneInputs <= desktopInputs / 5 && (await page.locator('tr[data-row-key]').count()) === 0, `desktop ${desktopInputs} input/${desktopRows} baris → HP ${phoneInputs} input/${phoneRows} item`);
  const more = page.getByRole('button', { name: /Tampilkan 30 item lagi/ });
  check('Kategori besar dibagi per 30 item', (await more.count()) === 1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('HP: tanpa scroll horizontal', overflow <= 1, `${overflow}px`);

  const searchTop = await page.getByPlaceholder(/Cari item di seluruh kategori/).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  check('HP: pencarian RAB ada di layar pertama', searchTop < PHONE.height, `${Math.round(searchTop)}px`);
  const panel = page.locator('[data-panel="proyek"]');
  await panel.getByRole('button').first().click();
  const fieldCount = await panel.locator('input').count();
  await panel.getByRole('button').first().click();
  check('Panel data proyek bisa dibuka & ditutup', fieldCount === 6 && (await panel.locator('input').count()) === 0, `${fieldCount} isian`);

  // Ketuk item → lembar sunting satu item.
  const first = page.locator('li[data-row-key="persiapan/persiapan-1"] button');
  await first.click();
  const sheet = page.getByRole('dialog').filter({ has: page.getByLabel('Volume item') });
  await sheet.waitFor({ timeout: 8000 });
  await sheet.getByLabel('Volume item').fill('7');
  await page.waitForFunction(() => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    return Object.values(ws.presence || {}).some((s) => s.uid === 'e2e-master' && s.focus === 'persiapan/persiapan-1');
  }, null, { timeout: 8000 });
  check('Lembar sunting: fokus baris diumumkan (sedang diedit)', true);
  const sheetTotal = (await sheet.innerText()).replace(/\s+/g, ' ');
  await sheet.getByRole('button', { name: 'Selesai' }).click();
  await page.waitForTimeout(2500);
  let data = await tree(page);
  check('Volume dari lembar tersimpan ke cloud & daftar diperbarui', data.docs.proj_e2e_a.boq.cats.persiapan.items['persiapan-1'].volume === 7 && /7 OH/.test(await page.locator('li[data-row-key="persiapan/persiapan-1"]').innerText()), sheetTotal.slice(0, 120));

  // Item kustom: ubah uraian & satuan dari lembar.
  await more.click();
  await page.locator('li[data-row-key="struktur/hp-2"] button').click();
  await sheet.waitFor({ timeout: 8000 });
  await sheet.getByLabel('Uraian item', { exact: true }).fill('Item uji HP diganti');
  await sheet.getByLabel('Satuan item', { exact: true }).fill('m3');
  await sheet.getByRole('button', { name: 'Tutup item' }).click();
  await page.waitForTimeout(2500);
  data = await tree(page);
  const custom = data.docs.proj_e2e_a.boq.cats.struktur.items['hp-2'];
  check('Item kustom: uraian & satuan dari lembar tersimpan', custom.uraian === 'Item uji HP diganti' && custom.satuan === 'm3', JSON.stringify(custom));
  const presenceCleared = await page.evaluate(() => Object.values(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].presence || {}).every((s) => s.uid !== 'e2e-master' || !s.focus));
  check('Menutup lembar menghapus penanda fokus', presenceCleared);

  // Pencarian ke item di halaman berikutnya → halaman diperluas, item tersorot.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Pencarian global' });
  await palette.getByLabel('Cari modul, proyek, atau item').fill('nomor 44');
  await palette.getByRole('option', { name: /Item uji HP nomor 44/ }).click();
  const target = page.locator('li[data-row-key="struktur/hp-44"]');
  await target.waitFor({ timeout: 10000 });
  check('Lompat dari pencarian ke item ke-44: halaman diperluas & tersorot', (await target.getAttribute('aria-current')) === 'true');

  // Layar sentuh: kontrol minimal 44 px & teks minimal 12 px, di RAB dan kalkulator.
  for (const slug of ['rab', 'pondasi', 'dinding', 'atap', 'sanitasi']) {
    await page.evaluate((next) => { window.location.hash = `#/proyek/proj_e2e_a/${next}`; }, slug);
    await page.waitForTimeout(1200);
    const bad = await page.evaluate(() => {
      const visible = (el) => el.getBoundingClientRect().width > 1 && !el.closest('.sr-only, svg');
      const small = [...document.querySelectorAll('button, select, input')].filter(visible).filter((el) => {
        const target = /checkbox|radio|file/.test(el.type) ? el.closest('label') || el : el;
        return target.getBoundingClientRect().height < 43.5;
      });
      const tiny = [...document.querySelectorAll('body *')].filter(visible).filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 12);
      return [...small, ...tiny].slice(0, 4).map((el) => `${el.tagName} ${(el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30)}`);
    });
    check(`HP: ukuran sentuh & teks di ${slug}`, bad.length === 0, bad.join(' | '));
  }

  check('HP: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 600));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
