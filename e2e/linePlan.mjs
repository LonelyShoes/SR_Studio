// Uji browser denah jalur pondasi batu kali & sloof: panjang dari dinding, jalur dilewati/dibalik, jalur tanpa dinding, impor DXF,
// volume di antrean, denah dipakai bersama Kalkulator Dinding, serta sentuhan di HP dan tablet.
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
const noCsp = path.join(TMP, 'vercel-nocsp-jalur.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4210'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));
const sample = path.join(TMP, 'contoh-jalur.dxf');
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
  await page.goto('http://localhost:4210/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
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
  const plan = page.locator('[data-line-plan]');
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
  const total = async () => (await page.locator('[data-line-total]').innerText()).trim();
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

  /* ------------------------------------------------------------ pondasi: gambar sendiri */
  await openTab(page, 'pondasi');
  check('Proyek kosong tetap mulai dari ketik panjang', (await plan.count()) === 0 && (await page.getByPlaceholder('mis. 40').isVisible()));
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await plan.getByRole('button', { name: 'Gambar ruang' }).click();
  await drag([1, 1], [5, 4]);
  check('Ruang 4 × 3 m = 14 m pondasi as ke as', (await total()) === '14,00 m', await total());
  await tool('Hitung / lewati');
  await tap(3, 4);
  check('Jalur dilewati dengan satu ketukan', (await total()) === '10,00 m', await total());
  await plan.getByRole('button', { name: 'Balik pilihan' }).click();
  check('Balik pilihan untuk profil kedua', (await total()) === '4,00 m', await total());
  await plan.getByRole('button', { name: 'Hitung semua dinding' }).click();
  await tool('Jalur tanpa dinding');
  await tap(1, 1);
  await tap(1, 0);
  await tap(5, 0);
  await tap(5, 1);
  await plan.getByRole('button', { name: 'Selesai' }).click();
  check('Tepi teras menambah 1 + 4 + 1 m tanpa dinding', (await total()) === '20,00 m', await total());
  await tool('Pilih');
  await tap(3, 0);
  await page.locator('[data-line-selection]').getByRole('checkbox').uncheck();
  check('Jalur teras bisa dilewati dari panel', (await total()) === '16,00 m', await total());
  await page.keyboard.press('Control+z');
  await shot(page, 'jalur-teras');

  /* ------------------------------------------------------------ impor DXF & kirim */
  await importSample(page, plan);
  await page.getByPlaceholder('mis. 0.3').fill('0.3');
  await page.getByPlaceholder('mis. 0.6').fill('0.6');
  await page.getByPlaceholder('mis. 0.8', { exact: true }).first().fill('0.8');
  // 2 × (6 + 4) + sekat 4 m − lebar rata-rata 0,45 m
  check('Pondasi rumah contoh 23,55 m; sekat dipotong selebar pondasi', (await total()) === '23,55 m', await total());
  await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'jalur-pondasi-2d');
  const stone = await send();
  // (0,3 + 0,6) / 2 × 0,8 × 23,55
  check('Pasangan batu kali 8,478 m³ di antrean', stone.queue.some((i) => /Pasangan Pondasi Batu Kali/.test(i.label) && Math.abs(i.jumlah - 8.478) < 0.002), JSON.stringify(stone.queue.map((i) => [i.label, i.jumlah])));
  check('Jejak pondasi mencatat denah', stone.traces.includes('\\"wl\\"') && stone.traces.includes('sr_calc_fd_bk_cara'));

  /* ------------------------------------------------------------ 3D */
  await page.getByPlaceholder('mis. 0.3').fill('0.3');
  await page.getByPlaceholder('mis. 0.6').fill('0.6');
  await page.getByPlaceholder('mis. 0.8', { exact: true }).first().fill('0.8');
  await plan.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForFunction(() => Number(document.querySelector('[data-line-plan] [data-plan-3d]')?.dataset.frames || 0) > 0, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  await page.locator('[data-line-plan] [data-plan-3d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'jalur-pondasi-3d');
  await plan.getByRole('button', { name: 'Depan' }).click();
  await page.waitForTimeout(700);
  await shot(page, 'jalur-pondasi-depan');
  await plan.getByRole('button', { name: '2D', exact: true }).click();

  /* ------------------------------------------------------------ sloof memakai denah yang sama */
  await openTab(page, 'beton');
  await plan.waitFor();
  await page.getByPlaceholder('mis. 15').fill('15');
  await page.getByPlaceholder('mis. 20').fill('20');
  check('Sloof 15/20: 24 m − 0,15 m di sekat', (await total()) === '23,85 m', await total());
  await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'jalur-sloof-2d');
  await tool('Hitung / lewati');
  const wallAt = JSON.parse(await svg.getAttribute('data-view'));
  await tap(wallAt.x, wallAt.y + 2);
  const partial = await total();
  await page.locator('main').first().getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  await plan.getByRole('button', { name: 'Hitung semua dinding' }).click();
  check('Sebagian jalur bisa ditambahkan sebagai ukuran sendiri', partial !== '23,85 m' && (await page.locator('main table').first().locator('tbody tr').count()) === 1, partial);
  await page.locator('main table').first().locator('tbody tr button').click();
  await page.getByPlaceholder('mis. 15').fill('15');
  await page.getByPlaceholder('mis. 20').fill('20');
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  const sloof = await send();
  check('Cor beton sloof 0,716 m³ dan bekisting 9,54 m² di antrean', sloof.queue.some((i) => /Cor Beton Sloof/.test(i.label) && Math.abs(i.jumlah - 0.7155) < 0.001) && sloof.queue.some((i) => /Bekisting Sloof/.test(i.label) && Math.abs(i.jumlah - 9.54) < 0.01), JSON.stringify(sloof.queue.map((i) => [i.label, i.jumlah])));
  await page.getByRole('button', { name: 'Kolom Struktur' }).click();
  check('Tipe lain tidak memakai denah', (await plan.count()) === 0);
  await openTab(page, 'pondasi');
  check('Pilihan sloof tidak mengubah pondasi', (await page.locator('[data-line-total]').innerText()).trim() !== '' && (await page.locator('[data-line-plan]').innerText()).includes('5 jalur'));
  await openTab(page, 'dinding');
  check('Luas dinding tidak berubah', (await page.locator('[data-wall-net]').innerText()).trim() === '66,54 m²');
  await openTab(page, 'pondasi');
  await page.getByRole('button', { name: 'Ketik panjang' }).click();
  check('Ketik panjang tetap tersedia', await page.getByPlaceholder('mis. 40').isVisible() && (await plan.count()) === 0);
  await page.context().close();

  /* ------------------------------------------------------------ HP & tablet */
  for (const [name, viewport, slug] of [['hp', { width: 390, height: 844 }, 'pondasi'], ['tablet', { width: 820, height: 1180 }, 'beton']]) {
    const phone = await openPage({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await openTab(phone, slug);
    await phone.getByRole('button', { name: 'Denah atau CAD' }).tap();
    const editor = phone.locator('[data-line-plan]');
    await importSample(phone, editor);
    const before = (await phone.locator('[data-line-total]').innerText()).trim();
    await editor.getByRole('button', { name: 'Hitung / lewati' }).tap();
    await phone.locator('[data-plan-2d]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await phone.locator('[data-wall] line').first().tap({ force: true });
    const after = (await phone.locator('[data-line-total]').innerText()).trim();
    check(`${name}: jalur dilewati dengan ketukan`, before === '24,00 m' && after !== before, `${before} → ${after}`);
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${name}: tidak ada geseran ke samping`, wide <= 0, `${wide}px`);
    if (name === 'hp') {
      const small = await editor.locator('button, input:not([type=checkbox])').evaluateAll((nodes) => nodes.map((n) => [n.innerText || n.ariaLabel || n.tagName, n.getBoundingClientRect()]).filter(([, r]) => r.width && r.height < 43.5).map(([t, r]) => `${t} ${Math.round(r.height)}`));
      check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
    }
    await phone.waitForTimeout(400);
    await shot(phone, `jalur-${name}`);
    await phone.locator('[data-line-total]').evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await shot(phone, `jalur-${name}-panel`);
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
