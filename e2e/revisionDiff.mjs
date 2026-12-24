// Uji browser perbandingan revisi RAB: simpan versi, ubah volume/harga/item, bandingkan, unduh Excel, dan tampilan HP.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';
import { ACTION_TIMEOUT, HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4216'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const problems = [];
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};
const flat = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ');

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT);
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  await page.goto('http://localhost:4216/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  const modal = page.getByRole('dialog', { name: 'Riwayat versi proyek' });
  const openRevisions = async () => {
    await page.getByRole('button', { name: 'Bandingkan revisi' }).click();
    await modal.waitFor();
  };
  const snapshot = async (note) => {
    await openRevisions();
    await modal.getByRole('button', { name: 'Ambil Snapshot Sekarang' }).click();
    await modal.getByPlaceholder(/Catatan snapshot/).fill(note);
    await modal.getByRole('button', { name: 'Simpan', exact: true }).click();
    await modal.getByText(note).waitFor();
  };
  const compare = (note) => modal.locator('.rounded-2xl').filter({ hasText: note }).last().getByRole('button', { name: 'Bandingkan', exact: true }).click();
  const close = () => modal.getByRole('button', { name: 'Tutup', exact: true }).last().click();
  const row = (code) => page.locator('tbody tr').filter({ hasText: code }).first();
  const diff = modal.locator('[data-revision-diff]');

  await snapshot('Penawaran awal');
  await compare('Penawaran awal');
  await diff.waitFor();
  check('Tanpa perubahan: dinyatakan sama', /Tidak ada item yang berubah/.test(await flat(diff)), await flat(diff));
  await close();

  const inputs = row('L.01.01').locator('input[type=number]');
  const price = 145000; // harga Pekerja di data contoh
  await inputs.last().fill('8'); // semula 3
  await row('L.03.01').locator('input[type=number]').last().fill('2');
  await page.waitForTimeout(2000);
  await openRevisions();
  await compare('Penawaran awal');
  await page.waitForTimeout(300);
  const text = await flat(diff);
  check('Item berubah dan item baru terdaftar', (await diff.locator('[data-diff-row="ubah"]').count()) === 1 && (await diff.locator('[data-diff-row="tambah"]').count()) === 1, text);
  const changed = await flat(diff.locator('[data-diff-row="ubah"]'));
  const rise = `+Rp ${(5 * price).toLocaleString('id-ID')}`;
  check('Volume lama → baru dan selisih harganya', /Volume 3 → 8/.test(changed) && changed.includes(rise), `${changed} (harus ${rise})`);
  const money = (value) => Number(value.replace(/[^\d−]/g, '').replace('−', '-'));
  const parts = await diff.locator('[data-diff-effects] dd').allInnerTexts();
  const total = (await diff.locator('[data-diff-total]').innerText()).split(' (')[0];
  check('Rincian penyebab berjumlah sama dengan selisih total', Math.abs(parts.reduce((s, v) => s + money(v), 0) - money(total)) <= parts.length, `${parts.join(' | ')} = ${total}`);
  await diff.scrollIntoViewIfNeeded();
  await shot(page, 'revisi');

  const [download] = await Promise.all([page.waitForEvent('download'), diff.getByRole('button', { name: 'Unduh Excel' }).click()]);
  const file = path.join(TMP, 'banding-revisi.xlsx');
  await download.saveAs(file);
  const sheet = XLSX.read(readFileSync(file)).Sheets['Perbandingan Revisi'];
  check('Excel berisi rumus selisih', sheet.K7?.f === 'J7-I7' && sheet.A1.v === 'PERBANDINGAN REVISI RAB', JSON.stringify(sheet.K7));
  await close();

  await snapshot('Setelah negosiasi');
  await compare('Setelah negosiasi');
  const select = diff.getByLabel('Bandingkan dengan');
  const older = await select.locator('option').filter({ hasText: 'Revisi #' }).last().getAttribute('value');
  await select.selectOption(older);
  await page.waitForTimeout(200);
  check('Dua revisi dibandingkan dari lama ke baru', /Volume 3 → 8/.test(await flat(diff)) && /Revisi #\d+.* → Revisi #\d+/.test(await flat(diff)), (await flat(diff)).slice(0, 260));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await diff.scrollIntoViewIfNeeded();
  const wide = await modal.evaluate((node) => Math.max(node.scrollWidth - node.clientWidth, ...[...node.querySelectorAll('[data-revision-diff], [data-revision-diff] *')].map((e) => Math.round(e.getBoundingClientRect().right - window.innerWidth))));
  check('HP: perbandingan tidak melebar ke samping', wide <= 0, `${wide}px`);
  const small = await diff.locator('button, select').evaluateAll((all) => all.filter((e) => e.getBoundingClientRect().height < 44).length);
  check('HP: tombol cukup besar untuk disentuh', small === 0, `${small} terlalu kecil`);
  await shot(page, 'revisi-hp');
  check('Tidak ada galat di konsol', problems.length === 0, problems.join(' ; '));
} catch (error) {
  const open = browser.contexts().at(-1)?.pages().at(-1);
  if (open) await shot(open, 'gagal').catch(() => {});
  check('Uji berjalan sampai selesai', false, String(error).slice(0, 500));
} finally {
  await browser.close().catch(() => {});
  server.kill();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} lulus`);
process.exit(results.every(Boolean) ? 0 : 1);
