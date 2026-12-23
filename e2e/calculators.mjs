// Uji browser kalkulator yang logikanya sudah dipindah ke fungsi murni (utils/calc/*): hasil tampil & item antrean RAB.
// node e2e/calculators.mjs (setelah build harness) atau `npm run test:e2e -- calculators`
import { roofTrussGeometry, roofTrussTakeoff } from '../src/utils/calc/roofTruss.js';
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
  // Rangkaian ini menguji kiriman bahan; mode item pekerjaan diuji di calcWork.mjs.
  await page.getByRole('group', { name: 'Kirim ke RAB sebagai' }).getByRole('button', { name: 'Bahan' }).click();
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
  await page.getByRole('button', { name: 'Tambah Segmen' }).click();
  await page.getByRole('button', { name: 'Tambah Ruangan ke Daftar' }).click();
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

  /* ------------------------------------------------------------ Atap (data awal 12 × 8 m, tritisan 0,8 m, 30°) */
  await openTab('atap');
  await page.getByRole('button', { name: /Kirim Material Terpilih ke BoQ \(Divisi V/ }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const roofQueue = (await queue()).filter((item) => /Atap/.test(item.source || ''));
  // luas miring 13,6 × 9,6 / cos 30° = 150,76 m² → ⌈150,76 × 1,35 × 1,05⌉ = 214 lembar genteng metal
  check('Atap: genteng metal 214 lembar (kemiringan 30°) masuk antrean', roofQueue.some((item) => /Kemiringan 30°/.test(item.label) && item.jumlah === 214), JSON.stringify(roofQueue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ MEP: satu sirkuit (kabel bawaan NYM 3×2,5, roll 50 m) */
  await openTab('mep');
  await page.getByRole('button', { name: 'Isian jarak' }).click();
  await page.getByPlaceholder('mis. 8').fill('8');
  await page.getByPlaceholder('mis. 3.5').fill('3.5');
  await page.getByPlaceholder('mis. 6').fill('6');
  await page.getByPlaceholder('mis. 4').fill('4');
  await page.locator('form', { has: page.getByPlaceholder('mis. 8') }).locator('button[type=submit]').click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /Kirim Material MEP ke BoQ/ }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const mepQueue = (await queue()).filter((item) => /MEP/.test(item.source || ''));
  // 10 titik → feeder 8 + 9 bentang × 3,5 = 39,5 m; jatuhan 4 stop kontak × 2,5 = 10 m; (49,5) × 1,1 = 54,45 m → 2 roll
  check('MEP: kabel NYM 3×2,5 = 2 roll 50 m (54,45 m)', mepQueue.some((item) => /3x2\.5/.test(item.label) && item.satuan === 'Roll' && item.jumlah === 2), JSON.stringify(mepQueue.map((i) => [i.label, i.satuan, i.jumlah])));

  /* ------------------------------------------------------------ Sanitasi: pipa utama 10 m */
  await openTab('sanitasi');
  await page.getByRole('button', { name: 'Isian jarak' }).click();
  await page.getByPlaceholder('mis. 15').fill('10');
  await page.getByRole('button', { name: /Kirim Material Sanitasi ke BoQ/ }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const sanQueue = (await queue()).filter((item) => /Sanitasi/.test(item.source || ''));
  check('Sanitasi: pipa utama 3 batang (10 m × 1,1 / 4 m)', sanQueue.some((item) => /Batang 4m/.test(item.label) && item.jumlah === 3), JSON.stringify(sanQueue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ Studio kuda-kuda (data awal: Fink 8 m, 30°, 12 m @1,2 m) */
  await openTab('atap');
  await page.getByRole('button', { name: /Studio Rangka Kuda-Kuda Kreatif/ }).click();
  await page.getByRole('button', { name: /Kirim Rangka & Aksesoris ke BoQ/ }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(2000);
  const trussQueue = (await queue()).filter((item) => /Studio Rangka/.test(item.source || ''));
  const trussDims = { L: 8, alpha: 30, O: 0.8, P: 12, S: 1.2, trussType: 'fink' };
  const expectedC75 = roofTrussTakeoff({ ...trussDims, coveringType: 'metal_pasir', trussGeometry: roofTrussGeometry(trussDims) }).c75Batang;
  check(`Studio kuda-kuda: C75 sesuai fungsi murni (${expectedC75} batang)`, trussQueue.some((item) => /C-75/.test(item.label) && item.jumlah === expectedC75), JSON.stringify(trussQueue.map((i) => [i.label, i.jumlah])));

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
