// Uji browser: kalkulator mengirim item pekerjaan AHSP, harga mengikuti daftar harga proyek, luas dinding dari ukuran
// dikurangi bukaan, dan Keterangan Pos di BOM & HOK.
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4206'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const norm = (text) => text.replace(/\s+/g, ' ');

const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(8000);
const problems = [];
page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
page.on('console', (message) => {
  if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
});
page.on('dialog', (dialog) => dialog.accept());
const queue = () =>
  page.evaluate(() => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    return Object.values(ws.docs.proj_e2e_a.boq.queue || {});
  });
const items = () =>
  page.evaluate(() => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    return Object.values(ws.docs.proj_e2e_a.boq.cats || {}).flatMap((cat) => Object.values(cat.items || {}));
  });
const until = async (read, ok) => {
  let value = await read();
  for (let i = 0; i < 40 && !ok(value); i++) {
    await page.waitForTimeout(200);
    value = await read();
  }
  return value;
};
const openTab = async (slug) => {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/proyek/proj_e2e_a/${slug}`);
  await page.waitForTimeout(800);
};

try {
  await page.goto('http://localhost:4206/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });
  const panel = page.locator('[data-kirim-mode]');
  const dialog = page.getByRole('dialog', { name: 'Kirim ke BoQ' });
  const main = async () => norm(await page.locator('main').innerText());

  /* ------------------------------------------------------------ luas dari ukuran & bukaan */
  await openTab('dinding');
  await page.getByRole('button', { name: 'Panjang × tinggi' }).click();
  await page.getByLabel('Panjang (m)').fill('20');
  await page.getByLabel('Tinggi (m)').fill('3');
  await page.getByLabel('Jumlah').first().fill('2');
  const net = page.locator('[data-luas-bersih]');
  check('Ukuran 20 × 3 × 2 = 120 m²', /120,00 m²/.test(norm(await net.innerText())), norm(await net.innerText()));
  check('Contoh bukaan yang belum diisi pengguna tidak ikut dipotong', (await page.getByText('Kurangi bukaan dari kalkulator Kusen').count()) === 0);

  await openTab('pintu-jendela');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('main input[type=number]').first().waitFor();
  check('Kusen menyebut belum ada tabel AHSP', /Tabel AHSP untuk kusen/.test(await main()));
  await page.getByPlaceholder('Kode (misal: P4)').fill('P9');
  await page.getByPlaceholder('Nama Keterangan Bukaan').fill('Pintu samping');
  await page.getByRole('button', { name: 'Tambah Tipe' }).click();
  await page.waitForTimeout(400);
  await openTab('dinding');
  const cut = page.getByLabel(/Kurangi bukaan dari kalkulator Kusen/);
  await cut.check();
  await page.getByLabel('Bukaan lain (m²)').fill('1');
  const netText = norm(await net.innerText());
  const [gross, openingArea, result] = netText.match(/[\d.]+,\d+/g).map((n) => Number(n.replace(/\./g, '').replace(',', '.')));
  check('Bukaan kusen + bukaan lain dikurangkan', gross === 120 && openingArea > 1 && Math.abs(gross - openingArea - result) < 0.011, netText);

  await cut.uncheck();
  await page.getByLabel('Bukaan lain (m²)').fill('20');
  check('Luas bersih 100 m²', /100,00 m²/.test(norm(await net.innerText())));

  /* ------------------------------------------------------------ item pekerjaan */
  check('Bawaan: item pekerjaan', (await panel.getAttribute('data-kirim-mode')) === 'pekerjaan');
  const rows = panel.locator('li');
  check('4 pekerjaan dinding (pasangan, plester, aci, cat)', (await rows.count()) === 4 && /200 m²/.test(norm(await rows.nth(1).innerText())), norm(await panel.innerText()).slice(0, 300));
  await panel.getByRole('button', { name: '1 sisi' }).click();
  check('1 sisi: plester 100 m²', /100 m²/.test(norm(await rows.nth(1).innerText())));
  await panel.getByRole('button', { name: '2 sisi' }).click();
  await rows.nth(3).getByRole('checkbox').uncheck();
  await page.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
  await dialog.getByRole('button', { name: 'Terapkan & Buka BoQ' }).click();
  const sent = await until(async () => (await items()).filter((item) => item.trace), (list) => list.length === 3);
  check('3 item masuk RAB sebagai AHSP dengan harga satuan analisa', sent.length === 3 && sent.every((item) => String(item.source).startsWith('AHSP:') && item.harga > 0), JSON.stringify(sent.map((item) => [item.uraian, item.volume, item.harga])));

  /* ------------------------------------------------------------ Keterangan Pos */
  await page.getByRole('button', { name: /Rekap Bahan \(BOM\)/ }).first().click();
  const bom = page.locator('tr', { hasText: 'Semen Portland' }).first();
  await bom.waitFor({ timeout: 8000 });
  const semen = norm(await bom.innerText());
  check('BOM: semen menyebut semua pos', /Pasangan Dinding/.test(semen) && /Plesteran Dinding/.test(semen) && /Acian Dinding/.test(semen), semen);
  const hok = norm(await page.locator('tr', { hasText: 'Mandor' }).last().innerText());
  check('HOK: mandor menyebut semua pos', /Pasangan Dinding/.test(hok) && /Acian Dinding/.test(hok), hok);
  await page.screenshot({ path: path.join(TMP, 'calcwork-bom.png') });

  /* ------------------------------------------------------------ kirim ulang & peringatan ganda */
  await page.getByRole('button', { name: 'Tutup rekap bahan' }).click();
  await openTab('dinding');
  check('Setelah terkirim, ukuran dikosongkan', /0,00 m²/.test(norm(await net.innerText())));
  await page.getByRole('button', { name: 'Ketik luas' }).click();
  await page.getByPlaceholder('mis. 45').fill('50');
  await page.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
  await dialog.getByRole('button', { name: 'Terapkan & Buka BoQ' }).click();
  const again = await until(async () => (await items()).filter((item) => item.trace), (list) => list.some((item) => item.volume === 50));
  check('Kirim ulang memperbarui item yang sama', again.length === 3 && again.some((item) => item.volume === 50), JSON.stringify(again.map((item) => [item.uraian, item.volume])));
  await openTab('dinding');
  await page.getByPlaceholder('mis. 45').fill('50');
  await page.getByRole('group', { name: 'Kirim ke RAB sebagai' }).getByRole('button', { name: 'Bahan' }).click();
  check('Berganti ke bahan memperingatkan item pekerjaan yang sudah ada', /sudah berisi 3 item pekerjaan/.test(norm(await panel.innerText())), norm(await panel.innerText()).slice(0, 200));

  /* ------------------------------------------------------------ harga mengikuti daftar */
  const price = page.locator('main label', { hasText: 'Semen (Rp/sak 40kg)' }).locator('xpath=..').locator('input');
  const listed = await price.inputValue();
  check('Harga semen terisi dari daftar harga', Number(listed) > 0, listed);
  await price.fill('80000');
  const note = page.locator('[data-price-source]');
  check('Harga yang diketik disebut di kepala kalkulator', /1 harga yang diketik/.test(await note.innerText()), await note.innerText());
  await price.fill('');
  check('Dikosongkan: tetap kosong selama mengetik', (await price.inputValue()) === '');
  await price.blur();
  await page.waitForTimeout(200);
  check('Keluar dari kolom: kembali ke daftar harga', (await price.inputValue()) === listed, await price.inputValue());

  /* ------------------------------------------------------------ kalkulator lain */
  await page.getByRole('group', { name: 'Kirim ke RAB sebagai' }).getByRole('button', { name: 'Item pekerjaan' }).click();
  await openTab('lantai');
  await page.getByPlaceholder('mis. 24').fill('50');
  check('Lantai 40×40 → pasangan keramik 50 m²', /Pasangan Keramik Lantai 40 × 40 cm.* 50 m²/.test(norm(await panel.innerText())), norm(await panel.innerText()).slice(0, 400));
  await openTab('beton');
  await page.getByPlaceholder('mis. 24').first().fill('10');
  await page.getByPlaceholder('mis. 15').first().fill('15');
  await page.getByPlaceholder('mis. 20').first().fill('20');
  await page.locator('form button[type=submit]').first().click();
  await page.waitForTimeout(300);
  check('Cor beton: beton + bekisting sloof', /Cor Beton Sloof.*0,30 m³.*Bekisting Sloof/.test(norm(await panel.innerText())), norm(await panel.innerText()).slice(0, 400));
  await openTab('infrastruktur');
  check('Infrastruktur: paving pekerjaan, sisanya bahan', /Pasangan Paving Block Tebal 6 cm.*Tetap sebagai bahan/.test(norm(await panel.innerText())), norm(await panel.innerText()).slice(0, 400));
  await openTab('atap');
  check('Atap metal: dijelaskan belum ada tabel', (await panel.getAttribute('data-kirim-mode')) === 'bahan' && /belum ada di tabel AHSP/.test(await panel.innerText()));

  await openTab('plafond');
  await page.getByPlaceholder('mis. 4', { exact: true }).fill('4');
  await page.getByPlaceholder('mis. 3', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'Tambah Segmen' }).click();
  await page.locator('main form button[type=submit]').first().click();
  await page.waitForTimeout(300);
  check('Plafon gypsum 12 m² → pekerjaan, lis & compound tetap bahan', /Plafon.* 12 m².*Tetap sebagai bahan.*(Lis|List)/i.test(norm(await panel.innerText())), norm(await panel.innerText()).slice(0, 700));
  await openTab('pondasi');
  for (const [hint, value] of [['mis. 40', '10'], ['mis. 0.3', '0.3'], ['mis. 0.6', '0.6'], ['mis. 0.8', '0.8']]) await page.getByPlaceholder(hint, { exact: true }).fill(value);
  await page.waitForTimeout(300);
  check('Batu kali 10 × (0,3+0,6)/2 × 0,8 = 3,6 m³', /Batu.* 3,60? m³/.test(norm(await panel.innerText())), norm(await panel.innerText()).slice(0, 700));
  await page.locator('main').getByRole('button', { name: /Bore/i }).first().click();
  await page.getByPlaceholder('mis. 40', { exact: true }).fill('40');
  await page.getByPlaceholder('mis. 8', { exact: true }).fill('8');
  await page.locator('main form button[type=submit]').first().click();
  await page.waitForTimeout(300);
  check('Borepile Ø40 × 8 m ≈ 1,01 m³ beton + pembesian', /Borepile.* 1,01 m³.*Pembesian Borepile/.test(norm(await panel.innerText())), norm(await panel.innerText()).slice(0, 700));

  const phone = await context.newPage();
  await phone.setViewportSize({ width: 360, height: 780 });
  await phone.goto('http://localhost:4206/?as=master#/proyek/proj_e2e_a/dinding', { waitUntil: 'load' });
  await phone.getByRole('button', { name: 'Panjang × tinggi' }).click({ timeout: 20000 });
  await phone.getByLabel('Panjang (m)').fill('4');
  const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('HP 360 px: tanpa geser samping', overflow <= 0, String(overflow));
  await phone.locator('[data-wall-ruas]').screenshot({ path: path.join(TMP, 'calcwork-ruas.png') });

  check('Tanpa galat halaman', problems.length === 0, problems.join(' | '));
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 600));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
