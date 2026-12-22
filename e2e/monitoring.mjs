// Uji browser pemantauan error & kuota (4.17.0).
// node e2e/monitoring.mjs (setelah build harness) atau `npm run test:e2e -- monitoring`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4199'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const EXPECTED = /Uji pemantauan e2e|Uji janji e2e|Uji editor e2e/;

async function open(as) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => {
    if (!EXPECTED.test(String(error))) problems.push(String(error).slice(0, 200));
  });
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text()) && !EXPECTED.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  await page.goto(`http://localhost:4199/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  return { context, page, problems };
}
const errorsOf = (page) => page.evaluate(() => Object.values(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].errors || {}));
const serverWrite = (page, patch) =>
  page.evaluate((relative) => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    const absolute = {};
    for (const [key, value] of Object.entries(relative)) absolute[`sr_studio_v3/${ws}/${key}`] = value;
    srv.apply(absolute);
    srv.rules = rules;
  }, patch);

try {
  /* ------------------------------------------------------------ Master */
  const { context, page, problems } = await open('master');
  await page.evaluate(() => {
    window.location.hash = '#/proyek/proj_e2e_a/rab';
    setTimeout(() => {
      throw new Error('Uji pemantauan e2e');
    });
    setTimeout(() => {
      throw new Error('Uji pemantauan e2e');
    }, 20);
    Promise.reject(new Error('Uji janji e2e'));
  });
  await page.waitForFunction(() => Object.keys(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].errors || {}).length >= 2, null, { timeout: 8000 });
  await page.waitForTimeout(500);
  let errors = await errorsOf(page);
  const thrown = errors.filter((e) => e.message.includes('Uji pemantauan e2e'));
  check(
    'Error & promise ditolak tercatat (sekali per jenis), lengkap dengan versi/rute/pengguna',
    thrown.length === 1 && errors.some((e) => e.kind === 'promise' && e.message.includes('Uji janji e2e')) && thrown[0].kind === 'error' && thrown[0].uid === 'e2e-master' && /^\d+\.\d+\.\d+/.test(thrown[0].version || '') && thrown[0].route.startsWith('#/proyek/'),
    JSON.stringify(errors.map((e) => [e.kind, e.message, e.version, e.route]))
  );

  // Error dari anggota lain + data foto + 85 sesi (waspada kuota).
  const now = Date.now();
  const patch = {
    'errors/x1': { at: now - 5000, message: 'TypeError: gagal hitung volume', stack: 'TypeError: gagal\n at f (a.js:1:1)', kind: 'render', version: '4.16.1', uid: 'e2e-editor', name: 'Edi (Editor)' },
    'errors/x2': { at: now - 1000, message: 'TypeError: gagal hitung volume', stack: 'TypeError: gagal\n at f (a.js:1:1)', kind: 'render', version: '4.17.0', uid: 'e2e-viewer', name: 'Vina (Peninjau)' },
    'fieldReports/proj_e2e_a/lap_1': { date: '2026-12-20', type: 'harian', by: { uid: 'e2e-master', name: 'Rafi' }, photos: { f1: { size: 150000, order: 0 }, f2: { size: 250000, order: 1 } } },
  };
  for (let i = 0; i < 85; i++) patch[`presence/s-uji-${i}`] = { id: `dev-${i}`, uid: `u-${i}`, name: `Uji ${i}`, role: 'viewer', since: now, at: now };
  await serverWrite(page, patch);

  await page.getByRole('button', { name: /Sinkronisasi|Realtime/ }).first().click();
  const panel = page.getByRole('region', { name: 'Pemantauan' });
  await panel.waitFor({ timeout: 10000 });
  const connections = panel.getByLabel(/Koneksi serentak \d+ dari 100/);
  const label = await connections.getAttribute('aria-label');
  check('Koneksi serentak vs batas 100 (waspada ≥ 80)', /Koneksi serentak 86 dari 100/.test(label) && /text-amber-700/.test(await connections.getAttribute('class')), label);
  const list = panel.getByRole('list', { name: 'Daftar error' });
  await list.waitFor({ timeout: 8000 });
  const groupText = (await list.innerText()).replace(/\s+/g, ' ');
  check('Error dikelompokkan: jumlah, pengguna, versi', /gagal hitung volume/.test(groupText) && /2×/.test(groupText) && /Edi \(Editor\), Vina \(Peninjau\)|Vina \(Peninjau\), Edi \(Editor\)/.test(groupText) && /4\.16\.1, 4\.17\.0/.test(groupText), groupText.slice(0, 300));
  await panel.getByRole('button', { name: 'Hitung', exact: true }).click();
  await panel.getByText(/2 foto di 1 laporan/).waitFor({ timeout: 8000 });
  check('Perkiraan data berat dari metadata foto', /390,6 KB/.test(await panel.innerText()));
  await list.getByRole('button', { name: 'Tandai selesai: TypeError: gagal hitung volume' }).click();
  await page.waitForTimeout(500);
  errors = await errorsOf(page);
  check('Tandai selesai menghapus grup error', !errors.some((e) => e.message.includes('gagal hitung volume')) && errors.length >= 2);
  check('Tautan pemakaian Firebase', /console\.firebase\.google\.com\/project\/.+\/database\/.+\/usage/.test(await panel.getByRole('link', { name: /Pemakaian di Firebase/ }).getAttribute('href')));
  check('Master: tanpa galat halaman lain', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Editor */
  {
    const editor = await open('editor');
    await editor.page.evaluate(() =>
      setTimeout(() => {
        throw new Error('Uji editor e2e');
      })
    );
    await editor.page.waitForFunction(() => Object.values(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].errors || {}).some((e) => e.uid === 'e2e-editor'), null, { timeout: 8000 });
    check('Editor: error terkirim atas namanya', true);
    await editor.page.getByRole('button', { name: /Sinkronisasi|Realtime|Pusat/ }).first().click();
    await editor.page.waitForTimeout(800);
    check('Editor: panel Pemantauan khusus Master', (await editor.page.getByRole('region', { name: 'Pemantauan' }).count()) === 0);
    check('Editor: tanpa galat halaman lain', editor.problems.length === 0, editor.problems.join(' | '));
    await editor.context.close();
  }
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 600));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
