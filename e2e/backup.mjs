// Uji browser backup otomatis workspace (4.2.0) memakai harness e2e (server memori + simulator aturan).
// node e2e/backup.mjs (setelah build harness) atau `npm run test:e2e -- backup`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';
import { acceptConfirm } from './lib/confirm.mjs';

// Playwright kadang melempar TargetClosedError saat browser ditutup setelah unduhan — abaikan saat teardown.
process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const root = ROOT;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4181'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4181/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  return { context, page, problems };
}
const goLibrary = async (page) => {
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
};
const ws = (page, fn, arg) => page.evaluate(([src, a]) => new Function('ws', 'a', src)(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0], a), [fn, arg]);

try {
  {
    const { context, page, problems } = await open('viewer');
    await goLibrary(page);
    check('Peninjau: tidak ada tombol Backup Otomatis', (await page.getByRole('button', { name: /Backup Otomatis/ }).count()) === 0);
    check('Peninjau: tidak memicu backup', (await ws(page, 'return Object.keys(ws.backups || {}).length')) === 0);
    check('Peninjau: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }
  {
    const { context, page, problems } = await open('master');
    await goLibrary(page);
    // Backup otomatis pertama dibuat saat Master tersambung.
    await page.waitForFunction(() => Object.keys(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].backups || {}).length > 0, null, { timeout: 15000 });
    const autoEntry = await ws(page, 'return Object.values(ws.backups)[0]');
    check('Master: backup otomatis dibuat saat tersambung', autoEntry?.auto === true && autoEntry.projectCount >= 2, JSON.stringify({ auto: autoEntry?.auto, n: autoEntry?.projectCount }));

    await page.getByRole('button', { name: /Backup Otomatis/ }).click();
    await page.getByRole('dialog', { name: /Backup workspace/ }).waitFor({ timeout: 5000 });
    const dialog = page.getByRole('dialog', { name: /Backup workspace/ });
    await dialog.getByText('Otomatis', { exact: true }).first().waitFor({ timeout: 5000 });
    check('Modal: daftar memuat backup otomatis', true);

    await dialog.getByRole('button', { name: /Backup sekarang/ }).click();
    await dialog.getByText('Manual', { exact: true }).first().waitFor({ timeout: 8000 });
    check('Modal: backup manual dibuat', (await ws(page, 'return Object.values(ws.backups).filter((b) => !b.auto).length')) === 1);

    const downloadPromise = page.waitForEvent('download', { timeout: 8000 });
    await dialog.getByRole('button', { name: 'Unduh backup' }).first().click();
    const download = await downloadPromise;
    const file = path.join(TMP, 'backup-download.json');
    await download.saveAs(file);
    const data = JSON.parse(readFileSync(file, 'utf8'));
    check('Modal: unduh JSON berformat file Library', Array.isArray(data) && data.length >= 2 && !!data[0].stateSnapshot, `${data.length} proyek`);

    // Ubah Proyek A di server (seperti editor lain), lalu pulihkan dari backup.
    const docId = await ws(page, "return Object.keys(ws.projects).find((k) => ws.projects[k].name === 'Proyek A')");
    const before = await ws(page, 'return ws.docs[a].boq.project.location ?? null', docId);
    await page.evaluate(([id]) => { const srv = globalThis.__SR_E2E__.server; const r = srv.rules; srv.rules = null; srv.apply({ [`sr_studio_v3/${Object.keys(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]}/docs/${id}/boq/project/location`]: 'DIUBAH' }); srv.rules = r; }, [docId]);
    await dialog.getByRole('button', { name: /Otomatis/ }).first().click();
    await dialog.getByRole('button', { name: 'Pulihkan' }).first().waitFor({ timeout: 5000 });
    const restoreRow = dialog.locator('li').filter({ hasText: 'Proyek A' }).last();
    await restoreRow.getByRole('button', { name: 'Pulihkan' }).click();
    await acceptConfirm(page);
    await page.waitForFunction(
      ([id]) => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs[id].boq.project.location !== 'DIUBAH',
      [docId],
      { timeout: 8000 }
    );
    const after = await ws(page, 'return ws.docs[a].boq.project.location ?? null', docId);
    const revs = await ws(page, 'return Object.values(ws.revisions?.[a] || {}).filter((r) => /dipulihkan dari backup/.test(r.note)).length', docId);
    check('Pulihkan: isi kembali ke backup', after === before, `${before} → ${after}`);
    check('Pulihkan: isi sebelumnya disimpan sebagai revisi otomatis', revs === 1);

    await dialog.getByRole('button', { name: 'Hapus backup' }).first().click();
    await acceptConfirm(page);
    await page.waitForFunction(() => Object.keys(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].backups || {}).length === 1, null, { timeout: 5000 });
    check('Modal: hapus backup', true);
    await page.screenshot({ path: path.join(TMP, 'backup-modal.png') });
    check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 400));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
