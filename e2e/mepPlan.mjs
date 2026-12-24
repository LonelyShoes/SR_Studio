// Uji browser denah MEP: gambar ruang & titik di 2D, geser titik/jalur, atur di 3D, impor DXF (listrik + plumbing), hasil
// masuk ke rekap dan antrean RAB, tersimpan setelah muat ulang, dan sentuhan di HP.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleDxf } from '../src/utils/calc/dxfSample.js';
import { ACTION_TIMEOUT, HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4207'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));
const sample = path.join(TMP, 'contoh-denah.dxf');
writeFileSync(sample, sampleDxf());

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch({ ...launchOptions(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];
const openPage = async (options) => {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT);
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  await page.goto('http://localhost:4207/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });
  return page;
};
const openTab = async (page, slug) => {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/proyek/proj_e2e_a/${slug}`);
  await page.locator('[data-mep-plan]').waitFor();
  await page.waitForTimeout(300);
};
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

try {
  const page = await openPage({ viewport: { width: 1366, height: 900 } });
  const plan = page.locator('[data-mep-plan]');
  const svg = page.locator('[data-plan-2d]');
  /** Koordinat denah (m) → piksel layar. */
  const at = async (x, y) => {
    await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const box = await svg.boundingBox();
    const v = JSON.parse(await svg.getAttribute('data-view'));
    return [box.x + v.w / 2 + (x - v.x) * v.s, box.y + v.h / 2 - (y - v.y) * v.s];
  };
  const tap = async (x, y) => page.mouse.click(...(await at(x, y)));
  const drag = async (from, to) => {
    const [a, b] = [await at(...from), await at(...to)];
    await page.mouse.move(...a);
    await page.mouse.down();
    await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    await page.mouse.move(...b);
    await page.mouse.up();
  };
  const tool = (name) => plan.getByRole('toolbar').getByRole('button', { name, exact: true }).click();
  const lengths = async (id = 'sirkuit') => (await page.locator(`[data-plan-line="${id}"] [data-line-length]`).allInnerTexts()).join('|');

  /* ------------------------------------------------------------ gambar di 2D */
  await openTab(page, 'mep');
  check('Proyek tanpa isian lama langsung memakai denah', (await plan.getAttribute('data-mep-plan')) === 'listrik');
  await shot(page, 'kosong');
  await plan.getByRole('button', { name: 'Gambar ruang' }).click();
  await drag([1, 1], [5, 4]);
  const room = page.locator('[data-plan-selection="room"]');
  check('Ruang 4 × 3 m digambar dengan menyeret', (await room.getByLabel('Lebar (m)').inputValue()) === '4' && (await room.getByLabel('Panjang (m)').inputValue()) === '3');

  await tool('Panel MCB');
  await tap(1, 1);
  await tool('Lampu');
  await tap(3, 1);
  await tool('Stop kontak');
  await tap(4.9, 2.5);
  const point = page.locator('[data-plan-selection="point"]');
  await page.waitForTimeout(300);
  check('Stop kontak menempel ke dinding (x = 5)', (await point.getByLabel('X (m)').inputValue()) === '5' && (await point.getByLabel('Y (m)').inputValue()) === '2,5', await point.getByLabel('X (m)').inputValue());
  // Penerangan: 2 m + naik panel 1,5 = 3,5. Stop kontak: 5,5 m + 1,5 + (3 − 0,3) = 9,7.
  check('Panjang dihitung dari posisi: lampu 3,5 m, stop kontak 9,7 m', (await lengths()) === '3,50 m|9,70 m', await lengths());

  await tool('Geser');
  await drag([3, 1], [3, 2]);
  check('Menggeser lampu 1 m mengubah panjang kabelnya', (await lengths()) === '4,50 m|9,70 m', await lengths());
  await page.getByRole('button', { name: 'Urungkan' }).click();
  check('Urungkan mengembalikan posisi', (await lengths()) === '3,50 m|9,70 m', await lengths());

  await drag([4.2, 1], [4.2, 0]);
  check('Menggeser jalur otomatis menjadikannya jalur sendiri', (await lengths()) === '3,50 m|11,70 m' && !(await page.locator('[data-plan-line]').nth(1).getByLabel('Rute otomatis').isChecked()), await lengths());
  await page.locator('[data-plan-line]').nth(1).getByLabel('Rute otomatis').check();
  check('Rute otomatis mengembalikan jalur terpendek', (await lengths()) === '3,50 m|9,70 m', await lengths());
  await shot(page, 'gambar-2d');

  /* ------------------------------------------------------------ pemeriksaan teknis */
  const checks = () => page.locator('[data-line-check]').allInnerTexts();
  const socket = page.locator('[data-plan-line]').nth(1);
  const warned = page.locator('[data-plan-warnings]');
  check('Jarak terjauh dan susut tegangan tampil per sirkuit', (await checks()).length === 2 && /9,70 m dari panel, susut tegangan 0,4%/.test((await checks())[1]), (await checks()).join(' | '));
  check('Denah wajar tidak diberi peringatan', !(await warned.isVisible()));
  await socket.getByLabel('Kabel').selectOption('nym_3x1.5');
  await socket.getByLabel('MCB').selectOption('16');
  await warned.waitFor();
  check('MCB terlalu besar untuk kabelnya diperingatkan, panjang tetap', /MCB 16 A terlalu besar untuk kabel NYM 3×1,5, paling besar 10 A/.test(await warned.innerText()) && (await lengths()) === '3,50 m|9,70 m', await warned.innerText());
  await shot(page, 'periksa');
  await socket.getByLabel('Kabel').selectOption('nym_3x2.5');
  await socket.getByLabel('MCB').selectOption('10');
  check('Peringatan hilang setelah diperbaiki', !(await warned.isVisible()));

  /* ------------------------------------------------------------ atur di 3D */
  await plan.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-plan-3d]')?.dataset.frames || 0) > 0, null, { timeout: 30000 });
  await page.waitForTimeout(300);
  const badge = (type, vertical = false) =>
    page.evaluate(([t, v]) => {
      const e = window.__planEngine;
      const id = e.state.layout.pts.find((p) => p.t === t).i;
      const hit = e.badges.find((b) => b.id === id && Boolean(b.vertical) === v);
      if (!hit) return null;
      const box = e.canvas.getBoundingClientRect();
      const [x, y] = e.screenOf(hit.object);
      return [box.x + x, box.y + y];
    }, [type, vertical]);
  const center3d = () => page.locator('[data-plan-3d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const drag3d = async (from, dx, dy) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0] + dx / 2, from[1] + dy / 2, { steps: 3 });
    await page.mouse.move(from[0] + dx, from[1] + dy, { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(200);
  };
  await center3d();
  const before = await lengths();
  await drag3d(await badge('lampu'), 40, 30);
  const moved = await lengths();
  check('Menyeret titik di 3D mengubah panjang kabel', moved !== before && moved.endsWith('|9,70 m'), `${before} → ${moved}`);
  const sk = await badge('sk');
  await page.mouse.click(...sk);
  await page.waitForTimeout(200);
  const z0 = await point.getByLabel('Tinggi (m)').inputValue();
  await drag3d(await badge('sk', true), 0, -60);
  const z1 = await point.getByLabel('Tinggi (m)').inputValue();
  check('Pegangan ↕ menaikkan titik, jatuhan memendek', z0 === '0,3' && parseFloat(z1.replace(',', '.')) > 0.5 && (await lengths()).split('|')[1] !== '9,70 m', `${z0} → ${z1}, ${await lengths()}`);
  await shot(page, 'atur-3d');
  await plan.getByRole('toolbar').getByRole('button', { name: 'Lampu' }).click();
  const count = () => page.evaluate(() => window.__planEngine.state.layout.pts.length);
  const n = await count();
  await center3d();
  const view = await page.locator('[data-plan-3d]').boundingBox();
  await page.mouse.click(view.x + view.width / 2, view.y + view.height / 2);
  await page.waitForTimeout(200);
  check('Titik bisa ditaruh langsung di 3D', (await count()) === n + 1);

  /* ------------------------------------------------------------ impor DXF */
  await plan.getByRole('button', { name: 'Impor DXF' }).click();
  const dialog = page.getByRole('dialog', { name: 'Impor gambar CAD' });
  await dialog.locator('input[type=file]').setInputFiles({ name: 'gambar.dwg', mimeType: 'application/octet-stream', buffer: Buffer.from('AC1032\0\0\0\0') });
  check('DWG ditolak dengan petunjuk menyimpan sebagai DXF', /Save As/.test(await dialog.getByRole('alert').innerText()));
  await dialog.locator('input[type=file]').setInputFiles(sample);
  await dialog.locator('[data-plan]').nth(1).waitFor();
  const cards = (await dialog.locator('[data-plan]').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim());
  check('Dua denah dikenali terpisah', cards.length === 2 && /^Listrik, 5 titik/.test(cards[0]) && /^Plumbing, 3 titik/.test(cards[1]), cards.join(' | '));
  await dialog.locator('[data-plan]').nth(1).click();
  await shot(page, 'impor');
  await dialog.getByRole('button', { name: 'Masukkan ke denah' }).click();
  await dialog.waitFor({ state: 'hidden' });
  // G1: 3 m + 1,5 + 1,6; G2: 5,5 m + 1,5 + 2,7 + 1,9 (tinggi 30 & 110 cm dari teks gambar)
  check('Sirkuit terukur dari gambar: G1 6,1 m, G2 11,6 m', (await lengths()) === '6,10 m|11,60 m', await lengths());
  const names = await page.getByLabel('Nama sirkuit').evaluateAll((nodes) => nodes.map((node) => node.value));
  check('Nama sirkuit dari kode di gambar', names.join('|') === 'G1: Penerangan|G2: Stop kontak', names.join('|'));
  await shot(page, 'hasil-impor-3d');

  /* ------------------------------------------------------------ rekap & antrean */
  const main = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
  // (6,1 + 11,6) × 1,1 = 19,5 m
  check('Rekap memakai panjang dari denah (19,5 m)', /Total Panjang Kabel 19,5 m/i.test(await main()));
  await page.getByRole('button', { name: /Kirim .* ke BoQ/ }).last().click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(1500);
  const queue = await page.evaluate(() => Object.values(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a.boq.queue || {}));
  const lamp = queue.find((item) => /Titik Lampu/.test(item.label));
  const analysis = lamp && JSON.parse(typeof lamp.ahsp === 'string' ? lamp.ahsp : JSON.stringify(lamp.ahsp));
  // 6,1 m × 1,1 / 1 titik = 6,71 m (tabel 8,8)
  check('Analisa titik lampu memakai kabel terukur 6,71 m', lamp?.jumlah === 1 && analysis?.comps.find((c) => c.code === 'M.788')?.koef === 6.71, JSON.stringify(queue.map((i) => [i.label, i.jumlah])));

  await openTab(page, 'sanitasi');
  check('Plumbing dari gambar: air bersih 4,2 m, air kotor 2,3 m', (await lengths('ab')) === '4,20 m' && (await lengths('ak')) === '2,30 m', `${await lengths('ab')} / ${await lengths('ak')}`);
  check('Rekap pipa: 2 batang ½", 1 batang 4"', /2 btg \(1\/2"\)/.test(await main()), (await main()).match(/\d+ btg \(1\/2"\)[^)]*\)/)?.[0]);
  const synced = await page.evaluate(() => JSON.stringify(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a));
  check('Denah ikut tersinkron bersama isian kalkulator', synced.includes('sr_calc_mep_layout') && synced.includes('G1: Penerangan'));
  await page.evaluate(() => {
    window.location.hash = '#/proyek/proj_e2e_a/rab';
  });
  await page.waitForTimeout(500);
  await openTab(page, 'sanitasi');
  check('Denah tetap ada setelah berpindah halaman', (await lengths('ab')) === '4,20 m', await lengths('ab'));
  await plan.getByRole('button', { name: '2D', exact: true }).click();
  await page.waitForTimeout(300);
  await shot(page, 'plumbing-2d');
  await page.getByRole('button', { name: 'Isian jarak' }).click();
  check('Isian jarak tetap tersedia', await page.getByPlaceholder('mis. 15').isVisible() && (await plan.count()) === 0);
  await page.context().close();

  /* ------------------------------------------------------------ HP */
  const phone = await openPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await openTab(phone, 'mep');
  await phone.getByRole('button', { name: 'Impor DXF' }).first().click();
  const sheet = phone.getByRole('dialog', { name: 'Impor gambar CAD' });
  await sheet.locator('input[type=file]').setInputFiles(sample);
  await sheet.locator('[data-plan]').first().waitFor();
  await shot(phone, 'hp-impor');
  await sheet.getByRole('button', { name: 'Masukkan ke denah' }).click();
  await sheet.waitFor({ state: 'hidden' });
  await phone.waitForTimeout(300);
  await phone.locator('[data-type="lampu"]').tap();
  check('HP: titik dipilih dengan ketukan', await phone.locator('[data-plan-selection="point"]').isVisible());
  const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('HP: tidak ada geseran ke samping', wide <= 0, `${wide}px`);
  await phone.locator('[data-mep-plan]').scrollIntoViewIfNeeded();
  await shot(phone, 'hp-2d');
  await phone.locator('[data-mep-plan]').getByRole('button', { name: '3D', exact: true }).tap();
  await phone.waitForFunction(() => Number(document.querySelector('[data-plan-3d]')?.dataset.frames || 0) > 0, null, { timeout: 30000 });
  await phone.waitForTimeout(400);
  await shot(phone, 'hp-3d');
  check('Tidak ada galat di konsol', problems.length === 0, problems.join(' ; '));
} catch (error) {
  const open = browser.contexts().at(-1)?.pages().at(-1);
  if (open) await shot(open, 'gagal').catch(() => {});
  check('Uji berjalan sampai selesai', false, String(error).slice(0, 400));
} finally {
  await browser.close().catch(() => {});
  server.kill();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} lulus`);
process.exit(results.every(Boolean) ? 0 : 1);
