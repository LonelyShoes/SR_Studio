// Uji browser Dokumen (4.11.0): kop surat & profil, penomoran, PDF langsung SPH & laporan lapangan.
// node e2e/documents.mjs (setelah build harness) atau `npm run test:e2e -- documents`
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
const root = ROOT;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4193'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const norm = (text) => text.replace(/\s+/g, ' ');
const year = new Date().getFullYear();
const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'][new Date().getMonth()];

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4193/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const tree = (page) => page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]);
const card = (page, name) => page.locator('article').filter({ has: page.getByRole('heading', { name }) });
async function pngFile(page, name, color) {
  const base64 = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 160;
    const g = canvas.getContext('2d');
    g.fillStyle = fill;
    g.fillRect(20, 20, 280, 120);
    g.fillStyle = '#fff';
    g.font = 'bold 48px sans-serif';
    g.fillText('CVK', 60, 100);
    return canvas.toDataURL('image/png').split(',')[1];
  }, color);
  return { name, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}
const pdfText = async (download) => readFileSync(await download.path()).toString('latin1');

try {
  /* ------------------------------------------------------------ Master: profil & penomoran */
  const { context, page, problems } = await open('master');
  await page.getByRole('button', { name: 'Kop & Nomor Surat' }).click();
  const modal = page.getByRole('dialog', { name: /Kop Surat & Penomoran/ });
  await modal.waitFor({ timeout: 8000 });
  await modal.getByLabel('Nama perusahaan', { exact: true }).fill('CV KARYA BANGUN');
  await modal.getByLabel('Kota (untuk tanggal surat)').fill('Solo');
  await modal.getByLabel('Penanda tangan', { exact: true }).fill('Ir. Andi Wijaya');
  await modal.getByLabel('Jabatan', { exact: true }).fill('Direktur');
  await modal.getByLabel('Unggah logo kop').setInputFiles(await pngFile(page, 'logo.png', '#0f766e'));
  await modal.getByLabel('Unggah tanda tangan penanda tangan').setInputFiles(await pngFile(page, 'ttd.png', '#1e3a8a'));
  await modal.getByRole('img', { name: 'Tanda tangan penanda tangan' }).waitFor({ timeout: 8000 });
  const preview = norm(await modal.getByLabel('Pratinjau kop surat').innerText());
  check('Pratinjau kop mengikuti isian', /CV KARYA BANGUN/.test(preview), preview.slice(0, 120));
  await modal.getByRole('tab', { name: 'Penomoran' }).click();
  await modal.getByLabel('Kode Surat Penawaran Harga').fill('SPH');
  await modal.getByRole('button', { name: /Simpan kop/ }).click();
  await modal.getByText('Perubahan belum disimpan.').waitFor({ state: 'detached', timeout: 8000 });
  await modal.getByLabel('Nomor berikutnya Surat Penawaran Harga').fill('25');
  await modal.getByRole('button', { name: 'Atur' }).first().click();
  await modal.getByRole('cell', { name: `025/SPH/SR-STU/${roman}/${year}` }).waitFor({ timeout: 8000 });
  let data = await tree(page);
  const saved = data.settings?.company || {};
  check(
    'Profil tersimpan di cloud (logo & tanda tangan PNG), nomor berikutnya diatur',
    saved.name === 'CV KARYA BANGUN' && saved.city === 'Solo' && saved.codes?.sph === 'SPH' && saved.logo?.startsWith('data:image/png') && saved.signature?.startsWith('data:image/png') && data.docCounters?.sph?.[`%n${year}`] === 24,
    JSON.stringify({ name: saved.name, codes: saved.codes, counters: data.docCounters })
  );
  await modal.getByRole('button', { name: 'Tutup' }).click();

  /* ------------------------------------------------------------ SPH: kop, nomor, PDF */
  await card(page, 'Proyek A').getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: /Cetak SPH/ }).first().click();
  const sph = page.getByRole('dialog', { name: 'Pratinjau dokumen penawaran' });
  await sph.waitFor({ timeout: 8000 });
  const sphText = norm(await sph.innerText());
  check('SPH memakai kop, kota & penanda tangan dari profil', /CV KARYA BANGUN/.test(sphText) && /Solo, \d/.test(sphText) && !/SR STUDIO/.test(sphText), sphText.slice(0, 260));
  check('SPH: tanda tangan tampil', (await sph.getByRole('img', { name: 'Tanda tangan' }).count()) === 1);
  check('SPH: nomor kosong sebelum diterbitkan', (await sph.getByLabel('Nomor surat').inputValue()) === '');
  await sph.getByRole('button', { name: 'Terbitkan nomor' }).click();
  await sph.getByRole('button', { name: 'Terbitkan nomor baru' }).waitFor({ timeout: 8000 });
  const number = await sph.getByLabel('Nomor surat').inputValue();
  check('Terbitkan nomor: urut berikutnya dari penghitung server', number === `025/SPH/SR-STU/${roman}/${year}`, number);

  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), sph.getByRole('button', { name: 'Unduh PDF' }).click()]);
  const pdf = await pdfText(download);
  check(
    'PDF SPH langsung: kop, nomor, total, penanda tangan',
    pdf.startsWith('%PDF-') && pdf.includes('CV KARYA BANGUN') && pdf.includes(number) && pdf.includes('TOTAL NILAI PENAWARAN') && pdf.includes('Ir. Andi Wijaya') && /\/Subtype \/Image/.test(pdf),
    download.suggestedFilename()
  );
  check('Nama berkas PDF', /^SPH_Proyek_A_025_SPH_SR-STU_/.test(download.suggestedFilename()), download.suggestedFilename());
  await sph.getByRole('button', { name: /Proposal Lengkap/ }).click();
  const [dossier] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), sph.getByRole('button', { name: 'Unduh PDF' }).click()]);
  const dossierPdf = await pdfText(dossier);
  check('PDF proposal lengkap memuat Lampiran I', dossierPdf.includes('LAMPIRAN I: RINCIAN RENCANA ANGGARAN BIAYA') && dossierPdf.includes('Halaman 2 dari'));
  await sph.getByRole('button', { name: 'Tutup pratinjau' }).click();

  /* ------------------------------------------------------------ SPO bernomor */
  await page.getByTitle('Menu Pengaturan & Perangkat').click();
  await page.getByRole('button', { name: 'Rekap Belanja Material (BOM)' }).click();
  const bom = page.getByRole('dialog', { name: 'Rekap kebutuhan bahan' });
  await bom.waitFor({ timeout: 8000 });
  await bom.getByRole('button', { name: /Surat Pesanan Bahan/ }).click();
  await bom.getByRole('button', { name: 'Terbitkan No. SPO' }).click();
  await bom.getByText(`No: 001/SPO/SR-STU/${roman}/${year}`).waitFor({ timeout: 8000 });
  check('BOM/SPO: kop profil & nomor SPO terbit', /CV KARYA BANGUN/.test(await bom.innerText()));
  await bom.getByRole('button', { name: /Tutup/ }).first().click().catch(() => page.keyboard.press('Escape'));

  /* ------------------------------------------------------------ Laporan lapangan: PDF */
  await page.evaluate(() => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    srv.apply({
      [`sr_studio_v3/${ws}/fieldReports/proj_e2e_a/lap_doc_1`]: {
        date: '2026-12-21',
        type: 'harian',
        weather: { pagi: 'cerah' },
        workforce: { tukang: 3 },
        work: 'Pemasangan bowplank',
        by: { uid: 'e2e-master', name: 'Rafi (Master)' },
        createdAt: 1766300000000,
        updatedAt: 1766300000000,
      },
    });
    srv.rules = rules;
  });
  await page.getByRole('button', { name: 'Laporan', exact: true }).first().click();
  await page.getByRole('button', { name: /Buka laporan harian 2026-12-21/ }).click();
  const detail = page.getByRole('dialog', { name: /Laporan lapangan/ });
  await detail.waitFor({ timeout: 8000 });
  check('Lembar laporan memakai kop profil', /CV KARYA BANGUN/.test(await detail.innerText()));
  const [reportPdf] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), detail.getByRole('button', { name: 'Unduh PDF' }).click()]);
  const reportText = await pdfText(reportPdf);
  check('PDF laporan harian langsung', reportText.startsWith('%PDF-') && reportText.includes('LAPORAN HARIAN') && reportText.includes('Pemasangan bowplank') && reportText.includes('CV KARYA BANGUN'), reportPdf.suggestedFilename());
  await detail.getByRole('button', { name: 'Tutup laporan' }).click();

  data = await tree(page);
  const register = Object.values(data.issuedDocs || {});
  check('Register nomor: SPH & SPO tercatat atas nama Master', register.length === 2 && register.every((entry) => entry.by?.uid === 'e2e-master' && entry.projectId === 'proj_e2e_a'), JSON.stringify(register.map((e) => e.number)));
  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Editor & Peninjau */
  {
    const editor = await open('editor');
    await editor.page.getByRole('button', { name: 'Kop & Nomor Surat' }).click();
    const editorModal = editor.page.getByRole('dialog', { name: /Kop Surat & Penomoran/ });
    await editorModal.waitFor({ timeout: 8000 });
    const readOnly = (await editorModal.getByLabel('Nama perusahaan', { exact: true }).isDisabled()) && (await editorModal.getByRole('button', { name: /Simpan kop/ }).count()) === 0;
    check('Editor: kop surat hanya dilihat', readOnly);
    await editorModal.getByRole('button', { name: 'Tutup' }).click();
    await card(editor.page, 'Proyek A').getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
    await editor.page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
    await editor.page.getByRole('button', { name: /Cetak SPH/ }).first().click();
    const editorSph = editor.page.getByRole('dialog', { name: 'Pratinjau dokumen penawaran' });
    await editorSph.waitFor({ timeout: 8000 });
    await editorSph.getByRole('button', { name: 'Terbitkan nomor' }).click();
    await editorSph.getByRole('button', { name: 'Terbitkan nomor baru' }).waitFor({ timeout: 8000 });
    check('Editor: menerbitkan nomor SPH', /^001\/SPH-EST\//.test(await editorSph.getByLabel('Nomor surat').inputValue()));
    check('Editor: tanpa galat halaman', editor.problems.length === 0, editor.problems.join(' | '));
    await editor.context.close();

    const viewer = await open('viewer');
    await card(viewer.page, 'Proyek A').getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
    await viewer.page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
    await viewer.page.getByRole('button', { name: /Cetak SPH/ }).first().click();
    const viewerSph = viewer.page.getByRole('dialog', { name: 'Pratinjau dokumen penawaran' });
    await viewerSph.waitFor({ timeout: 8000 });
    check('Peninjau ber-akses Editor proyek: tidak menerbitkan nomor (peran default Peninjau)', (await viewerSph.getByRole('button', { name: /Terbitkan nomor/ }).count()) === 0);
    check('Peninjau: tanpa galat halaman', viewer.problems.length === 0, viewer.problems.join(' | '));
    await viewer.context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await mobile.page.getByRole('button', { name: 'Kop & Nomor Surat' }).click();
    await mobile.page.getByRole('dialog', { name: /Kop Surat & Penomoran/ }).waitFor({ timeout: 8000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: dialog kop tanpa scroll horizontal', overflow <= 1, `${overflow}px`);
    check('HP: tanpa galat halaman', mobile.problems.length === 0, mobile.problems.join(' | '));
    await mobile.context.close();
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
