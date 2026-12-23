// Uji browser Pemeriksa RAB: lencana tombol, daftar temuan, perbaikan (harga daftar, gabung item ganda), Lihat, Batalkan.
// node e2e/audit.mjs (setelah build harness) atau `npm run test:e2e -- audit`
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
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4202'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  await page.goto('http://localhost:4202/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });

  // Masalah yang disuntik seperti suntingan pengguna lain: harga belum ikut daftar, harga 0, item ganda.
  await page.evaluate(() => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    const base = `sr_studio_v3/${ws}/docs/proj_e2e_a/boq/cats/persiapan/items`;
    srv.apply({
      [`${base}/persiapan-0/harga`]: 100000,
      [`${base}/persiapan-0/hargaDefault`]: 100000,
      [`${base}/e2e-nol`]: { code: '', uraian: 'Urugan pasir e2e', satuan: 'm3', harga: 0, hargaDefault: 0, volume: 2, custom: true, order: 90 },
      [`${base}/e2e-dup-a`]: { code: '', uraian: 'Pasangan bata e2e', satuan: 'm2', harga: 150000, hargaDefault: 150000, volume: 3, custom: true, order: 91 },
      [`${base}/e2e-dup-b`]: { code: '', uraian: 'Pasangan  Bata e2e', satuan: 'm²', harga: 150000, hargaDefault: 150000, volume: 2, custom: true, order: 92 },
    });
    srv.rules = rules;
  });
  const items = () =>
    page.evaluate(() => {
      const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
      return ws.docs.proj_e2e_a.boq.cats.persiapan.items;
    });
  const badge = page.locator('[data-audit-badge]');
  await page.waitForFunction(() => document.querySelector('[data-audit-badge]')?.textContent.trim() === '3', null, { timeout: 15000 }).catch(() => {});
  check('Lencana tombol: 1 galat + 2 peringatan, berwarna galat', (await badge.innerText()).trim() === '3' && (await badge.getAttribute('data-audit-badge')) === 'error', `${await badge.innerText()} / ${await badge.getAttribute('data-audit-badge')}`);

  await page.getByRole('button', { name: /Periksa RAB/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Pemeriksa RAB' });
  await dialog.waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(TMP, 'audit-modal.png') });
  const rules = await dialog.locator('li[data-rule]').evaluateAll((nodes) => nodes.map((node) => node.dataset.rule));
  check('Temuan: harga 0 (paling atas), item ganda, harga belum ikut daftar', rules[0] === 'price-zero' && rules.includes('duplicate') && rules.includes('price-outdated'), rules.join(', '));
  const outdated = dialog.locator('li[data-rule="price-outdated"]');
  check('Dampak harga ditampilkan (+Rp 135.000 = 45.000 × 3 OH)', /Dampak perbaikan ke total: \+Rp\s?135\.000/.test(await outdated.innerText()), (await outdated.innerText()).replace(/\s+/g, ' '));

  await outdated.getByRole('button', { name: 'Pakai harga daftar' }).click();
  await page.waitForTimeout(1500);
  let now = await items();
  check('Perbaiki harga → harga & harga bawaan mengikuti daftar (Rp 145.000)', now['persiapan-0'].harga === 145000 && now['persiapan-0'].hargaDefault === 145000, JSON.stringify(now['persiapan-0']));

  await dialog.locator('li[data-rule="duplicate"]').getByRole('button', { name: /Gabungkan/ }).click();
  await page.waitForTimeout(1500);
  now = await items();
  check('Gabungkan item ganda → volume 3 + 2 = 5, duplikat dihapus', now['e2e-dup-a'].volume === 5 && !now['e2e-dup-b'], JSON.stringify({ a: now['e2e-dup-a']?.volume, b: now['e2e-dup-b'] ?? null }));
  check('Sisa temuan: hanya harga 0', (await dialog.locator('li[data-rule]').count()) === 1 && (await dialog.locator('li[data-rule="price-zero"]').count()) === 1);

  await dialog.locator('li[data-rule="price-zero"]').getByRole('button', { name: 'Lihat' }).click();
  await page.waitForFunction(() => document.querySelector('tr[data-row-key="persiapan/e2e-nol"]')?.getAttribute('aria-current') === 'true', null, { timeout: 8000 }).catch(() => {});
  const row = page.locator('tr[data-row-key="persiapan/e2e-nol"]');
  check('Lihat → modal tertutup & baris item disorot', (await dialog.count()) === 0 && (await row.isVisible()) && (await row.getAttribute('aria-current')) === 'true', `dialog ${await dialog.count()}, aria-current ${await row.getAttribute('aria-current')}`);
  check('Lencana kini 1 galat', (await badge.innerText()).trim() === '1');

  await page.getByRole('button', { name: /^Batalkan/ }).first().click();
  await page.waitForTimeout(1500);
  now = await items();
  check('Batalkan (undo) mengembalikan gabungan', now['e2e-dup-a'].volume === 3 && now['e2e-dup-b']?.volume === 2, JSON.stringify({ a: now['e2e-dup-a']?.volume, b: now['e2e-dup-b']?.volume }));

  check('Tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();
} catch (error) {
  check('Skenario selesai tanpa pengecualian', false, String(error).slice(0, 300));
} finally {
  await browser.close();
  server.kill();
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `${failed} cek GAGAL dari ${results.length}` : `SEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
