// Uji browser pratinjau struktur 3D (three.js): WebGL, interaksi, lapisan, potongan, tab 2D, kesesuaian angka dengan
// kalkulator, sentuhan di HP, dan pustaka 3D yang baru dimuat saat dibutuhkan.
// node e2e/structure3d.mjs (setelah build harness) atau `npm run test:e2e -- structure3d`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4201'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
// Runner CI tanpa GPU: WebGL lewat SwiftShader (perender perangkat lunak).
const browser = await chromium.launch({ ...launchOptions(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

const openPage = async (contextOptions) => {
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  const requests = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('http://localhost:4201/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });
  return { context, page, problems, requests };
};
const openTab = async (page, slug) => {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/proyek/proj_e2e_a/${slug}`);
  await page.waitForTimeout(800);
};
const preview = (page) => page.locator('[data-sr3d-preview]').first();
const viewer = (page) => page.locator('[data-sr3d="viewer"]').first();
const stats = async (page) => JSON.parse((await preview(page).getAttribute('data-stats')) || '{}');
const frames = async (page) => Number((await viewer(page).getAttribute('data-frames')) || 0);
const waitRendered = (page) =>
  page.waitForFunction(() => Number(document.querySelector('[data-sr3d="viewer"]')?.dataset.frames || 0) > 0, null, { timeout: 30000 });
const settle = (page, ms = 600) => page.waitForTimeout(ms);

try {
  /* ============================================================ desktop */
  const { context, page, problems, requests } = await openPage({ viewport: { width: 1366, height: 900 } });
  check('Pustaka 3D belum dimuat sebelum pratinjau dibuka', !requests.some((url) => /Viewer3D/.test(url)));

  await openTab(page, 'beton');
  await page.getByPlaceholder('mis. 24').first().fill('4');
  await page.getByPlaceholder('mis. 15').first().fill('20');
  await page.getByPlaceholder('mis. 20').first().fill('30');
  await waitRendered(page);
  await settle(page);
  check('Pustaka 3D dimuat malas saat kalkulator struktur dibuka', requests.some((url) => /Viewer3D/.test(url)));
  check('WebGL aktif & kanvas merender', (await viewer(page).getAttribute('data-webgl')) === 'ok' && (await frames(page)) > 0);
  const sloof = await stats(page);
  check('Sloof 4 m 20/30: begel ⌊4 / 0,15⌋ + 1 = 27, volume 0,24 m³', sloof.stirrups === 27 && Math.abs(sloof.volume - 0.24) < 1e-9, JSON.stringify(sloof));
  check('Label dimensi tampil (4,00 m · 20 cm · 30 cm)', (await preview(page).locator('[data-label="dim"]').allInnerTexts()).join('|') === '4,00 m|20 cm|30 cm');

  const canvas = page.locator('[data-sr3d="viewer"] canvas');
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => document.querySelector('[data-sr3d="tooltip"]')?.style.display === 'block', null, { timeout: 5000 }).catch(() => {});
  const tipText = await page.locator('[data-sr3d="tooltip"]').innerText().catch(() => '');
  check('Sorot bagian → info (beton sloof & volumenya)', /Beton sloof/.test(tipText) && /0,240 m³/.test(tipText), tipText.replace(/\s+/g, ' '));
  check('Bagian yang disorot tercatat', (await viewer(page).getAttribute('data-hover')) === 'concrete');

  const before = await frames(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  check('Seret memutar model (render ulang)', (await frames(page)) > before);

  await preview(page).getByRole('button', { name: 'Tembus' }).click();
  await preview(page).getByRole('button', { name: 'Tulangan' }).click();
  await settle(page);
  check('Mode beton tembus pandang + lapisan tulangan', (await viewer(page).getAttribute('data-shell')) === 'transparent' && (await preview(page).getByRole('button', { name: 'Tulangan' }).getAttribute('aria-pressed')) === 'true');
  await preview(page).getByLabel('Potong penampang').fill('50');
  await settle(page);
  check('Potong penampang 50%', (await viewer(page).getAttribute('data-cut')) === '0.50');

  // Animasinya dibatasi waktu, jadi jumlah frame bergantung pada kecepatan komputer: yang diperiksa gambarnya berubah.
  const beforeView = await frames(page);
  const beforeImage = await canvas.screenshot();
  await preview(page).getByRole('button', { name: 'Samping' }).click();
  await settle(page, 900);
  check('Tombol sudut pandang memindahkan kamera', (await frames(page)) > beforeView && !(await canvas.screenshot()).equals(beforeImage));

  await preview(page).getByRole('button', { name: 'Gambar 2D' }).click();
  await settle(page);
  check(
    'Tab Gambar 2D: gambar kerja lama tanpa isometrik semu',
    (await preview(page).getAttribute('data-mode')) === '2d' && (await preview(page).getByText('Penampang 2D').count()) > 0 && (await preview(page).getByText('Isometrik 3D').count()) === 0,
  );
  await preview(page).getByRole('button', { name: /^3D$/ }).first().click();
  await waitRendered(page);
  check('Kembali ke 3D', (await preview(page).getAttribute('data-mode')) === '3d');

  await page.getByRole('button', { name: /Tangga Beton/ }).click();
  await settle(page, 1000);
  const stairs = await stats(page);
  check('Tangga 3,6 m: 20 anak tangga, tanpa tab 2D', (await preview(page).getAttribute('data-sr3d-preview')) === 'tangga' && stairs.steps === 20 && (await preview(page).getByRole('button', { name: 'Gambar 2D' }).count()) === 0, JSON.stringify(stairs));

  /* ------------------------------------------------------------ pondasi */
  await openTab(page, 'pondasi');
  await page.getByRole('button', { name: /Pondasi Footplat/ }).click();
  await settle(page, 1000);
  const fp = await stats(page);
  check('Footplat 1 × 1 m D12-150: 7 + 7 batang × 2 lapis', (await preview(page).getAttribute('data-sr3d-preview')) === 'footplat' && fp.nX === 7 && fp.nY === 7 && fp.meshLayers === 2, JSON.stringify(fp));
  await page.getByRole('button', { name: /Pondasi Borepile/ }).click();
  const bpForm = page.locator('form', { has: page.getByPlaceholder('mis. 40') });
  await bpForm.getByPlaceholder('mis. 40').fill('40');
  await bpForm.getByPlaceholder('mis. 8').fill('6');
  await settle(page, 1000);
  const bp = await stats(page);
  check('Bore pile Ø40 × 6 m spiral jarak 200: 30 lilitan', (await preview(page).getAttribute('data-sr3d-preview')) === 'borepile' && bp.turns === 30 && bp.mainBars === 6, JSON.stringify(bp));

  /* ------------------------------------------------------------ tulangan besi */
  await openTab(page, 'besi');
  await page.getByPlaceholder('mis. 4').first().fill('3.5');
  await settle(page, 1000);
  const cage = await stats(page);
  check('Rangka kolom 3,5 m: 24 sengkang, pokok 3,90 m, stek 4 × 1,04 m', cage.stirrups === 24 && Math.abs(cage.mainLength - 3.9) < 1e-9 && cage.anchors === 4 && Math.abs(cage.anchorLength - 1.04) < 1e-9, JSON.stringify(cage));

  /* ------------------------------------------------------------ atap */
  await openTab(page, 'atap');
  await settle(page, 800);
  check('Atap standar: model atap pelana', (await preview(page).getAttribute('data-sr3d-preview')) === 'roof' && /pelana/.test(await preview(page).locator('h3').innerText()));
  await page.getByRole('button', { name: /Studio Rangka Kuda-Kuda Kreatif/ }).click();
  await waitRendered(page);
  await settle(page, 1500);
  const truss = await stats(page);
  check('Studio kuda-kuda: pratinjau 3D langsung tampil (tanpa tab) — 11 kuda-kuda @1,2 m + 8 ikatan angin', (await preview(page).getAttribute('data-sr3d-preview')) === 'roofTruss' && truss.trusses === 11 && truss.bracing === 8, JSON.stringify(truss));
  check('Studio kuda-kuda: penutup tembus pandang agar rangka terlihat', (await viewer(page).getAttribute('data-shell')) === 'transparent' && (await preview(page).getByText('Penutup:').count()) === 1);
  check('Studio kuda-kuda: gambar tampak muka 2D tetap ada di bawahnya', (await page.getByRole('button', { name: /Tampak Muka 2D/ }).count()) === 1 && (await page.getByRole('button', { name: /3D Rangka Atap/ }).count()) === 0);

  check('Tanpa galat halaman (desktop)', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ============================================================ HP (sentuh) */
  const mobile = await openPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await openTab(mobile.page, 'beton');
  await mobile.page.getByRole('button', { name: /Sloof Dasar/ }).click();
  await waitRendered(mobile.page);
  await settle(mobile.page, 800);
  const mCanvas = mobile.page.locator('[data-sr3d="viewer"] canvas');
  await mCanvas.scrollIntoViewIfNeeded();
  const touchAction = await mCanvas.evaluate((el) => getComputedStyle(el).touchAction);
  check('HP: geser vertikal tetap menggulir halaman (touch-action pan-y)', touchAction === 'pan-y', touchAction);
  const mBox = await mCanvas.boundingBox();
  await mobile.page.touchscreen.tap(mBox.x + mBox.width / 2, mBox.y + mBox.height / 2);
  await mobile.page.waitForFunction(() => document.querySelector('[data-sr3d="tooltip"]')?.style.display === 'block', null, { timeout: 5000 }).catch(() => {});
  const mTip = await mobile.page.locator('[data-sr3d="tooltip"]').innerText().catch(() => '');
  check('HP: ketuk bagian → info', /Beton sloof/.test(mTip), mTip.replace(/\s+/g, ' '));
  const width = await mobile.page.evaluate(() => document.documentElement.scrollWidth);
  check('HP: pratinjau tidak melebarkan halaman', width <= 392, `scrollWidth ${width}`);
  check('Tanpa galat halaman (HP)', mobile.problems.length === 0, mobile.problems.join(' | '));
  await mobile.context.close();
} catch (error) {
  check('Skenario selesai tanpa pengecualian', false, String(error).slice(0, 300));
} finally {
  await browser.close();
  server.kill();
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `${failed} cek GAGAL dari ${results.length}` : `SEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
