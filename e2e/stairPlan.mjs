// Uji browser tangga dari denah: tinggi mengikuti lantai, lubang pelat, bentuk U, 3D, RAB yang mengikuti denah, dan HP.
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
const noCsp = path.join(TMP, 'vercel-nocsp-tangga.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4215'], { stdio: 'ignore' });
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
  await page.goto('http://localhost:4215/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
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
  const drag = async (x1, y1, x2, y2) => {
    await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const box = await svg.boundingBox();
    const v = JSON.parse(await svg.getAttribute('data-view'));
    const at = (x, y) => [box.x + v.w / 2 + (x - v.x) * v.s, box.y + v.h / 2 - (y - v.y) * v.s];
    await page.mouse.move(...at(x1, y1));
    await page.mouse.down();
    await page.mouse.move(...at((x1 + x2) / 2, (y1 + y2) / 2), { steps: 3 });
    await page.mouse.move(...at(x2, y2), { steps: 3 });
    await page.mouse.up();
  };
  const plan = page.locator('[data-stair-plan]');
  const floors = page.locator('[data-plan-floors]');
  const openStairs = async () => {
    await openTab('beton');
    await page.getByRole('button', { name: /Tangga Beton Bertingkat/ }).first().click();
    await usePlan('[data-stair-plan]');
  };

  /* ------------------------------------------------------------ tangga lurus */
  await openTab('beton');
  await page.getByRole('button', { name: /Tangga Beton Bertingkat/ }).first().click();
  check('Tanpa denah, ukuran tetap diketik', (await page.locator('main input[placeholder="mis. 3.6"]').count()) === 1);
  await openStairs();
  check('Dari denah, tinggi dan lebar tidak diketik lagi', (await page.locator('main input[placeholder="mis. 3.6"]').count()) === 0);
  await tool('[data-stair-plan]', 'Ruang');
  await drag(0, 0, 6, 4);
  await page.getByRole('button', { name: 'Tampilkan seluruh denah' }).click();
  await tool('[data-stair-plan]', 'Tangga');
  await drag(0.15, 0.2, 4.6, 1.1);
  await plan.locator('[data-stair-selection]').waitFor();
  check('Tangga tergambar dan terpilih', (await svg.locator('[data-stair]').count()) === 1);
  check('Tinggi naik = tinggi dinding + pelat', num(await text('[data-stair-height]')) === 3.12, await text('[data-stair-height]'));
  check('Jumlah tanjakan dari tinggi', /^17 ×/.test(await text('[data-stair-steps]')), await text('[data-stair-steps]'));
  check('Pijakan cukup tidak diberi peringatan', (await plan.locator('[data-stair-steep]').count()) === 0);
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'tangga-lurus');
  await plan.getByLabel('Ukuran tangga Mendatar (m)').fill('3');
  await plan.getByLabel('Ukuran tangga Mendatar (m)').press('Tab');
  await plan.locator('[data-stair-steep]').waitFor();
  check('Tangga terlalu pendek diberitahukan', /minimal 25 cm/.test(await text('[data-stair-steep]')), await text('[data-stair-steep]'));
  await plan.getByLabel('Ukuran tangga Mendatar (m)').fill('4.4');
  await plan.getByLabel('Ukuran tangga Mendatar (m)').press('Tab');
  await plan.locator('[data-stair-steep]').waitFor({ state: 'detached' });

  /* ------------------------------------------------------------ lubang pelat */
  await floors.getByRole('button', { name: 'Tambah lantai' }).click();
  await page.getByRole('button', { name: /Pelat Lantai \(Bondek/ }).click();
  await usePlan('[data-room-plan=slab]');
  await page.locator('[data-room-voids]').waitFor();
  const slab = num(await text('[data-room-total]'));
  check('Lubang tangga mengurangi pelat Lantai 2', slab > 17 && slab < 19.5, `${slab} m²`);
  check('Lubang digambar di pelat', (await svg.locator('[data-void]').count()) === 1);
  await page.locator('[data-room-plan=slab]').evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'tangga-lubang');
  await openTab('lantai');
  await usePlan('[data-room-plan=floor]');
  const amount = async (no) => num(await text(`[data-floor-amount="${no}"]`));
  const [f1, f2] = [await amount(1), await amount(2)];
  check('Keramik: hanya lantai atas yang berkurang', f1 > 22 && f1 < 23 && Math.abs(f2 - slab) < 0.011, `${f1} / ${f2}`);
  await openTab('plafon');
  await usePlan('[data-room-plan=ceiling]');
  check('Plafon: hanya lantai tempat tangga berdiri yang berkurang', Math.abs((await amount(1)) - slab) < 0.011 && Math.abs((await amount(2)) - f1) < 0.011, `${await amount(1)} / ${await amount(2)}`);

  /* ------------------------------------------------------------ kirim, bentuk U, RAB mengikuti */
  await openStairs();
  await floors.getByRole('button', { name: 'Lantai 1', exact: true }).click();
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  check('Tangga masuk daftar elemen', (await page.getByText(/17 Trap\)/).count()) > 0);
  const cast = await send();
  const beton = (list) => list.find((i) => i.calc === 'concrete' && /Tangga/.test(i.uraian) && /^m[³3]$/.test(i.satuan))?.volume;
  check('Beton tangga terkirim', beton(cast.now) > 0, cast.labels.join(' | '));
  await openStairs();
  await floors.getByRole('button', { name: 'Lantai 1', exact: true }).click();
  await tap(2, 0.5);
  await plan.getByRole('button', { name: 'U dengan bordes' }).click();
  await plan.getByLabel('Ukuran tangga Tegak (m)').fill('2.4');
  await plan.getByLabel('Ukuran tangga Tegak (m)').press('Tab');
  await page.waitForTimeout(400);
  check('Bentuk U punya dua lajur berbalik', (await svg.locator('[data-stair] polyline').getAttribute('points')).split(' ').length === 4 && (await plan.getByLabel('Ukuran tangga Tegak (m)').inputValue()) === '2,4');
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'tangga-u');
  const way = () => svg.locator('[data-stair] polyline').getAttribute('points');
  const before = await way();
  await plan.getByRole('button', { name: 'Putar arah naik' }).click();
  await page.waitForTimeout(300);
  check('Arah naik bisa diputar', (await way()) !== before);
  await plan.getByRole('button', { name: /Urungkan/ }).click();
  await page.waitForTimeout(300);
  check('Urungkan mengembalikan arahnya', (await way()) === before);
  await plan.getByRole('button', { name: '3D', exact: true }).click();
  await page.waitForFunction(() => window.__planEngine?.walls?.some((mesh) => mesh.userData.stair));
  const meshes = await page.evaluate(() => window.__planEngine.walls.filter((mesh) => mesh.userData.stair).length);
  check('3D menggambar tiap anak tangga', meshes === 16, String(meshes));
  await page.waitForTimeout(500);
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await shot(page, 'tangga-3d');
  await plan.getByRole('button', { name: '2D', exact: true }).click();
  /* ------------------------------------------------------------ cetak PDF */
  await floors.getByRole('button', { name: 'Cetak denah' }).click();
  const print = page.locator('[data-plan-print]');
  await print.waitFor();
  check('Hanya lembar yang ada isinya yang ditawarkan', (await print.getByRole('checkbox').count()) === 1 && /2 lantai/.test(await text('[data-plan-print]')));
  await floors.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'tangga-cetak');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), print.getByRole('button', { name: 'Unduh PDF 2 lembar' }).click()]);
  const pdf = readFileSync(await download.path()).toString('latin1');
  check('PDF denah per lantai berskala', pdf.startsWith('%PDF-') && ['Denah Lantai 1', 'Denah Lantai 2', '1 : 50', 'Lembar 2 dari 2'].every((t) => pdf.includes(t)), download.suggestedFilename());
  await openTab('rab');
  await page.locator('[data-plan-sync]').getByRole('button', { name: 'Bandingkan volume' }).click();
  const dialog = page.getByRole('dialog', { name: 'Perbarui volume dari denah' });
  await dialog.getByRole('button', { name: /^Perbarui \d+ item/ }).click({ timeout: 60000 });
  await dialog.waitFor({ state: 'detached' });
  const grown = await until((list) => beton(list) !== beton(cast.now));
  check('RAB mengikuti tangga yang berubah', beton(grown) > beton(cast.now), `${beton(cast.now)} → ${beton(grown)} m³`);

  /* ------------------------------------------------------------ HP */
  await page.setViewportSize({ width: 390, height: 844 });
  await openStairs();
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('hp: tidak ada geseran ke samping', wide <= 0, `${wide}px`);
  await floors.getByRole('button', { name: 'Lantai 1', exact: true }).click();
  await plan.locator('[data-stair-list] button').first().click();
  const small = await plan.locator('button').evaluateAll((nodes) => nodes.map((n) => [n.innerText || n.ariaLabel, n.getBoundingClientRect().height]).filter(([, h]) => h > 0 && h < 43.5).map(([t, h]) => `${t} ${Math.round(h)}`));
  check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
  await plan.evaluate((node) => node.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  await shot(page, 'tangga-hp');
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
