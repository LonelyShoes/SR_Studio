// Uji browser denah ruang untuk lantai & plafon: ruang dari dinding, garis batas, nama dari DXF, pilihan per ruang, plint & lis,
// item masuk antrean, denah dipakai bersama Kalkulator Dinding, serta sentuhan di HP dan tablet.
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
const noCsp = path.join(TMP, 'vercel-nocsp-ruang.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4209'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));
const sample = path.join(TMP, 'contoh-ruang.dxf');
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
  await page.goto('http://localhost:4209/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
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
  const plan = page.locator('[data-room-plan]');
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
  const total = async () => (await page.locator('[data-room-total]').innerText()).trim();
  const edge = async () => (await page.locator('[data-room-edge]').innerText()).trim();
  const send = async () => {
    const traces = await page.evaluate(() => Object.keys(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a.boq.traces || {}).length);
    await page.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
    await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
    // Tunggu kiriman (item & jejaknya) sampai di server uji; lamanya bergantung pada beban komputer.
    await page.waitForFunction((n) => {
      const { boq } = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a;
      return Object.keys(boq.traces || {}).length > n && Object.keys(boq.queue || {}).length > 0;
    }, traces, { timeout: 15000 });
    const doc = await page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a);
    return { queue: Object.values(doc.boq.queue || {}), traces: JSON.stringify(doc.boq.traces || {}) };
  };

  /* ------------------------------------------------------------ lantai: gambar sendiri */
  await openTab(page, 'lantai');
  check('Proyek kosong tetap mulai dari ketik luas', (await plan.count()) === 0 && (await page.getByPlaceholder('mis. 24').isVisible()));
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await plan.getByRole('button', { name: 'Gambar ruang' }).click();
  await drag([1, 1], [5, 4]);
  check('Ruang 4 × 3 m (as) = 10,97 m² di muka dalam', (await total()) === '10,97 m²', await total());
  await tool('Garis batas');
  await tap(3, 1);
  await tap(3, 4);
  await plan.getByRole('button', { name: 'Selesai' }).click();
  check('Garis batas membagi ruang tanpa mengurangi luas atau menambah plint', (await page.locator('[data-room-list] li').count()) === 2 && (await total()) === '10,97 m²' && (await edge()) === '13,40 m', `${await total()} ${await edge()}`);
  await tool('Pilih');
  await tap(2, 1.7);
  const panel = page.locator('[data-room-selection]');
  await panel.getByLabel('Nama ruang').fill('Dapur');
  check('Nama ruang bisa diketik', (await panel.getByLabel('Nama ruang').inputValue()) === 'Dapur' && (await page.getByLabel('Hitung Dapur').count()) === 1);
  await panel.getByLabel('Area basah').check();
  check('Area basah tidak memakai plint', (await edge()) === '6,70 m', await edge());
  await page.getByLabel('Hitung Dapur').uncheck();
  check('Ruang bisa dikecualikan', /^5,4\d m²$/.test(await total()), await total());
  await shot(page, 'ruang-gambar');

  /* ------------------------------------------------------------ impor DXF */
  await plan.getByRole('button', { name: 'Impor DXF' }).click();
  const dialog = page.getByRole('dialog', { name: 'Impor gambar CAD' });
  await dialog.locator('input[type=file]').setInputFiles(sample);
  await dialog.locator('[data-plan]').first().waitFor();
  await dialog.getByRole('button', { name: 'Masukkan ke denah' }).click();
  await page.getByRole('button', { name: 'Ganti', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  const names = (await page.locator('[data-room-list] li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  // 3,35 × 3,85 dan 2,35 × 3,85
  check('Ruang & namanya dari gambar CAD', names.join('|') === 'R. Tamu 12,90 m²|KM/WC 9,05 m²', names.join('|'));
  check('Luas lantai 21,95 m²; plint 14,40 − pintu 1,70 m', (await total()) === '21,95 m²' && (await edge()) === '12,70 m', `${await total()} ${await edge()}`);
  await page.waitForTimeout(300);
  await svg.scrollIntoViewIfNeeded();
  await shot(page, 'ruang-lantai-2d');
  await page.getByRole('button', { name: /Pakai 9,05 m² area basah/ }).click();
  check('Waterproofing memakai luas area basah', (await page.getByPlaceholder('mis. 6', { exact: true }).inputValue()) === '9.05');
  const floor = await send();
  check('Lantai: item & plint di antrean dari denah', floor.queue.some((i) => /Pasangan Keramik Lantai/.test(i.label) && Math.abs(i.jumlah - 21.95) < 0.01) && floor.queue.some((i) => /Plint/.test(i.label) && Math.abs(i.jumlah - 12.7) < 0.01), JSON.stringify(floor.queue.map((i) => [i.label, i.jumlah])));
  check('Jejak lantai mencatat denah', floor.traces.includes('\\"wl\\"') && floor.traces.includes('sr_calc_fl_cara'));

  /* ------------------------------------------------------------ 3D */
  await plan.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-plan-3d]')?.dataset.frames || 0) > 0, null, { timeout: 30000 });
  await page.waitForTimeout(300);
  await plan.getByRole('button', { name: 'Atas' }).click();
  await page.waitForTimeout(600);
  await page.locator('[data-plan-3d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const box3d = await page.locator('[data-plan-3d]').boundingBox();
  await page.mouse.click(box3d.x + box3d.width * 0.42, box3d.y + box3d.height * 0.5);
  check('3D: ruang dipilih dengan klik di lantainya', (await panel.count()) === 1 && (await panel.getByLabel('Nama ruang').inputValue()) === 'R. Tamu');
  await plan.getByRole('button', { name: 'Isometri' }).click();
  await page.waitForTimeout(600);
  await shot(page, 'ruang-lantai-3d');

  /* ------------------------------------------------------------ plafon memakai denah yang sama */
  await openTab(page, 'plafon');
  await plan.waitFor();
  check('Plafon langsung memakai denah yang sama', (await total()) === '21,95 m²', await total());
  await page.waitForTimeout(500);
  await shot(page, 'ruang-plafon-3d');
  // Lis: 2 × (3,35 + 3,85) + 2 × (2,35 + 3,85), tanpa potongan pintu
  check('Lis = keliling penuh 26,80 m', (await edge()) === '26,80 m', await edge());
  await page.getByLabel('Hitung KM/WC').uncheck();
  check('Ruang yang dikecualikan dari plafon', (await total()) === '12,90 m²' && (await page.locator('main table').last().locator('tbody tr').count()) === 1, await total());
  const ceiling = await send();
  check('Plafon di antrean dari denah', ceiling.queue.some((i) => /Plafon Gypsum/.test(i.label) && Math.abs(i.jumlah - 12.9) < 0.01), JSON.stringify(ceiling.queue.map((i) => [i.label, i.jumlah])));
  await openTab(page, 'lantai');
  check('Pilihan plafon tidak mengubah lantai', (await total()) === '21,95 m²', await total());
  await openTab(page, 'dinding');
  check('Dinding memakai denah yang sama', (await page.locator('[data-wall-net]').innerText()).trim() === '66,54 m²');
  await openTab(page, 'plafon');
  await page.getByRole('button', { name: 'Ketik ukuran' }).click();
  check('Ketik ukuran tetap tersedia', await page.getByRole('button', { name: 'Tambah Segmen' }).isVisible() && (await plan.count()) === 0);
  await page.context().close();

  /* ------------------------------------------------------------ HP & tablet */
  for (const [name, viewport, slug] of [['hp', { width: 390, height: 844 }, 'lantai'], ['tablet', { width: 820, height: 1180 }, 'plafon']]) {
    const phone = await openPage({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await openTab(phone, slug);
    await phone.getByRole('button', { name: 'Denah atau CAD' }).tap();
    const editor = phone.locator('[data-room-plan]');
    await editor.getByRole('button', { name: 'Impor DXF' }).first().tap();
    const sheet = phone.getByRole('dialog', { name: 'Impor gambar CAD' });
    await sheet.locator('input[type=file]').setInputFiles(sample);
    await sheet.locator('[data-plan]').first().waitFor();
    await sheet.getByRole('button', { name: 'Masukkan ke denah' }).tap();
    await sheet.waitFor({ state: 'hidden' });
    await phone.waitForTimeout(400);
    await phone.locator('[data-face]').first().tap({ position: { x: 40, y: 40 } });
    check(`${name}: ruang dipilih dengan ketukan`, await phone.locator('[data-room-selection]').isVisible());
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${name}: tidak ada geseran ke samping`, wide <= 0, `${wide}px`);
    if (name === 'hp') {
      const small = await phone.locator('[data-room-plan] button, [data-room-plan] label:has(input[type=checkbox]), [data-room-plan] input:not([type=checkbox])').evaluateAll((nodes) => nodes.map((n) => [n.innerText || n.ariaLabel || n.tagName, n.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 43.5).map(([t, r]) => `${t} ${Math.round(r.height)}`));
      check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
    }
    await phone.locator('[data-plan-2d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await shot(phone, `ruang-${name}`);
    await phone.locator('[data-room-list]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await shot(phone, `ruang-${name}-panel`);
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
