// Uji browser komponen biaya & pemberitahuan rilis baru (4.7.0) memakai harness e2e.
// node e2e/costs.mjs (setelah build harness) atau `npm run test:e2e -- costs`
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
const dist = HARNESS_DIR;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const versionFile = path.join(dist, 'version.json');
const builtVersion = JSON.parse(readFileSync(versionFile, 'utf8')).version;
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), dist, noCsp, '4189'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const rp = (value) => `Rp ${Math.round(value).toLocaleString('id-ID')}`;

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4189/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  return { context, page, problems };
}
const openBoQ = async (page) => {
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await card.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
};
const hudTotal = async (page) => (await page.locator('span', { hasText: 'Total RAB' }).last().locator('..').innerText()).replace(/\s+/g, ' ');
const ws = (page, fn) => page.evaluate((src) => new Function('ws', src)(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]), fn);

try {
  const { context, page, problems } = await open('master');
  await openBoQ(page);
  // Proyek A: Pekerja 3 OH × 145.000 = 435.000 biaya langsung.
  const direct = 435000;
  check('Awal: Total RAB = biaya langsung (tanpa PPN)', (await hudTotal(page)).includes(rp(direct)), await hudTotal(page));

  await page.getByRole('button', { name: 'Komponen biaya' }).click();
  const dlg = page.getByRole('dialog', { name: 'Komponen biaya' });
  await dlg.getByLabel('Biaya umum dan keuntungan dalam persen').fill('10');
  await dlg.getByLabel('Kontingensi dalam persen').fill('5');
  await dlg.getByLabel('Diskon dalam persen').fill('2');
  await dlg.getByRole('checkbox', { name: 'Sertakan PPN' }).check();
  await dlg.getByRole('button', { name: '12%' }).click();
  await dlg.getByLabel('Pembulatan total').selectOption('1000');
  // 435.000 → +43.500 → +23.925 (5% × 478.500) → −10.048,5 (2% × 502.425) → DPP 492.376,5 → PPN 12% 59.085,18 → 551.461,68 → 551.000
  const expected = 551000;
  const preview = (await dlg.innerText()).replace(/\s+/g, ' ');
  check('Pratinjau rincian berurutan & total dibulatkan', /Biaya umum & keuntungan 10%/.test(preview) && /Kontingensi 5%/.test(preview) && /Diskon 2%/.test(preview) && /PPN 12%/.test(preview) && preview.includes(`Total RAB ${rp(expected)}`), preview.slice(-420));
  await page.screenshot({ path: path.join(TMP, 'costs-modal.png') });
  await dlg.getByRole('button', { name: 'Simpan' }).click();
  await dlg.waitFor({ state: 'detached', timeout: 5000 });
  check('Total RAB di bilah bawah memakai komponen biaya', (await hudTotal(page)).includes(rp(expected)), await hudTotal(page));
  check('Bilah bawah menampilkan Penyesuaian & PPN 12%', (await page.getByText('Penyesuaian').count()) > 0 && (await page.getByText('PPN 12%', { exact: true }).count()) > 0);
  await page.waitForTimeout(2200);
  const saved = await ws(page, 'return { costs: ws.docs.proj_e2e_a.boq.costs, ppn: ws.docs.proj_e2e_a.boq.ppn, total: ws.projects.proj_e2e_a.grandTotal };');
  check('Tersimpan di dokumen & ringkasan Library', JSON.stringify(saved.costs) === JSON.stringify({ overhead: 10, contingency: 5, discount: 2, ppnRate: 12, rounding: 1000 }) && saved.ppn === true && saved.total === expected, JSON.stringify(saved));

  // Excel: lembar Rekapitulasi memuat komponen dengan rumus.
  const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('button', { name: 'Unduh Excel' }).click();
  const file = path.join(TMP, 'costs-export.xlsx');
  await (await downloadPromise).saveAs(file);
  const rekap = XLSX.read(readFileSync(file)).Sheets.Rekapitulasi;
  const rows = XLSX.utils.sheet_to_json(rekap, { header: 1 });
  const labels = rows.map((row) => row[1]).filter(Boolean).join(' | ');
  const totalRowIndex = rows.findIndex((row) => row[1] === 'TOTAL BIAYA KONSTRUKSI');
  const totalCell = rekap[`D${totalRowIndex + 1}`];
  check('Excel Rekapitulasi: baris komponen + total dengan rumus', /BIAYA UMUM & KEUNTUNGAN \(10%\)/.test(labels) && /KONTINGENSI \(5%\)/.test(labels) && /DISKON \(2%\)/.test(labels) && /PPN 12%/.test(labels) && /PEMBULATAN/.test(labels) && Boolean(totalCell?.f) && totalCell.v === expected, `${labels.slice(0, 200)} | ${totalCell?.f}`);

  // Dokumen SPH memuat rincian yang sama.
  await page.getByRole('button', { name: /Cetak SPH/ }).first().click();
  await page.getByText('TOTAL NILAI PENAWARAN', { exact: false }).first().waitFor({ timeout: 10000 });
  const sph = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
  check('SPH: rincian komponen & PPN 12% & total', /Biaya umum & keuntungan 10%/i.test(sph) && /PPN 12%/.test(sph) && sph.includes(rp(expected)));
  await page.getByRole('button', { name: 'Tutup pratinjau' }).click();
  await page.waitForTimeout(400);

  // Undo membatalkan pengaturan; riwayat mencatatnya.
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('Undo mengembalikan total ke biaya langsung', (await hudTotal(page)).includes(rp(direct)), await hudTotal(page));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(2200);
  await page.getByRole('button', { name: 'Riwayat perubahan proyek' }).click();
  const history = page.getByRole('dialog', { name: /Riwayat perubahan/ });
  await history.getByText(/Biaya umum & keuntungan \(%\)/).first().waitFor({ timeout: 8000 });
  check('Riwayat mencatat perubahan komponen biaya', true);
  await history.getByRole('button', { name: 'Tutup' }).click();

  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  /* ------------------------------------------------------------ bilah bawah dengan total miliaran */
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 5000 });
  const volume = page.locator('tr', { hasText: 'L.01.01' }).locator('input[type=number]').last();
  if ((await volume.count()) === 0) await page.getByRole('button', { name: 'Buka Semua' }).click();
  await volume.fill('200000');
  await page.waitForTimeout(500);
  const bar = page.getByRole('region', { name: 'Ringkasan RAB' });
  const sizes = [];
  for (const width of [1366, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(250);
    sizes.push(await bar.evaluate((el, w) => {
      const items = [...el.querySelectorAll('button, span, div, svg')].filter((node) => node.getClientRects().length);
      const boxes = items.map((node) => node.getBoundingClientRect());
      const [left, right] = [...el.firstElementChild.children].map((node) => node.getBoundingClientRect());
      return { w, h: el.offsetHeight, in: boxes.every((box) => box.left >= 0 && box.right <= w + 0.5 && box.bottom <= window.innerHeight + 0.5), gap: Math.round(right.left - left.right) };
    }, width));
    await bar.screenshot({ path: path.join(TMP, `rab-bar-${width}.png`) });
  }
  check('Bilah RAB: total miliaran muat satu baris di 320–1366 px', /Rp \d+\.\d{3}\.\d{3}\.\d{3}/.test(await hudTotal(page)) && sizes.every((size) => size.in && size.h <= 66 && size.gap >= 0), JSON.stringify(sizes));
  await page.getByTitle('Rincian total').click();
  const detail = page.getByRole('group', { name: 'Rincian total RAB' });
  const detailText = (await detail.innerText()).replace(/\s+/g, ' ');
  check('Rincian total di HP: biaya langsung, penyesuaian, PPN, total', /Biaya langsung.*Penyesuaian.*PPN 12%.*Total Rp/.test(detailText), detailText);
  await page.keyboard.press('Escape');
  check('Esc menutup rincian', (await detail.count()) === 0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(300);
  const clear = await page.evaluate(() => document.querySelector('[data-rab-bar]').getBoundingClientRect().top - document.querySelector('body footer p').getBoundingClientRect().bottom);
  check('Footer halaman tidak tertutup bilah', clear >= 0, `${Math.round(clear)}px`);

  await context.close();

  /* ------------------------------------------------------------ Pemberitahuan rilis baru */
  {
    writeFileSync(versionFile, JSON.stringify({ version: '9.9.9' }));
    const fresh = await open('master');
    const banner = fresh.page.getByRole('status').filter({ hasText: 'Versi baru SR Studio tersedia' });
    await banner.waitFor({ timeout: 10000 });
    check('Banner rilis baru muncul bila version.json berbeda', (await banner.innerText()).includes(`${builtVersion} → 9.9.9`), await banner.innerText());
    await fresh.page.screenshot({ path: path.join(TMP, 'update-banner.png') });
    writeFileSync(versionFile, JSON.stringify({ version: builtVersion }));
    await banner.getByRole('button', { name: 'Muat ulang' }).click();
    await fresh.page.waitForLoadState('load');
    await fresh.page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
    await fresh.page.waitForTimeout(1500);
    check('Setelah muat ulang (versi sama) banner hilang', (await fresh.page.getByText('Versi baru SR Studio tersedia').count()) === 0);
    check('Tanpa galat halaman', fresh.problems.length === 0, fresh.problems.join(' | '));
    await fresh.context.close();
  }
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 500));
} finally {
  writeFileSync(versionFile, JSON.stringify({ version: builtVersion }));
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
