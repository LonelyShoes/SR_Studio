// Uji browser kalkulator yang logikanya sudah dipindah ke fungsi murni (utils/calc/*): hasil tampil & item antrean RAB.
// node e2e/calculators.mjs (setelah build harness) atau `npm run test:e2e -- calculators`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4200'], { stdio: 'ignore' });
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
const openTab = async (slug) => {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/proyek/proj_e2e_a/${slug}`);
  await page.waitForTimeout(800);
};

try {
  await page.goto('http://localhost:4200/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });

  /* ------------------------------------------------------------ Dinding */
  await openTab('dinding');
  await page.getByPlaceholder('mis. 45').fill('100');
  await page.waitForTimeout(300);
  const wallText = norm(await page.locator('main').innerText());
  check('Dinding: 100 m² bata merah → 7.000 buah', /7\.000 buah/.test(wallText), wallText.slice(0, 200));
  await page.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const wallQueue = (await queue()).filter((item) => /Dinding/.test(item.source || ''));
  const labels = wallQueue.map((item) => `${item.label}|${item.jumlah}`).sort();
  check(
    'Dinding: centangan bawaan masuk antrean RAB dengan jumlah benar',
    labels.length === 4 && labels.includes('Bata Merah Standar|7000') && labels.includes('Pasir Pasang (plester, 2 sisi)|9.7') && labels.some((l) => /^Cat Tembok Dinding 2 Sisi \(Pail @20kg\)\|3$/.test(l)),
    JSON.stringify(labels)
  );

  /* ------------------------------------------------------------ Lantai */
  await openTab('lantai');
  await page.getByPlaceholder('mis. 24').fill('50');
  await page.waitForTimeout(300);
  const floorText = norm(await page.locator('main').innerText());
  check('Lantai: 50 m² keramik 40×40 → 313 keping, 53 dus', /313/.test(floorText) && /53/.test(floorText), floorText.slice(0, 160));
  await page.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const floorQueue = (await queue()).filter((item) => /Lantai/.test(item.source || ''));
  check('Lantai: keramik 313 keping masuk antrean', floorQueue.some((item) => /Keramik Lantai Interior 40×40/.test(item.label) && item.jumlah === 313), JSON.stringify(floorQueue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ Plafond */
  await openTab('plafon');
  await page.getByPlaceholder('mis. 4').first().fill('5');
  await page.getByPlaceholder('mis. 3').first().fill('4');
  await page.getByRole('button', { name: '+ Tambah Segmen' }).click();
  await page.getByRole('button', { name: '+ Tambah Ruangan ke Daftar' }).click();
  await page.waitForTimeout(400);
  const ceilingText = norm(await page.locator('main').innerText());
  check('Plafond: ruangan 5×4 m tercatat (20 m², 8 lembar gypsum)', /20[,.]00 m²|20 m²/.test(ceilingText) && /\b8\b/.test(ceilingText), ceilingText.slice(0, 200));
  await page.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const ceilingQueue = (await queue()).filter((item) => /Plafond/.test(item.source || ''));
  check('Plafond: item terkirim ke antrean (lembar = 8)', ceilingQueue.some((item) => item.jumlah === 8), JSON.stringify(ceilingQueue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ Cor beton */
  await openTab('beton');
  await page.getByPlaceholder('mis. 24').first().fill('10');
  await page.getByPlaceholder('mis. 15').first().fill('15');
  await page.getByPlaceholder('mis. 20').first().fill('20');
  await page.locator('form button[type=submit]').first().click();
  await page.waitForTimeout(400);
  const concreteText = norm(await page.locator('main').innerText());
  check('Cor beton: sloof 10 m × 15/20 → 0,300 m³', /0[,.]300\s*m³/.test(concreteText), concreteText.slice(0, 160));
  await page.getByRole('button', { name: /Kirim.*BoQ/ }).last().click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const concreteQueue = (await queue()).filter((item) => /Beton/.test(item.source || ''));
  check('Cor beton: semen sak masuk antrean (⌈0,3 × 384 / 40⌉ = 3)', concreteQueue.some((item) => /Semen/i.test(item.label) && item.jumlah === 3), JSON.stringify(concreteQueue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ Kusen & bukaan (data awal) */
  await openTab('pintu-jendela');
  await page.getByRole('button', { name: /Kirim Material Terpilih ke BoQ/ }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const doorQueue = (await queue()).filter((item) => /Kusen/.test(item.source || ''));
  check('Kusen & bukaan: kusen dari data awal masuk antrean', doorQueue.some((item) => /Kusen/i.test(item.label) && item.jumlah > 0), JSON.stringify(doorQueue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ Infrastruktur (data awal 50 × 5 m) */
  await openTab('infrastruktur');
  await page.getByRole('button', { name: /Kirim Terpilih ke Antrian BoQ/ }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const infraQueue = (await queue()).filter((item) => /Infrastruktur/.test(item.source || ''));
  check('Infrastruktur: paving ≥ 250 m² (50 × 5 m) masuk antrean', infraQueue.some((item) => item.satuan === 'm²' && item.jumlah >= 250), JSON.stringify(infraQueue.map((i) => [i.label, i.jumlah])));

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
