// Uji browser daftar harga (4.5.0) memakai harness e2e (server memori + simulator aturan).
// node e2e/pricelist.mjs (setelah build harness) atau `npm run test:e2e -- pricelist`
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

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const root = ROOT;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4187'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

// Berkas impor: kop 2 baris, judul kolom bervariasi, harga gaya Indonesia.
const importFile = path.join(TMP, 'harga-impor.xlsx');
{
  const ws = XLSX.utils.aoa_to_sheet([
    ['DAFTAR HARGA SATUAN DASAR KABUPATEN CONTOH'],
    ['Tahun Anggaran 2027'],
    ['No', 'Kode', 'Uraian Barang', 'Sat.', 'Harga Satuan (Rp)'],
    [1, 'L.04.01', 'Mandor', 'OH', '200.000'],
    [2, '', 'Pagar Seng Proyek', 'm', 85000],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'HSD');
  XLSX.writeFile(wb, importFile);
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
  await page.goto(`http://localhost:4187/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}

const ws = (page, fn, arg) => page.evaluate(([src, a]) => new Function('ws', 'a', src)(Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0], a), [fn, arg]);
const openBoQ = async (page) => {
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await card.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
};
const pekerjaPrice = async (page) =>
  (await page.locator('tbody tr').filter({ hasText: 'L.01.01' }).first().locator('input[type=number]').first().inputValue());

try {
  /* ------------------------------------------------------------ Master: kelola daftar */
  const { context, page, problems } = await open('master');
  await page.getByRole('button', { name: /Daftar Harga/ }).click();
  const manager = page.getByRole('dialog', { name: /Daftar harga satuan dasar/ });
  await manager.waitFor({ timeout: 5000 });
  await manager.getByText('145.000').first().waitFor({ timeout: 5000 });
  check('Daftar bawaan tampil (Pekerja Rp 145.000), hanya-baca', (await manager.getByLabel(/^Harga Pekerja/).count()) === 0);

  await manager.getByRole('button', { name: /Duplikat/ }).click();
  await manager.getByLabel('Nama daftar baru').fill('Kab. Contoh 2027');
  await manager.getByLabel('Daerah', { exact: true }).fill('Kab. Contoh');
  await manager.getByLabel('Tahun', { exact: true }).fill('2027');
  await manager.getByRole('button', { name: /Buat dari/ }).click();
  await manager.getByLabel('Nama daftar').waitFor({ timeout: 8000 });
  const listId = await ws(page, 'return Object.keys(ws.priceLists || {})[0]');
  const meta = await ws(page, 'return ws.priceLists[a]', listId);
  check('Duplikat tersimpan di cloud', meta?.name === 'Kab. Contoh 2027' && meta?.year === 2027 && meta?.itemCount > 200, JSON.stringify(meta).slice(0, 120));

  // Ubah satu harga lalu naikkan semua upah 10% dibulatkan ke Rp 1.000.
  await manager.getByLabel('Cari di daftar harga').fill('pekerja');
  await manager.getByLabel(/^Harga Pekerja/).first().fill('150.000');
  await manager.getByLabel('Cari di daftar harga').fill('');
  await manager.getByLabel('Saring jenis').selectOption('upah');
  await manager.getByLabel('Persen perubahan harga').fill('10');
  await manager.getByLabel('Pembulatan').selectOption('1000');
  await manager.getByRole('button', { name: 'Terapkan', exact: true }).click();
  await manager.getByRole('button', { name: 'Simpan', exact: true }).click();
  await page.waitForTimeout(800);
  const prices = await ws(page, `const items = Object.values(ws.priceListData[a].items);
    return { first: items.find((i) => i.code === 'L.01.01' && i.cat === 'persiapan').harga,
             other: items.find((i) => i.code === 'L.01.01' && i.cat === 'tanah_pondasi').harga,
             semen: items.find((i) => i.code === 'M.52').harga };`, listId);
  check('Edit manual + penyesuaian massal upah +10% tersimpan', prices.first === 165000 && prices.other === 160000 && prices.semen === 69950, JSON.stringify(prices));

  // Impor Excel ke daftar ini (gabungkan) lalu simpan.
  await manager.getByLabel('Saring jenis').selectOption('all');
  await manager.locator('input[type=file]').setInputFiles(importFile);
  await manager.getByText(/2 baris harga terbaca/).waitFor({ timeout: 8000 });
  check('Impor: kop & judul kolom bervariasi terbaca (2 baris)', true);
  await manager.getByRole('button', { name: 'Gabungkan' }).click();
  await manager.getByRole('button', { name: 'Simpan', exact: true }).click();
  await page.waitForTimeout(800);
  const imported = await ws(page, `const items = Object.values(ws.priceListData[a].items);
    return { mandor: items.filter((i) => i.uraian === 'Mandor').map((i) => i.harga), pagar: items.find((i) => i.uraian === 'Pagar Seng Proyek') };`, listId);
  check('Impor: semua baris Mandor diperbarui & item baru ditambahkan', imported.mandor.length > 3 && imported.mandor.every((h) => h === 200000) && imported.pagar?.harga === 85000, JSON.stringify(imported).slice(0, 160));

  // Ekspor Excel daftar ini.
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
  await manager.getByRole('button', { name: /Ekspor Excel/ }).click();
  const exported = path.join(TMP, 'harga-ekspor.xlsx');
  await (await downloadPromise).saveAs(exported);
  const rows = XLSX.utils.sheet_to_json(XLSX.read(readFileSync(exported)).Sheets['Daftar Harga'], { header: 1 });
  check('Ekspor Excel: judul + semua item', rows[0].join('|') === 'Kategori|Kode|Uraian|Satuan|Harga' && rows.length - 1 === meta.itemCount + 1, `${rows.length - 1} baris`);
  await page.screenshot({ path: path.join(TMP, 'pricelist-manager.png') });
  await manager.getByRole('button', { name: 'Tutup' }).click();

  /* ------------------------------------------------------------ Master: terapkan ke proyek */
  await openBoQ(page);
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  check('Awal: Pekerja di RAB Rp 145.000', (await pekerjaPrice(page)) === '145000');
  await page.getByRole('button', { name: /Ganti \/ terapkan daftar harga/ }).click();
  const apply = page.getByRole('dialog', { name: /Daftar harga proyek/ });
  await apply.getByRole('combobox').selectOption({ label: 'Kab. Contoh 2027 — Kab. Contoh 2027' });
  await apply.getByText(/Harga diperbarui:/).waitFor({ timeout: 8000 });
  const preview = (await apply.innerText()).replace(/\s+/g, ' ');
  check('Pratinjau penerapan menampilkan jumlah & perkiraan selisih', /Harga diperbarui: \d+/.test(preview) && /Perkiraan perubahan total/.test(preview), preview.slice(0, 200));
  await page.screenshot({ path: path.join(TMP, 'pricelist-apply.png') });
  await apply.getByRole('button', { name: 'Terapkan ke RAB' }).click();
  await apply.waitFor({ state: 'detached', timeout: 5000 });
  check('Harga RAB mengikuti daftar (Pekerja 165.000)', (await pekerjaPrice(page)) === '165000');
  check('Banner sumber harga menampilkan daftar proyek', (await page.getByText('Kab. Contoh 2027').count()) > 0);
  await page.waitForTimeout(2200);
  const project = await ws(page, 'return ws.docs.proj_e2e_a.boq.project');
  check('Pilihan daftar tersimpan di dokumen proyek', project.priceList === listId && project.priceListName === 'Kab. Contoh 2027');

  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  check('Undo membatalkan penerapan (kembali 145.000)', (await pekerjaPrice(page)) === '145000');
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(300);
  check('Redo menerapkan lagi (165.000)', (await pekerjaPrice(page)) === '165000');

  // AHSP memakai harga dasar daftar proyek.
  await page.getByRole('button', { name: /Pekerjaan dari AHSP/ }).click();
  const picker = page.getByRole('dialog', { name: /Tambah pekerjaan dari analisa/ });
  await picker.getByText(/Harga dasar: Kab\. Contoh 2027/).waitFor({ timeout: 8000 });
  await picker.getByLabel('Cari analisa').fill('galian sedalam 1');
  await picker.getByRole('button', { name: /Galian tanah biasa sedalam s\.d\. 1 m/ }).click();
  const pickerText = (await picker.innerText()).replace(/\s+/g, ' ');
  // (0,75 × 165.000 + 0,025 × 200.000) × 1,1 = 141.625
  check('AHSP memakai harga dasar daftar proyek (Rp 141.625)', /Rp 141\.625/.test(pickerText), pickerText.slice(-200));
  await picker.getByRole('button', { name: 'Batal' }).click();

  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Editor: hanya melihat */
  {
    const editor = await open('editor');
    await openBoQ(editor.page);
    await editor.page.getByRole('button', { name: 'Daftar harga proyek' }).click();
    const dlg = editor.page.getByRole('dialog', { name: /Daftar harga proyek/ });
    await dlg.getByText(/Hanya Master yang dapat menerapkan/).waitFor({ timeout: 5000 });
    check('Editor: tidak bisa menerapkan daftar ke harga standar', (await dlg.getByRole('button', { name: 'Terapkan ke RAB' }).count()) === 0);
    await dlg.getByRole('button', { name: /Lihat daftar harga/ }).click();
    const mgr = editor.page.getByRole('dialog', { name: /Daftar harga satuan dasar/ });
    await mgr.waitFor({ timeout: 5000 });
    check('Editor: pengelola daftar hanya-baca', (await mgr.getByRole('button', { name: /Duplikat|Impor/ }).count()) === 0);
    check('Editor: tanpa galat halaman', editor.problems.length === 0, editor.problems.join(' | '));
    await editor.context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await mobile.page.getByRole('button', { name: /Daftar Harga/ }).click();
    const dlg = mobile.page.getByRole('dialog', { name: /Daftar harga satuan dasar/ });
    await dlg.getByText('145.000').first().waitFor({ timeout: 5000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: pengelola daftar tanpa scroll horizontal halaman', overflow <= 1, `${overflow}px`);
    await mobile.page.waitForTimeout(900);
    await mobile.page.screenshot({ path: path.join(TMP, 'pricelist-mobile.png') });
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
