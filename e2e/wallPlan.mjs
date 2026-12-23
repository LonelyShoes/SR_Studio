// Uji browser denah dinding: gambar ruang, dinding, pintu & jendela di 2D, geser di 3D, impor DXF arsitektur, luas bersih masuk
// antrean RAB beserta jejaknya, denah dipakai bersama MEP, dan sentuhan di HP serta tablet.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleWallDxf } from '../src/utils/calc/dxfSample.js';
import { ACTION_TIMEOUT, HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp-dinding.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4208'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));
const sample = path.join(TMP, 'contoh-dinding.dxf');
writeFileSync(sample, sampleWallDxf());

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
  await page.goto('http://localhost:4208/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });
  return page;
};
const openTab = async (page, slug) => {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/proyek/proj_e2e_a/${slug}`);
  await page.locator('main').first().waitFor();
  await page.waitForTimeout(300);
};
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

try {
  const page = await openPage({ viewport: { width: 1366, height: 900 } });
  const plan = page.locator('[data-wall-plan]');
  const svg = page.locator('[data-plan-2d]');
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
  const net = async () => (await page.locator('[data-wall-net]').innerText()).trim();
  const undo = () => plan.getByRole('button', { name: 'Urungkan' }).click();
  const selected = (kind) => page.locator(`[data-wall-selection="${kind}"]`);

  /* ------------------------------------------------------------ gambar di 2D */
  await openTab(page, 'dinding');
  check('Proyek kosong tetap mulai dari ketik luas', (await plan.count()) === 0 && (await page.getByPlaceholder('mis. 45').isVisible()));
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await shot(page, 'dinding-kosong');
  await plan.getByRole('button', { name: 'Gambar ruang' }).click();
  await drag([1, 1], [5, 4]);
  check('Ruang 4 × 3 m setinggi 3 m = 42 m²', (await net()) === '42,00 m²', await net());
  await tool('Pintu');
  await tap(3, 1);
  check('Pintu 0,9 × 2,1 m memotong luas', (await net()) === '40,11 m²', await net());
  await tool('Jendela');
  await tap(3, 2.5);
  check('Jendela jauh dari dinding tidak ditaruh', (await net()) === '40,11 m²' && (await page.getByText('Ketuk tepat di dinding').first().isVisible()));
  await tap(3, 4);
  check('Jendela 1,2 × 1,2 m memotong luas', (await net()) === '38,67 m²', await net());
  await selected('opening').getByLabel('Tinggi (m)').fill('1,5');
  check('Tinggi jendela bisa diubah', (await net()) === '38,31 m²', await net());
  await undo();
  await undo();

  await tool('Geser');
  await drag([4, 1], [4, 0]);
  check('Menggeser dinding 1 m memanjangkan dua dinding di sampingnya', (await net()) === '46,11 m²', await net());
  check('Pintu ikut dindingnya', (await page.locator('[data-opening]').count()) === 1 && (await net()) === '46,11 m²', await net());
  await undo();
  await tool('Dinding');
  await tap(3.5, 1);
  await tap(3.5, 4);
  await plan.getByRole('button', { name: 'Selesai' }).click();
  // Sekat 3 m dikurangi setengah tebal dinding di kedua ujungnya: 2,85 × 3 = 8,55
  check('Sekat dihitung sampai muka dinding', (await net()) === '48,66 m²', await net());
  await tool('Geser');
  await tap(3.5, 2);
  check('Ketuk dinding membuka ukurannya', (await selected('wall').getByLabel('Panjang as (m)').inputValue()) === '3');
  await selected('wall').getByLabel('Hitung dinding ini').uncheck();
  check('Dinding bisa dikecualikan', (await net()) === '40,11 m²', await net());
  await shot(page, 'dinding-gambar');
  await page.keyboard.press('Escape');

  /* ------------------------------------------------------------ 3D */
  await plan.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-plan-3d]')?.dataset.frames || 0) > 0, null, { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.locator('[data-plan-3d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const badge = (vertical = false) =>
    page.evaluate((v) => {
      const e = window.__planEngine;
      const hit = e.badges.find((b) => Boolean(b.vertical) === v);
      const box = e.canvas.getBoundingClientRect();
      const [x, y] = e.screenOf(hit.object);
      return [box.x + x, box.y + y];
    }, vertical);
  const opening = () => page.evaluate(() => ({ ...window.__planEngine.state.layout.op[0] }));
  const from = await badge();
  const before = await opening();
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(from[0] - 25, from[1] - 5, { steps: 3 });
  await page.mouse.move(from[0] - 50, from[1] - 10, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = await opening();
  check('Pintu digeser di 3D tetap menempel di dinding', (after.x !== before.x || after.y !== before.y) && (await net()) === '40,11 m²', `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  await shot(page, 'dinding-3d');

  /* ------------------------------------------------------------ impor DXF */
  await plan.getByRole('button', { name: 'Impor DXF' }).click();
  const dialog = page.getByRole('dialog', { name: 'Impor gambar CAD' });
  await dialog.locator('input[type=file]').setInputFiles(sample);
  await dialog.locator('[data-plan]').first().waitFor();
  const card = (await dialog.locator('[data-plan]').first().innerText()).replace(/\s+/g, ' ').trim();
  check('Denah arsitektur dikenali: 2 pintu, 1 jendela', /m dinding/.test(card) && /2 pintu, 1 jendela/.test(card), card);
  await shot(page, 'dinding-impor');
  await dialog.getByRole('button', { name: 'Masukkan ke denah' }).click();
  await page.getByRole('button', { name: 'Ganti', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  // (20 + 4 − 0,15) × 3 − (0,9 + 0,8) × 2,1 − 1,2 × 1,2 = 71,55 − 5,01
  check('Luas dari gambar CAD 66,54 m²', (await net()) === '66,54 m²', await net());
  await page.waitForTimeout(300);
  await shot(page, 'dinding-hasil-3d');
  await plan.getByRole('button', { name: '2D', exact: true }).click();
  await page.waitForTimeout(300);
  await shot(page, 'dinding-hasil-2d');
  await page.locator('[data-wall-openings]').getByLabel('Tinggi Pintu 0,90 m').fill('2,4');
  check('Tinggi bukaan diisi sekali per tipe', (await net()) === '66,27 m²', await net());

  /* ------------------------------------------------------------ kirim & sinkron */
  await page.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await page.waitForTimeout(1500);
  const doc = await page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a);
  const queue = Object.values(doc.boq.queue || {});
  check('Pasangan dinding di antrean memakai luas dari denah', queue.some((item) => Math.abs(item.jumlah - 66.27) < 0.02), JSON.stringify(queue.map((i) => [i.label, i.jumlah])));
  check('Jejak kiriman mencatat dinding tanpa isian MEP', JSON.stringify(doc.boq.traces || {}).includes('\\"wl\\"') && !JSON.stringify(doc.boq.traces || {}).includes('\\"circuits\\"'));

  await openTab(page, 'mep');
  await page.locator('[data-mep-plan]').waitFor();
  check('Denah MEP memakai dinding yang sama', (await page.locator('[data-mep-plan]').getByText('Denah masih kosong').count()) === 0);
  await shot(page, 'dinding-di-mep');
  await openTab(page, 'dinding');
  check('Denah tetap ada setelah berpindah halaman', (await net()) === '66,27 m²', await net());
  await page.getByRole('button', { name: 'Ketik luas' }).click();
  check('Ketik luas tetap tersedia', await page.getByPlaceholder('mis. 45').isVisible() && (await plan.count()) === 0);
  await page.context().close();

  /* ------------------------------------------------------------ HP & tablet */
  for (const [name, viewport] of [['hp', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }]]) {
    const phone = await openPage({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await openTab(phone, 'dinding');
    await phone.getByRole('button', { name: 'Denah atau CAD' }).tap();
    await phone.locator('[data-wall-plan]').getByRole('button', { name: 'Impor DXF' }).first().tap();
    const sheet = phone.getByRole('dialog', { name: 'Impor gambar CAD' });
    await sheet.locator('input[type=file]').setInputFiles(sample);
    await sheet.locator('[data-plan]').first().waitFor();
    await shot(phone, `dinding-${name}-impor`);
    await sheet.getByRole('button', { name: 'Masukkan ke denah' }).tap();
    await sheet.waitFor({ state: 'hidden' });
    await phone.waitForTimeout(400);
    await phone.locator('[data-kind="jendela"]').first().tap();
    check(`${name}: bukaan dipilih dengan ketukan`, await phone.locator('[data-wall-selection="opening"]').isVisible());
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${name}: tidak ada geseran ke samping`, wide <= 0, `${wide}px`);
    if (name === 'hp') {
      const small = await phone.locator('[data-wall-plan] button, [data-wall-plan] input:not([type=checkbox]), [data-wall-plan] select, [aria-label="Cara mengisi luas dinding"] button').evaluateAll((nodes) => nodes.map((n) => [n.innerText || n.ariaLabel || n.tagName, n.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 43.5).map(([t, r]) => `${t} ${Math.round(r.height)}`));
      check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
    }
    await phone.locator('[aria-label="Cara mengisi luas dinding"]').scrollIntoViewIfNeeded();
    await shot(phone, `dinding-${name}`);
    await phone.locator('[data-wall-total]').scrollIntoViewIfNeeded();
    await shot(phone, `dinding-${name}-panel`);
    await phone.context().close();
  }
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
