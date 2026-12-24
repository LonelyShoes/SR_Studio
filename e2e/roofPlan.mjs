// Uji browser atap dan dak dari denah: ukuran dari sisi luar dinding, arah nok, lantai yang diatapi, bangunan bentuk L, dak
// atap di Cor Beton, item RAB yang mengikuti denah, serta sentuhan di HP.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTION_TIMEOUT, HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp-atap.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4214'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch({ ...launchOptions(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT);
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  await page.goto('http://localhost:4214/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });

  const openTab = async (slug) => {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, `#/proyek/proj_e2e_a/${slug}`);
    await page.locator('main').first().waitFor();
    await page.waitForTimeout(400);
  };
  /** Item RAB berjejak di server uji. */
  const items = () => page.evaluate(() => {
    const { boq } = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a;
    return Object.values(boq.cats || {}).flatMap((cat) => Object.values(cat.items || {})).filter((item) => item.trace).map((item) => ({ uraian: item.uraian, satuan: item.satuan, volume: item.volume, trace: item.trace, calc: Object.keys(item.trace).map((id) => boq.traces?.[id]?.calc).join() }));
  });
  const until = async (test, ms = 15000) => {
    const end = Date.now() + ms;
    for (;;) {
      const now = await items();
      if (test(now) || Date.now() > end) return now;
      await page.waitForTimeout(200);
    }
  };
  /** Menekan tombol kirim lalu langsung menerapkannya ke RAB. */
  const send = async () => {
    const before = (await items()).length;
    await page.locator('main').getByRole('button', { name: /^Kirim.*BoQ/ }).last().click();
    const dialog = page.getByRole('dialog', { name: 'Kirim ke BoQ' });
    const labels = await dialog.locator('p.font-semibold').allInnerTexts();
    await dialog.getByRole('button', { name: 'Terapkan & Buka BoQ' }).click();
    const now = await until((list) => list.length > before);
    return { labels, now };
  };
  const usePlan = async (selector) => {
    if (!(await page.locator(selector).count())) await page.locator('main').getByRole('button', { name: 'Denah atau CAD' }).first().click();
    await page.locator(selector).first().waitFor();
  };
  const svg = page.locator('[data-plan-2d]');
  const tap = async (x, y) => {
    await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const box = await svg.boundingBox();
    const v = JSON.parse(await svg.getAttribute('data-view'));
    await page.mouse.click(box.x + v.w / 2 + (x - v.x) * v.s, box.y + v.h / 2 - (y - v.y) * v.s);
  };
  const tool = (selector, name) => page.locator(selector).getByRole('toolbar').getByRole('button', { name, exact: true }).click();

  const num = (value) => Number(String(value).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.'));
  const text = async (selector) => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim();
  const room = async (x1, y1, x2, y2) => {
    await tool('[data-roof-plan]', 'Ruang');
    await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const box = await svg.boundingBox();
    const v = JSON.parse(await svg.getAttribute('data-view'));
    const at = (x, y) => [box.x + v.w / 2 + (x - v.x) * v.s, box.y + v.h / 2 - (y - v.y) * v.s];
    await page.mouse.move(...at(x1, y1));
    await page.mouse.down();
    await page.mouse.move(...at((x1 + x2) / 2, (y1 + y2) / 2), { steps: 3 });
    await page.mouse.move(...at(x2, y2), { steps: 3 });
    await page.mouse.up();
    await tool('[data-roof-plan]', 'Pilih');
    await page.getByRole('button', { name: 'Tampilkan seluruh denah' }).click();
  };

  /* ------------------------------------------------------------ atap satu lantai */
  await openTab('atap');
  check('Tanpa denah, ukuran diketik seperti sebelumnya', (await page.locator('main input[placeholder="12.0"]').inputValue()) === '12');
  await page.locator('main input[placeholder="12.0"]').fill('');
  await page.waitForTimeout(300);
  check('Ukuran yang dikosongkan tidak membuat halaman macet', (await page.getByText('Terjadi Kendala Memuat Aplikasi').count()) === 0);
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  const plan = page.locator('[data-roof-plan]');
  await plan.waitFor();
  await room(0, 0, 6, 4);
  await plan.locator('[data-roof-area]').waitFor();
  const [length, width] = [num(await text('[data-roof-length]')), num(await text('[data-roof-width]'))];
  const outer = length - 6;
  check('Ukuran dari sisi luar dinding', outer > 0.05 && outer < 0.3 && Math.abs(width - 4 - outer) < 0.011, `${length} × ${width} m`);
  const flat = async () => num((await page.locator('main').getByText(/^Datar: /).first().innerText()).replace('.', ','));
  check('Luas datar termasuk tritisan 0,8 m', Math.abs((await flat()) - (length + 1.6) * (width + 1.6)) < 0.11, String(await flat()));
  check('Tritisan dan nok digambar', (await plan.locator('[data-roof-eaves]').count()) === 1 && (await plan.locator('[data-ridge]').count()) === 1);
  await page.getByRole('button', { name: 'Sejajar sisi pendek' }).click();
  check('Arah nok menukar ukurannya', num(await text('[data-roof-length]')) === width);
  await page.getByRole('button', { name: 'Nok sejajar sisi panjang' }).click();
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'atap-persegi');
  const first = await send();
  check('Bahan atap terkirim', first.now.some((i) => i.calc === 'roof'), first.labels.join(' | '));
  const truss = (list) => list.find((i) => /C75/.test(i.uraian)).volume;

  /* ------------------------------------------------------------ bentuk L */
  await openTab('atap');
  await room(6, 0, 9, 2);
  await page.locator('[data-roof-shape]').waitFor();
  const l = [num(await text('[data-roof-length]')), num(await text('[data-roof-width]')), num(await text('[data-roof-area]'))];
  check('Bentuk L: bagian kosong tidak diatapi', l[0] > 9 && l[2] < l[0] * l[1] - 5 && Math.abs((await flat()) - ((l[0] + 1.6) * (l[1] + 1.6) - (l[0] * l[1] - l[2]))) < 0.11, `${l.join(' ')} → ${await flat()}`);
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'atap-l');
  await openTab('rab');
  const banner = page.locator('[data-plan-sync]');
  await banner.getByRole('button', { name: 'Bandingkan volume' }).click();
  const dialog = page.getByRole('dialog', { name: 'Perbarui volume dari denah' });
  await dialog.getByRole('button', { name: /^Perbarui \d+ item/ }).click({ timeout: 60000 });
  await dialog.waitFor({ state: 'detached' });
  const grown = await until((list) => truss(list) > truss(first.now));
  check('Item atap di RAB mengikuti denah', truss(grown) > truss(first.now), `${truss(first.now)} → ${truss(grown)} batang`);

  /* ------------------------------------------------------------ dua lantai */
  await openTab('atap');
  const floors = page.locator('[data-plan-floors]');
  await floors.getByRole('button', { name: 'Tambah lantai' }).click();
  const top = floors.getByLabel(/Atap di atas Lantai 2/);
  check('Lantai teratas yang diatapi', await top.isChecked());
  await tap(9, 1);
  await page.keyboard.press('Delete');
  await page.locator('[data-roof-below]').waitFor();
  check('Lantai bawah yang lebih luas diberitahukan', /Lantai 1 lebih luas/.test(await text('[data-roof-below]')), await text('[data-roof-below]'));
  await floors.getByLabel(/Atap di atas Lantai 1/).check();
  check('Atap bisa dipindah ke lantai lain', num(await text('[data-roof-area]')) === l[2]);
  await top.check();
  await plan.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  await shot(page, 'atap-dua-lantai');

  /* ------------------------------------------------------------ dak atap */
  await openTab('beton');
  await page.getByRole('button', { name: /Pelat Lantai \(Bondek/ }).click();
  if (!(await page.locator('[data-room-plan]').count())) await page.getByRole('button', { name: 'Denah atau CAD' }).first().click();
  await page.getByRole('button', { name: 'Dak atap', exact: true }).click();
  await page.locator('[data-room-plan=dak]').waitFor();
  const dak = num(await text('[data-room-total]'));
  check('Dak memakai ruang lantai teratas', dak > 20 && dak < 24.1, `${dak} m²`);
  await page.locator('[data-room-plan=dak]').evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'atap-dak');
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  check('Dak masuk daftar elemen', (await page.getByText(/^Dak atap, /).count()) > 0);
  const cast = await send();
  check('Dak terkirim ke RAB', cast.now.some((i) => i.calc === 'concrete'), cast.labels.join(' | '));

  /* ------------------------------------------------------------ HP */
  await page.setViewportSize({ width: 390, height: 844 });
  await openTab('atap');
  await plan.waitFor();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('hp: tidak ada geseran ke samping', wide <= 0, `${wide}px`);
  const small = await page.locator('[data-roof-plan] button, [data-plan-floors] button, [data-plan-floors] label').evaluateAll((nodes) => nodes.map((n) => [n.innerText || n.ariaLabel, n.getBoundingClientRect().height]).filter(([, h]) => h > 0 && h < 43.5).map(([t, h]) => `${t} ${Math.round(h)}`));
  check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
  await floors.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  await shot(page, 'atap-hp');
  check('Tidak ada galat di konsol', problems.length === 0, problems.join(' ; '));
} catch (error) {
  const open = browser.contexts().at(-1)?.pages().at(-1);
  if (open) await shot(open, 'gagal').catch(() => {});
  check('Uji berjalan sampai selesai', false, String(error).slice(0, 500));
} finally {
  await browser.close().catch(() => {});
  server.kill();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} lulus`);
process.exit(results.every(Boolean) ? 0 : 1);
