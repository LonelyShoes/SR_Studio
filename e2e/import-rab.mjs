// Uji browser impor RAB dari Excel (4.6.0) memakai harness e2e.
// node e2e/import-rab.mjs (setelah build harness) atau `npm run test:e2e -- import-rab`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';
import * as nodeFs from 'node:fs';
// xlsx 0.20 (ESM): penulisan berkas di Node butuh modul fs yang didaftarkan.
XLSX.set_fs(nodeFs);
import { HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';
import { acceptConfirm } from './lib/confirm.mjs';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const root = ROOT;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4188'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

// RAB format lain: kop "Kegiatan : …", sub-judul huruf, angka gaya Indonesia, baris jumlah & PPN.
const foreignFile = path.join(TMP, 'rab-lain.xlsx');
{
  const ws = XLSX.utils.aoa_to_sheet([
    ['RENCANA ANGGARAN BIAYA'],
    ['Kegiatan', ':', 'Penataan Halaman'],
    [],
    ['No.', 'Kode', 'Jenis Pekerjaan', 'Sat.', 'Vol.', 'Harga Satuan (Rp)', 'Jumlah Harga (Rp)'],
    ['A.', '', 'PEKERJAAN PERSIAPAN', '', '', '', ''],
    ['1', 'L.01.01', 'Pekerja', 'OH', '7,5', '200.000', ''],
    ['B.', '', 'PEKERJAAN TAMAN', '', '', '', ''],
    ['1', '', 'Rumput gajah mini', 'm2', '30', 'Rp 25.000', ''],
    ['', '', 'Jumlah', '', '', '', '2.250.000'],
    ['', '', 'PPN 11%', '', '', '', '247.500'],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'RAB');
  XLSX.writeFile(wb, foreignFile);
}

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
  await page.goto(`http://localhost:4188/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const openBoQ = async (page) => {
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await card.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
};
const projects = (page) =>
  page.evaluate(() => Object.entries(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].projects).map(([id, p]) => ({ id, name: p.name, grandTotal: p.grandTotal, status: p.status })));
const docOf = (page, id) => page.evaluate((key) => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs[key]?.boq, id);
const findItem = (boq, uraian) => {
  for (const cat of Object.values(boq.cats)) for (const item of Object.values(cat.items || {})) if (item.uraian === uraian) return { cat, item };
  return null;
};

try {
  const { context, page, problems } = await open('master');
  await openBoQ(page);
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  // Isi satu volume lagi supaya ekspor berisi dua kategori.
  await page.locator('tbody tr').filter({ hasText: 'L.02.03' }).first().locator('input[type=number]').last().fill('4');
  await page.waitForTimeout(2200);
  const original = (await projects(page)).find((p) => p.name === 'Proyek A');

  /* ------------------------------------------------------------ Ekspor → impor sebagai proyek baru */
  const downloadPromise = page.waitForEvent('download', { timeout: 15000 });
  await page.getByRole('button', { name: 'Download Excel' }).click();
  const exported = path.join(TMP, 'rab-ekspor.xlsx');
  await (await downloadPromise).saveAs(exported);

  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('button', { name: 'Impor RAB Excel' }).click();
  const dlg = page.getByRole('dialog', { name: /Impor RAB dari Excel/ });
  await dlg.locator('input[type=file]').setInputFiles(exported);
  // Tunggu hasil urai (teks bantuan di kepala modal juga menyebut 'lembar "RAB Detail"').
  await dlg.getByText('Total berkas').waitFor({ timeout: 8000 });
  const previewText = (await dlg.innerText()).replace(/\s+/g, ' ');
  check('Ekspor aplikasi terbaca: lembar RAB Detail, 2 kategori', /\.xlsx · lembar "RAB Detail"/.test(previewText) && /Pekerjaan Persiapan/.test(previewText) && /Pekerjaan Tanah & Pondasi/.test(previewText), previewText.slice(0, 220));
  check('Laporan pemetaan: semua item cocok, tanpa item baru', /Item cocok \(volume diisi\): 2/.test(previewText) && /Item baru \(kustom\): 0/.test(previewText));
  await page.screenshot({ path: path.join(TMP, 'import-preview.png') });
  await dlg.getByRole('button', { name: 'Buat proyek' }).click();
  await dlg.waitFor({ state: 'detached', timeout: 5000 });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(2500);
  const after = await projects(page);
  const copy = after.find((p) => p.id !== 'proj_e2e_a' && p.id !== 'proj_e2e_b');
  check('Proyek baru (draf, nama + " (impor)") dibuat dengan total sama; proyek asli tidak tersentuh', copy?.status === 'draft' && copy?.name === 'Proyek A (impor)' && copy?.grandTotal === original.grandTotal, JSON.stringify({ copy, original: original.grandTotal }));

  /* ------------------------------------------------------------ RAB format lain: gabungkan ke Proyek A */
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await openBoQ(page);
  await page.getByRole('button', { name: 'Impor RAB Excel' }).click();
  const dlg2 = page.getByRole('dialog', { name: /Impor RAB dari Excel/ });
  await dlg2.locator('input[type=file]').setInputFiles(foreignFile);
  await dlg2.getByText(/Kop proyek: Penataan Halaman/).waitFor({ timeout: 8000 });
  const text2 = (await dlg2.innerText()).replace(/\s+/g, ' ');
  check('Format lain: kop, sub-judul huruf & angka Indonesia terbaca', /Pekerjaan Taman/.test(text2) && /Item baru \(kustom\): 1/.test(text2) && /Kategori baru: 1/.test(text2), text2.slice(0, 240));
  await dlg2.getByRole('button', { name: 'Gabungkan ke RAB' }).click();
  await acceptConfirm(page);
  await dlg2.waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(2500);
  const boq = await docOf(page, 'proj_e2e_a');
  const pekerja = findItem(boq, 'Pekerja');
  const rumput = findItem(boq, 'Rumput gajah mini');
  check('Gabung: volume item cocok diisi, harga standar ikut berkas (Master)', pekerja?.item.volume === 7.5 && pekerja?.item.harga === 200000, JSON.stringify(pekerja?.item));
  check('Gabung: item baru di kategori kustom baru', rumput?.item.volume === 30 && rumput?.item.harga === 25000 && rumput?.cat.custom === true && rumput?.cat.name === 'Pekerjaan Taman');

  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(2500);
  const undone = await docOf(page, 'proj_e2e_a');
  check('Undo membatalkan seluruh impor', !findItem(undone, 'Rumput gajah mini') && findItem(undone, 'Pekerja')?.item.harga === 145000);
  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Editor: harga standar dipertahankan */
  {
    const editor = await open('editor');
    await openBoQ(editor.page);
    await editor.page.getByRole('button', { name: 'Impor RAB Excel' }).click();
    const dlg3 = editor.page.getByRole('dialog', { name: /Impor RAB dari Excel/ });
    await dlg3.locator('input[type=file]').setInputFiles(foreignFile);
    await dlg3.getByText(/Harga standar dipertahankan: 1/).waitFor({ timeout: 8000 });
    check('Editor: pratinjau menyebut harga standar dipertahankan', true);
    await dlg3.getByRole('button', { name: 'Gabungkan ke RAB' }).click();
    await acceptConfirm(editor.page);
    await editor.page.waitForTimeout(2500);
    const boqEditor = await docOf(editor.page, 'proj_e2e_a');
    check('Editor: volume terisi tetapi harga standar tetap', findItem(boqEditor, 'Pekerja')?.item.volume === 7.5 && findItem(boqEditor, 'Pekerja')?.item.harga === 145000);
    check('Editor: tanpa galat halaman', editor.problems.length === 0, editor.problems.join(' | '));
    await editor.context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await mobile.page.getByRole('button', { name: 'Impor RAB Excel' }).click();
    const dlg4 = mobile.page.getByRole('dialog', { name: /Impor RAB dari Excel/ });
    await dlg4.locator('input[type=file]').setInputFiles(foreignFile);
    await dlg4.getByText(/Kop proyek/).waitFor({ timeout: 8000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: modal impor tanpa scroll horizontal halaman', overflow <= 1, `${overflow}px`);
    await mobile.page.waitForTimeout(900);
    await mobile.page.screenshot({ path: path.join(TMP, 'import-mobile.png') });
    check('HP: tanpa galat halaman', mobile.problems.length === 0, mobile.problems.join(' | '));
    await mobile.context.close();
  }
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 500));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
