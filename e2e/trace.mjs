// Uji browser jejak kalkulator: kirim dari Cor Beton → penanda 🧮 & modal Asal angka → pulihkan isian →
// kirim ulang memperbarui item lama (tidak menggandakan), lewat dialog maupun panel antrean.
// node e2e/trace.mjs (setelah build harness) atau `npm run test:e2e -- trace`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';
import { acceptConfirm } from './lib/confirm.mjs';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4203'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('http://localhost:4203/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });

  const doc = () =>
    page.evaluate(() => {
      const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
      const boq = ws.docs.proj_e2e_a.boq;
      const items = Object.values(boq.cats || {}).flatMap((cat) => Object.entries(cat.items || {}).map(([key, item]) => ({ key, ...item })));
      return { traces: boq.traces || {}, items, queue: Object.values(boq.queue || {}) };
    });
  const openTab = async (slug) => {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, `#/proyek/proj_e2e_a/${slug}`);
    await page.waitForTimeout(800);
  };
  const addSloof = async (length) => {
    await page.getByPlaceholder('mis. 24').first().fill(String(length));
    await page.getByPlaceholder('mis. 15').first().fill('15');
    await page.getByPlaceholder('mis. 20').first().fill('20');
    await page.locator('form button[type=submit]').first().click();
    await page.waitForTimeout(300);
  };
  const semen = (items) => items.filter((item) => /Semen Portland/.test(item.uraian) && item.trace);

  /* ------------------------------------------------------------ kirim pertama */
  await openTab('beton');
  await page.getByRole('group', { name: 'Kirim ke RAB sebagai' }).getByRole('button', { name: 'Bahan' }).click();
  await page.getByRole('button', { name: /Sloof Dasar/ }).click();
  await addSloof(10);
  await page.getByRole('button', { name: /Kirim.*BoQ/ }).last().click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Terapkan & Buka BoQ' }).click();
  await page.waitForTimeout(2000);
  let now = await doc();
  const firstIds = Object.keys(now.traces);
  check('Kiriman dicatat sekali dengan isian kalkulator Cor Beton', firstIds.length === 1 && now.traces[firstIds[0]].calc === 'concrete' && 'sr_calc_cc_elements' in now.traces[firstIds[0]].inputs, JSON.stringify(Object.values(now.traces).map((t) => [t.calc, Object.keys(t.inputs).length])));
  check('Item semen dari kalkulator: 3 sak (⌈0,3 × 384 / 40⌉) dengan kontribusi jejak', semen(now.items).length === 1 && semen(now.items)[0].volume === 3 && Object.values(semen(now.items)[0].trace)[0] === 3, JSON.stringify(semen(now.items).map((i) => [i.uraian, i.volume, i.trace])));

  await page.getByRole('button', { name: 'Buka Semua' }).click();
  await page.waitForTimeout(500);
  const chip = page.locator(`[data-trace-chip="${semen(now.items)[0].key}"]`);
  check('Penanda 🧮 Cor Beton di baris RAB', /Cor Beton/.test(await chip.innerText()), await chip.innerText());
  await chip.click();
  const modal = page.getByRole('dialog', { name: 'Asal angka' });
  await modal.waitFor();
  check('Asal angka: kalkulator, kontribusi, status sesuai', /Kalkulator Cor Beton/.test(await modal.innerText()) && /\+3 Sak/.test(await modal.innerText()) && (await modal.locator('[data-trace-status]').getAttribute('data-trace-status')) === 'match', (await modal.innerText()).replace(/\s+/g, ' ').slice(0, 220));

  /* ------------------------------------------------------------ pulihkan isian → hitung ulang → kirim ulang */
  await modal.getByRole('button', { name: 'Pulihkan isian ini' }).click();
  await acceptConfirm(page);
  await page.waitForTimeout(1500);
  const main = await page.locator('main').innerText();
  check('Pulihkan isian: kembali ke Cor Beton dengan daftar elemen seperti saat dikirim (0,300 m³)', /0[,.]300\s*m³/.test(main.replace(/\s+/g, ' ')), main.replace(/\s+/g, ' ').slice(0, 160));
  await addSloof(10);
  await page.getByRole('button', { name: /Kirim.*BoQ/ }).last().click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Terapkan & Buka BoQ' }).click();
  await page.waitForTimeout(2000);
  now = await doc();
  check('Kirim ulang → item semen DIPERBARUI jadi 6 sak (0,6 m³), tidak digandakan', semen(now.items).length === 1 && semen(now.items)[0].volume === 6, JSON.stringify(semen(now.items).map((i) => [i.uraian, i.volume])));
  check('Kiriman lama dipangkas; tinggal kiriman terbaru', Object.keys(now.traces).length === 1 && !firstIds.some((id) => id in now.traces));
  await page.getByRole('button', { name: /Periksa RAB/ }).click();
  const auditDialog = page.getByRole('dialog', { name: 'Pemeriksa RAB' });
  await auditDialog.waitFor();
  const auditRules = await auditDialog.locator('li[data-rule]').evaluateAll((nodes) => nodes.map((node) => node.dataset.rule + ':' + node.innerText.split('\n')[1]));
  check('Pemeriksa RAB tidak menemukan item ganda', !auditRules.some((rule) => rule.startsWith('duplicate')), auditRules.join(' | '));
  await page.keyboard.press('Escape');

  /* ------------------------------------------------------------ lewat panel antrean */
  await openTab('beton');
  await addSloof(5);
  await page.getByRole('button', { name: /Kirim.*BoQ/ }).last().click();
  await page.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Atur di Antrian BoQ' }).click();
  await page.waitForTimeout(1200);
  const modes = await page.locator('[data-queue-mode]').evaluateAll((nodes) => nodes.map((node) => node.dataset.queueMode));
  check('Panel antrean menyarankan "perbarui" untuk item dari kiriman sebelumnya', modes.length > 0 && modes.every((mode) => mode === 'replace'), modes.join(','));
  await page.getByRole('button', { name: 'Terapkan Semua' }).click();
  await page.waitForTimeout(2000);
  now = await doc();
  check('Terapkan semua → semen 2 sak (0,15 m³), tetap satu item', semen(now.items).length === 1 && semen(now.items)[0].volume === 2, JSON.stringify(semen(now.items).map((i) => [i.uraian, i.volume])));

  check('Tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();
} catch (error) {
  check('Skenario selesai tanpa pengecualian', false, String(error).slice(0, 300));
} finally {
  await browser.close();
  server.kill();
}

const failed = results.filter((ok) => !ok).length;
console.log(failed ? `${failed} cek GAGAL dari ${results.length}` : `SEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
