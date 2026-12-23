// Uji browser denah bertingkat: tambah/hapus lantai, jumlah per lantai di tiap kalkulator, balok, pelat, instalasi antar lantai,
// jejak hitungan, tampilan 3D, serta sentuhan di HP dan tablet.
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
const noCsp = path.join(TMP, 'vercel-nocsp-lantai.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4212'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));
const sample = path.join(TMP, 'contoh-lantai.dxf');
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
  await page.goto('http://localhost:4212/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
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
  const floors = page.locator('[data-plan-floors]');
  let plan = page.locator('[data-wall-plan]');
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
  const text = async (selector) => (await page.locator(selector).first().innerText()).trim();
  const amounts = async () => (await floors.locator('[data-floor-amount]').allInnerTexts()).map((t) => t.trim()).join(' | ');
  const pick = (name) => floors.getByRole('button', { name, exact: true }).click();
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

  const num = (value) => Number(String(value).replace(/[^\d,]/g, '').replace(',', '.'));

  /* ------------------------------------------------------------ dinding: tambah lantai */
  await openTab(page, 'dinding');
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await importSample(page, page.locator('main'));
  check('Satu lantai: tanpa daftar per lantai', (await floors.locator('[data-floor-amount]').count()) === 0);
  await floors.getByRole('button', { name: 'Tambah lantai' }).click();
  check('Lantai 2 menyalin dinding Lantai 1', (await amounts()) === '66,54 m² | 66,54 m²', await amounts());
  check('Lantai baru langsung dibuka', (await floors.getByRole('button', { name: 'Lantai 2', exact: true }).getAttribute('aria-pressed')) === 'true');
  check('Dinding lantai bawah tampak samar', (await page.locator('[data-floor-below]').count()) === 1);
  check('Luas bersih menjumlah dua lantai', (await page.getByText('Luas bersih dari denah di bawah').innerText()).includes('133,08 m²'));
  await shot(page, 'lantai-dinding-2d');
  await tool('Geser');
  await tap(0, 1);
  await page.keyboard.press('Delete');
  const edited = await amounts();
  check('Hapus dinding hanya di Lantai 2', edited.startsWith('66,54 m² | ') && num(edited.split('|')[1]) < 66, edited);
  await page.getByRole('button', { name: 'Urungkan' }).click();
  await importSample(page, page.locator('main'));
  check('Impor ulang di Lantai 2 tetap bertumpuk', (await amounts()) === '66,54 m² | 66,54 m²', await amounts());
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await page.locator('[data-plan-3d][data-frames]').waitFor();
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(500);
  await shot(page, 'lantai-dinding-3d');
  const stacked = await page.evaluate(() => window.__planEngine.state.stack.map((f) => f.z));
  check('3D menampilkan Lantai 1 di bawahnya', stacked.length === 1 && stacked[0] === -3.12, JSON.stringify(stacked));
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await floors.getByLabel(/^Hitung Lantai 1/).uncheck();
  check('Lantai 1 bisa dikecualikan', (await page.getByText('Luas bersih dari denah di bawah').innerText()).includes('66,54 m²'));
  await floors.getByLabel(/^Hitung Lantai 1/).check();

  /* ------------------------------------------------------------ lantai, plafon, pondasi */
  await openTab(page, 'lantai');
  await floors.waitFor();
  const [f1, f2] = (await amounts()).split('|').map(num);
  check('Lantai: dua lantai sama luas', f1 > 0 && f1 === f2, await amounts());
  await openTab(page, 'plafon');
  await page.locator('main').getByText(/^Lt 2 /).first().waitFor();
  check('Plafon: nama ruang memuat lantainya', (await page.locator('main').getByText(/^Lt 1 /).count()) > 0);
  await openTab(page, 'pondasi');
  await page.locator('[data-line-plan]').waitFor();
  check('Pondasi hanya memakai Lantai 1', (await floors.count()) === 0 && (await page.getByText('Memakai denah Lantai 1.').isVisible()));

  /* ------------------------------------------------------------ cor beton: kolom, balok, pelat */
  await openTab(page, 'beton');
  await page.getByRole('button', { name: 'Kolom Struktur' }).click();
  await page.locator('[data-column-plan]').waitFor();
  check('Kolom per lantai', (await amounts()) === '6 titik | 6 titik', await amounts());
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  check('Kolom 12 unit masuk daftar', /12/.test(await rows().first().innerText()), (await rows().first().innerText()).replace(/\s+/g, ' '));

  await page.getByRole('button', { name: /^Balok/ }).first().click();
  if (!(await page.locator('[data-line-plan=balok]').count())) await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await page.locator('[data-line-plan=balok]').waitFor();
  await pick('Lantai 1');
  plan = page.locator('[data-line-plan=balok]');
  const beams = await amounts();
  await tool('Hitung / lewati');
  await tap(0, 1);
  const skipped = await amounts();
  check('Balok dilewati hanya di Lantai 1', num(skipped.split('|')[0]) < num(beams.split('|')[0]) && skipped.split('|')[1] === beams.split('|')[1], `${beams} → ${skipped}`);
  await tap(0, 1);
  await page.locator('main form input[type=number]').first().waitFor();
  await shot(page, 'lantai-balok-2d');

  await page.getByRole('button', { name: /Pelat/ }).first().click();
  plan = page.locator('[data-room-plan=slab]');
  await plan.waitFor();
  check('Pelat mulai dari Lantai 2', (await floors.getByRole('button', { name: 'Lantai 1', exact: true }).count()) === 0 && (await floors.getByRole('button', { name: 'Lantai 2', exact: true }).count()) === 1);
  const full = num(await text('[data-room-total]'));
  await plan.locator('[data-room-list] input[type=checkbox]').first().uncheck();
  const open = num(await text('[data-room-total]'));
  check('Ruang tanpa pelat dikurangkan', open > 0 && open < full, `${full} → ${open}`);
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'lantai-pelat-2d');
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  const slab = (await rows().nth(1).innerText()).replace(/\s+/g, ' ');
  check('Pelat masuk daftar dengan luas denah', slab.includes(String(open.toFixed(2)).replace('.', ',')), slab);
  await shot(page, 'lantai-cor-daftar');
  const cast = await send();
  check('Kolom dan pelat di antrean dengan jejak lantai atas', cast.queue.some((i) => /Kolom/.test(i.label)) && cast.queue.some((i) => /Pelat|Bondek/i.test(i.label)) && cast.traces.includes('sr_calc_mep_floors'), JSON.stringify(cast.queue.map((i) => [i.label, i.jumlah])));

  /* ------------------------------------------------------------ tulangan */
  await openTab(page, 'besi');
  await page.locator('form select').first().selectOption('balok');
  if (!(await page.locator('[data-line-plan=balok]').count())) await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await page.locator('[data-line-plan=balok]').waitFor();
  check('Tulangan balok memakai jalur dua lantai', (await amounts()) === '24,00 m | 24,00 m', await amounts());

  /* ------------------------------------------------------------ MEP antar lantai */
  await openTab(page, 'mep');
  plan = page.locator('[data-mep-plan=listrik]');
  await plan.waitFor();
  await pick('Lantai 1');
  check('Titik naik tidak ada di Lantai 1', (await plan.getByRole('toolbar').getByRole('button', { name: 'Naik dari lantai bawah' }).count()) === 0);
  await tool('Panel MCB');
  await tap(1, 0.5);
  await pick('Lantai 2');
  await tool('Lampu');
  await tap(2, 2);
  const lone = num((await amounts()).split('|')[1]);
  await tool('Naik dari lantai bawah');
  await tap(1, 1);
  await tool('Geser');
  await page.locator('[data-line-riser]').first().waitFor();
  check('Kabel antar lantai terhitung', num((await amounts()).split('|')[1]) > lone, `${lone} → ${await amounts()}; ${await text('[data-line-riser]')}`);
  check('Titik Lantai 2 masuk hitungan kirim', (await page.getByText('Instalasi Titik Lampu').first().isVisible()));
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'lantai-mep-2d');
  await plan.getByRole('button', { name: '3D', exact: true }).click();
  await page.locator('[data-plan-3d][data-frames]').waitFor();
  await plan.evaluate((node) => node.scrollIntoView({ block: 'end' }));
  await page.waitForTimeout(500);
  await shot(page, 'lantai-mep-3d');
  await plan.getByRole('button', { name: '2D', exact: true }).click();

  /* ------------------------------------------------------------ hapus lantai */
  await floors.getByRole('button', { name: 'Hapus Lantai 2' }).click();
  await page.getByRole('button', { name: 'Hapus lantai', exact: true }).click();
  await page.locator('[data-floor-amount]').first().waitFor({ state: 'detached' });
  check('Lantai 2 terhapus, Lantai 1 tetap', (await floors.getByRole('button', { name: 'Lantai 1', exact: true }).count()) === 1);
  await openTab(page, 'dinding');
  check('Luas dinding kembali ke satu lantai', (await text('[data-wall-net]')) === '66,54 m²');
  await page.context().close();

  /* ------------------------------------------------------------ HP & tablet */
  for (const [name, viewport] of [['hp', { width: 390, height: 844 }], ['tablet', { width: 820, height: 1180 }]]) {
    const phone = await openPage({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await openTab(phone, 'dinding');
    await phone.getByRole('button', { name: 'Denah atau CAD' }).tap();
    await importSample(phone, phone.locator('main'));
    const bar = phone.locator('[data-plan-floors]');
    await bar.getByRole('button', { name: 'Tambah lantai' }).tap();
    await bar.getByRole('button', { name: 'Lantai 1', exact: true }).tap();
    check(`${name}: berpindah lantai dengan ketukan`, (await bar.getByRole('button', { name: 'Lantai 1', exact: true }).getAttribute('aria-pressed')) === 'true');
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${name}: tidak ada geseran ke samping`, wide <= 0, `${wide}px`);
    if (name === 'hp') {
      const small = await bar.locator('button, label').evaluateAll((nodes) => nodes.map((n) => [n.innerText, n.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5).map(([t, r]) => `${t} ${Math.round(r.height)}`));
      check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
    }
    await bar.evaluate((node) => node.scrollIntoView({ block: 'start' }));
    await phone.waitForTimeout(400);
    await shot(phone, `lantai-${name}`);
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
