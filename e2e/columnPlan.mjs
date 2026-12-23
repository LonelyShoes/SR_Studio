// Uji browser kolom dari denah: impor DXF, kolom ditaruh/digeser/dilewati, jumlah footplat, cor kolom per ukuran, tulangan kolom
// dan sloof, jejak hitungan, tampilan 3D, serta sentuhan di HP dan tablet.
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
const noCsp = path.join(TMP, 'vercel-nocsp-kolom.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4211'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));
const sample = path.join(TMP, 'contoh-kolom.dxf');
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
  await page.goto('http://localhost:4211/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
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
  const plan = page.locator('[data-column-plan]');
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
  const total = async () => (await page.locator('[data-column-total]').innerText()).trim();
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

  const importSample = async (target, scope) => {
    await scope.getByRole('button', { name: 'Impor DXF' }).first().click();
    const dialog = target.getByRole('dialog', { name: 'Impor gambar CAD' });
    await dialog.locator('input[type=file]').setInputFiles(sample);
    await dialog.locator('[data-plan]').first().waitFor();
    await dialog.getByRole('button', { name: 'Masukkan ke denah' }).click();
    const replace = target.getByRole('button', { name: 'Ganti', exact: true });
    await Promise.race([replace.waitFor(), dialog.waitFor({ state: 'hidden' })]);
    if (await replace.isVisible()) await replace.click();
    await dialog.waitFor({ state: 'hidden' });
    await target.waitForTimeout(300);
  };

  const rows = () => page.locator('main table').first().locator('tbody tr');

  /* ------------------------------------------------------------ footplat: gambar sendiri */
  await openTab(page, 'pondasi');
  await page.getByRole('button', { name: /Footplat/ }).first().click();
  check('Proyek kosong tetap mulai dari ketik jumlah', (await plan.count()) === 0 && (await page.getByText('Jumlah Titik', { exact: true }).isVisible()));
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await plan.getByRole('button', { name: 'Gambar ruang' }).click();
  await drag([1, 1], [5, 4]);
  await plan.getByRole('button', { name: 'Kolom di sudut dan pertemuan' }).click();
  check('Empat sudut ruang berkolom', (await total()) === '4 titik', await total());
  await tool('Kolom');
  await tap(3, 1.05);
  check('Kolom ditaruh dan menempel ke garis dinding', (await total()) === '5 titik' && (await page.locator('[data-column-selection]').isVisible()), await total());
  await tool('Hitung / lewati');
  await tap(3, 1);
  check('Kolom praktis dilewati dengan satu ketukan', (await total()) === '4 titik', await total());
  await tool('Pilih');
  const spot = () => page.locator('[data-column][data-counted="0"]').getAttribute('transform');
  const start = await spot();
  await drag([3, 1], [3.5, 1]);
  const moved = (await spot()) !== start;
  check('Kolom bisa digeser tanpa mengubah jumlah', moved && (await total()) === '4 titik', await total());
  await page.keyboard.press('Delete');
  check('Hapus kolom, lalu urungkan', (await page.locator('[data-column]').count()) === 4);
  await page.keyboard.press('Control+z');
  check('Urungkan mengembalikan kolom', (await page.locator('[data-column]').count()) === 5);

  /* ------------------------------------------------------------ impor DXF & kirim */
  await importSample(page, plan);
  check('Enam kolom rumah contoh terbaca dari DXF', (await total()) === '6 titik' && (await page.locator('[data-column-groups]').innerText()).includes('15 × 15 cm'), await total());
  await page.getByPlaceholder('mis. 1.2').nth(0).fill('0.8');
  await page.getByPlaceholder('mis. 1.2').nth(1).fill('0.8');
  await page.getByPlaceholder('mis. 0.25').fill('0.2');
  await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'kolom-footplat-2d');
  await plan.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-column-plan] [data-plan-3d]')?.dataset.frames || 0) > 0, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  await page.locator('[data-column-plan] [data-plan-3d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'kolom-footplat-3d');
  await plan.getByRole('button', { name: '2D', exact: true }).click();
  await page.getByText('Ada Leher / Kolom Pedestal di Atas Pelat').click();
  await page.getByRole('button', { name: /Pakai ukuran kolom/ }).click();
  check('Ukuran leher diisi dari kolom di denah', (await page.getByPlaceholder('0.25', { exact: true }).nth(0).inputValue()) === '0.15');
  await page.getByText('Ada Leher / Kolom Pedestal di Atas Pelat').click();
  await page.locator('form').getByRole('button', { name: /^Tambah/ }).last().click();
  check('Footplat dari denah ditandai supaya tidak dobel', await page.locator('[data-plan-added]').isVisible());
  await shot(page, 'kolom-footplat-daftar');
  const footing = await send();
  // 0,8 × 0,8 × 0,2 × 6
  check('Cor footplat 0,768 m³ di antrean', footing.queue.some((i) => /Cor Beton Footplat/.test(i.label) && Math.abs(i.jumlah - 0.768) < 0.001), JSON.stringify(footing.queue.map((i) => [i.label, i.jumlah])));
  check('Jejak footplat menyertakan kolom denah', footing.traces.includes('\\"co\\"'));

  /* ------------------------------------------------------------ cor kolom */
  await openTab(page, 'beton');
  await page.getByRole('button', { name: 'Kolom Struktur' }).click();
  await plan.waitFor();
  check('Cor kolom langsung memakai denah yang sama', (await total()) === '6 titik', await total());
  await page.locator('[data-column]').first().click();
  await page.locator('[data-column-selection]').getByLabel('Lebar (cm)').fill('20');
  await page.keyboard.press('Tab');
  check('Ubah satu kolom memisahkan ukurannya', (await page.locator('[data-column-groups] li').count()) === 2);
  await page.getByPlaceholder('3 (tinggi dinding)').fill('3.5');
  await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'kolom-cor-2d');
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  check('Tiap ukuran menjadi satu baris elemen', (await rows().count()) === 2, String(await rows().count()));
  const cast = await send();
  // (0,15 × 0,15 × 5 + 0,15 × 0,2) × 3,5
  check('Cor kolom 0,499 m³ di antrean', cast.queue.some((i) => /Cor Beton Kolom/.test(i.label) && Math.abs(i.jumlah - 0.499) < 0.002), JSON.stringify(cast.queue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ tulangan */
  await openTab(page, 'besi');
  await plan.waitFor();
  check('Tulangan kolom memakai jumlah kolom denah', (await total()) === '6 titik', await total());
  const fill = async (placeholder, value, n = 0) => page.getByPlaceholder(placeholder, { exact: true }).nth(n).fill(value);
  await fill('mis. 4', '4');
  await fill('mis. 13', '10');
  await page.locator('form').getByRole('button', { name: /^Tambah/ }).last().click();
  check('Elemen kolom 3 m × 6 unit', (await rows().first().innerText()).includes('3 m × 6 unit'), await rows().first().innerText());
  await page.locator('form select').first().selectOption('sloof');
  await page.locator('[data-line-plan]').waitFor();
  await page.locator('[data-line-plan]').evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'kolom-tulangan-sloof');
  await fill('mis. 4', '4');
  await fill('mis. 13', '10');
  await page.locator('form').getByRole('button', { name: /^Tambah/ }).last().click();
  check('Elemen sloof 24 m dalam 5 jalur', (await rows().nth(1).innerText()).includes('24,00 m, 5 jalur'), await rows().nth(1).innerText());
  await shot(page, 'kolom-tulangan-daftar');
  // Kolom 24 × (3,4 + stek 0,8) m, sloof 4 × (24 + 5 × 0,4) m, D10 = 0,617 kg/m
  const steel = await send();
  check('Besi tulangan masuk antrean dengan jejak denah', steel.queue.some((i) => /Pembesian Ulir D10/.test(i.label) && Math.abs(i.jumlah - 126.27) < 0.05) && steel.traces.includes('sr_calc_rb_elements'), JSON.stringify(steel.queue.map((i) => [i.label, i.jumlah])));
  await page.locator('form select').first().selectOption('balok');
  check('Balok memakai jalur denah, bukan kolom', (await plan.count()) === 0 && (await page.locator('[data-line-plan=balok]').count()) === 1);
  await openTab(page, 'dinding');
  check('Luas dinding tidak berubah', (await page.locator('[data-wall-net]').innerText()).trim() === '66,54 m²');
  await page.context().close();

  /* ------------------------------------------------------------ HP & tablet */
  for (const [name, viewport, slug] of [['hp', { width: 390, height: 844 }, 'besi'], ['tablet', { width: 820, height: 1180 }, 'beton']]) {
    const phone = await openPage({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await openTab(phone, slug);
    if (slug === 'beton') await phone.getByRole('button', { name: 'Kolom Struktur' }).tap();
    await phone.getByRole('button', { name: 'Denah atau CAD' }).tap();
    const editor = phone.locator('[data-column-plan]');
    await importSample(phone, editor);
    const before = (await phone.locator('[data-column-total]').innerText()).trim();
    await editor.getByRole('button', { name: 'Hitung / lewati' }).tap();
    await phone.locator('[data-plan-2d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await phone.locator('[data-column]').first().tap({ force: true });
    const after = (await phone.locator('[data-column-total]').innerText()).trim();
    check(`${name}: kolom dilewati dengan ketukan`, before === '6 titik' && after === '5 titik', `${before} → ${after}`);
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${name}: tidak ada geseran ke samping`, wide <= 0, `${wide}px`);
    if (name === 'hp') {
      const small = await editor.locator('button, input:not([type=checkbox])').evaluateAll((nodes) => nodes.map((n) => [n.innerText || n.ariaLabel || n.tagName, n.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 43.5).map(([t, r]) => `${t} ${Math.round(r.height)}`));
      check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
    }
    await phone.waitForTimeout(400);
    await shot(phone, `kolom-${name}`);
    await phone.locator('[data-column-total]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await shot(phone, `kolom-${name}-panel`);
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
