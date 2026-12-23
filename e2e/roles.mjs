// Uji browser peran per proyek (Master / Editor / Peninjau) memakai harness e2e
// (server memori + simulator Security Rules; tidak menyentuh Firebase).
// node e2e/roles.mjs (setelah build harness) atau `npm run test:e2e -- roles`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';
import { acceptConfirm } from './lib/confirm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = ROOT;
// Simulator aturan memakai `new Function`, jadi build uji dilayani tanpa CSP (header lain tetap).
const config = JSON.parse((await import('node:fs')).readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4179'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch(launchOptions());

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4179/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  return { context, page, problems };
}

const goLibrary = async (page) => {
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
};
const card = (page, name) => page.locator('article').filter({ has: page.getByRole('heading', { name }) });
const toastText = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');
const serverValue = (page, docId, field) =>
  page.evaluate(
    ([id, key]) => {
      const tree = globalThis.__SR_E2E__.server.tree.sr_studio_v3;
      const ws = Object.values(tree)[0];
      return ws.docs[id]?.boq?.project?.[key] ?? null;
    },
    [docId, field]
  );
const accessValue = (page, docId, uid) =>
  page.evaluate(([id, user]) => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].projectAccess?.[id]?.[user] ?? null, [docId, uid]);

try {
  /* ---------------------------------------------------------- Peninjau */
  {
    const { context, page, problems } = await open('viewer');
    await goLibrary(page);
    check('Peninjau: lencana Editor di Proyek A', (await card(page, 'Proyek A').getByText('Editor', { exact: true }).count()) === 1);
    check('Peninjau: lencana Peninjau di Proyek B', (await card(page, 'Proyek B').getByText('Peninjau', { exact: true }).count()) === 1);
    check('Peninjau: tidak ada tombol Akses proyek', (await page.getByRole('button', { name: 'Akses proyek' }).count()) === 0);

    await card(page, 'Proyek B').getByRole('button', { name: /Buka untuk Ditinjau/ }).click();
    await page.getByText(/dibuka untuk ditinjau/).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /BoQ \/ RAB/ }).first().click();
    await page.getByText(/hanya untuk Editor/).first().waitFor({ timeout: 10000 });
    check('Peninjau: Proyek B → tab BoQ terkunci', (await page.getByText('Mode Editor').count()) === 0);

    await goLibrary(page);
    await card(page, 'Proyek A').getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
    await page.getByText('Mode Editor').waitFor({ timeout: 10000 });
    check('Peninjau: Proyek A (akses Editor) → BoQ terbuka', true);
    await page.locator('[data-panel="proyek"]').getByRole('button').first().click();
    const input = page.locator('input[type=text]').and(page.locator(':near(:text("Lokasi"))')).first();
    await input.fill('Semarang Uji');
    await page.waitForTimeout(2500);
    const body = await toastText(page);
    check('Peninjau: suntingan Proyek A tidak ditolak server', !/ditolak server/.test(body));
    const saved = await page.evaluate(() => JSON.stringify(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a.boq.project));
    check('Peninjau: suntingan tersimpan di server', saved.includes('Semarang Uji'), saved.slice(0, 160));
    check('Peninjau: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await page.screenshot({ path: path.join(TMP, 'roles-viewer.png') });
    await context.close();
  }

  /* ---------------------------------------------------------- Editor */
  {
    const { context, page, problems } = await open('editor');
    await goLibrary(page);
    check('Editor: Proyek B dibatasi (lencana Peninjau)', (await card(page, 'Proyek B').getByText('Peninjau', { exact: true }).count()) === 1);
    check('Editor: Proyek A lencana Editor', (await card(page, 'Proyek A').getByText('Editor', { exact: true }).count()) === 1);
    await card(page, 'Proyek B').getByRole('button', { name: /Buka untuk Ditinjau/ }).click();
    await page.getByText(/dibuka untuk ditinjau/).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: /BoQ \/ RAB/ }).first().click();
    await page.getByText(/hanya untuk Editor/).first().waitFor({ timeout: 10000 });
    check('Editor: BoQ Proyek B terkunci', true);
    check('Editor: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  /* ---------------------------------------------------------- Master */
  {
    const { context, page, problems } = await open('master');
    await goLibrary(page);
    check('Master: tombol Akses proyek di setiap kartu', (await page.getByRole('button', { name: 'Akses proyek' }).count()) === 2);
    await card(page, 'Proyek A').getByRole('button', { name: 'Akses proyek' }).click();
    const dialog = page.getByRole('dialog', { name: /Akses proyek/ });
    await dialog.waitFor();
    const select = dialog.getByLabel(/Akses Edi/);
    await select.waitFor({ timeout: 10000 });
    await select.selectOption('viewer');
    await page.waitForTimeout(800);
    check('Master: Edi dibatasi jadi Peninjau di Proyek A (tersimpan di server)', (await accessValue(page, 'proj_e2e_a', 'e2e-editor')) === 'viewer');
    await dialog.getByLabel(/Akses Vina/).selectOption('default');
    await page.waitForTimeout(800);
    check('Master: pengecualian Vina dihapus (ikut default)', (await accessValue(page, 'proj_e2e_a', 'e2e-viewer')) === null);
    await page.screenshot({ path: path.join(TMP, 'roles-master-access.png') });
    await dialog.getByRole('button', { name: 'Tutup' }).click();

    await page.getByRole('button', { name: /Sinkronisasi & Anggota/ }).first().click();
    await page.getByText(/Anggota workspace \(4\)/).waitFor({ timeout: 10000 });
    const body = await toastText(page);
    check('Master: panel Anggota menampilkan 4 anggota & tanpa panel OTP', !/Kode OTP/.test(body));
    await page.getByLabel(/Peran default Vina/).selectOption('editor');
    await acceptConfirm(page);
    await page.waitForTimeout(800);
    const role = await page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].members['e2e-viewer'].role);
    check('Master: ubah peran default Vina → Editor', role === 'editor', role);
    check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  /* ---------------------------------------------------------- HP */
  {
    const { context, page, problems } = await open('viewer', { width: 390, height: 844 });
    await goLibrary(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP (Peninjau): Library tanpa scroll horizontal', overflow <= 1, `${overflow}px`);
    check('HP: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await page.screenshot({ path: path.join(TMP, 'roles-mobile.png') });
    await context.close();
  }
} finally {
  await browser.close();
  server.kill();
}

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} lolos`);
process.exit(failed ? 1 : 0);
