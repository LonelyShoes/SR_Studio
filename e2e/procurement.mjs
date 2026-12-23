// Uji browser Pengadaan (4.10.0) memakai harness e2e.
// node e2e/procurement.mjs (setelah build harness) atau `npm run test:e2e -- procurement`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4192'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const norm = (text) => text.replace(/\s+/g, ' ');

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4192/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  // Item material (seperti suntingan pengguna lain): semen langsung + pasangan bata (diuraikan SNI).
  await page.evaluate(() => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    for (const doc of ['proj_e2e_a', 'proj_e2e_b']) {
      const base = `sr_studio_v3/${ws}/docs/${doc}/boq/cats/tanah_pondasi/items`;
      srv.apply({
        [`${base}/e2e-semen`]: { code: '', uraian: 'Semen Portland (PC)', satuan: 'sak', harga: 70000, hargaDefault: 70000, volume: 100, custom: true, order: 50 },
        [`${base}/e2e-bata`]: { code: '', uraian: 'Pasangan dinding bata merah 1:4', satuan: 'm2', harga: 150000, hargaDefault: 150000, volume: 20, custom: true, order: 51 },
      });
    }
    srv.rules = rules;
  });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const tree = (page) => page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]);
const procurementTab = (page) => page.getByRole('button', { name: 'Pengadaan', exact: true }).first();
const projectCard = (page, name) => page.locator('article').filter({ has: page.getByRole('heading', { name }) });

try {
  /* ------------------------------------------------------------ Master */
  const { context, page, problems } = await open('master');
  await projectCard(page, 'Proyek A').getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  // Pintasan dari BOM.
  await page.getByTitle('Menu Pengaturan & Perangkat').click();
  await page.getByRole('button', { name: 'Rekap Belanja Material (BOM)' }).click();
  await page.getByRole('button', { name: 'Kelola Pengadaan' }).click();
  const view = page.getByTestId('procurement');
  await view.waitFor({ timeout: 15000 });
  check('BOM → Kelola Pengadaan membuka tab Pengadaan', true);
  const listText = norm(await view.innerText());
  check('Daftar material dari BOM (semen sak, bata, pasir)', /Semen Portland \(PC\)/.test(listText) && /Bata Merah Standar/.test(listText) && /Pasir Pasang/.test(listText) && /3 material dari BOM/.test(listText), listText.slice(0, 400));

  await view.getByRole('button', { name: /Kelola Semen Portland/ }).first().click();
  const modal = page.getByRole('dialog', { name: /Semen Portland/ });
  await modal.waitFor({ timeout: 8000 });
  const addQuote = async (supplier, price) => {
    await modal.getByLabel('Nama pemasok penawaran').fill(supplier);
    await modal.getByLabel(/Harga penawaran per/).fill(String(price));
    await modal.getByRole('button', { name: 'Tambah penawaran' }).click();
    await modal.getByRole('cell', { name: new RegExp(supplier) }).first().waitFor({ timeout: 5000 });
  };
  await addQuote('TB Maju', 72000);
  await addQuote('TB Jaya', 69000);
  const quoteRows = modal.getByRole('region', { name: 'Penawaran pemasok' }).locator('tbody tr');
  const firstQuote = norm(await quoteRows.first().innerText());
  check('Perbandingan: termurah di atas & selisih vs RAB', /TB Jaya/.test(firstQuote) && /termurah/.test(firstQuote) && /-1,2%/.test(firstQuote), firstQuote);
  await modal.getByRole('button', { name: 'Pilih TB Maju' }).click();
  await modal.getByRole('button', { name: 'Pilih TB Maju', pressed: true }).waitFor({ timeout: 5000 });
  check('Pemasok terpilih ditandai', true);

  // Pesanan: bawaan pemasok terpilih & harganya.
  await page.waitForFunction(() => document.querySelector('[aria-label="Pemasok pesanan"]')?.value === 'TB Maju', null, { timeout: 5000 }).catch(() => {});
  const supplierDefault = await modal.getByLabel('Pemasok pesanan').inputValue();
  await modal.getByLabel(/Harga pesanan per/).fill('72000');
  await modal.getByLabel(/Jumlah pesanan/).fill('60');
  await modal.getByLabel('Nomor PO atau nota').fill('PO-001');
  await modal.getByRole('button', { name: 'Catat pesanan' }).click();
  await modal.getByRole('cell', { name: 'PO-001' }).waitFor({ timeout: 5000 });
  await modal.getByLabel(/Jumlah diterima/).fill('40');
  await modal.getByLabel('Nomor surat jalan').fill('SJ-01');
  await modal.getByRole('button', { name: 'Catat penerimaan' }).click();
  await modal.getByRole('cell', { name: 'SJ-01' }).waitFor({ timeout: 5000 });
  const modalText = norm(await modal.innerText());
  check('Pesanan & penerimaan tercatat; status Diterima sebagian', /Diterima sebagian/.test(modalText) && supplierDefault === 'TB Maju', `${supplierDefault} | ${modalText.slice(0, 200)}`);

  let data = await tree(page);
  const records = data.procurement?.proj_e2e_a || {};
  const semenKey = Object.keys(records).find((key) => key.startsWith('semen-portland'));
  const semen = records[semenKey] || {};
  const order = Object.values(semen.orders || {})[0] || {};
  check(
    'Cloud: penawaran, pilihan, pesanan & penerimaan per material',
    Object.keys(semen.quotes || {}).length === 2 && semen.chosen && order.qty === 60 && order.price === 72000 && order.ref === 'PO-001' && Object.values(semen.receipts || {})[0]?.qty === 40,
    JSON.stringify({ key: semenKey, order, chosen: semen.chosen })
  );
  await modal.getByRole('button', { name: 'Tutup' }).click();

  const summaryText = norm(await view.innerText());
  check('Ringkasan: nilai pesanan & selisih vs RAB', /Rp 4\.320\.000/.test(summaryText) && /Rp 129\.906/.test(summaryText) && /lebih mahal dari RAB/.test(summaryText), summaryText.slice(0, 500));
  const recap = norm(await page.getByRole('region', { name: 'Rekap pemasok' }).innerText());
  check('Rekap pemasok', /TB Jaya 1 1 0/.test(recap) && /TB Maju 1 0 1 Rp 4\.320\.000/.test(recap), recap);

  await view.getByRole('button', { name: /Diterima sebagian/ }).click();
  const filtered = await view.getByRole('button', { name: /^Kelola / }).count();
  check('Saring status: Diterima sebagian → 1 material', filtered === 1, String(filtered));
  await view.getByRole('button', { name: /^Semua/ }).click();

  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), view.getByRole('button', { name: 'Ekspor Excel' }).click()]);
  const savedPath = await download.path();
  check('Ekspor Excel status pengadaan', /^Pengadaan_Proyek_A\.xlsx$/.test(download.suggestedFilename()) && Boolean(savedPath), download.suggestedFilename());
  data = await tree(page);
  const activity = JSON.stringify(data.activity || {});
  check('Log aktivitas: penawaran, pesanan, penerimaan', ['procurement.quote', 'procurement.order', 'procurement.receipt'].every((type) => activity.includes(type)));
  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Tim Lapangan: hanya penerimaan */
  {
    const field = await open('lapangan');
    await projectCard(field.page, 'Proyek A').getByRole('button', { name: /Buka & Kirim Laporan/ }).click();
    await field.page.getByTestId('field-reports').waitFor({ timeout: 15000 });
    await procurementTab(field.page).click();
    const fieldView = field.page.getByTestId('procurement');
    await fieldView.waitFor({ timeout: 15000 });
    await fieldView.getByRole('button', { name: /Kelola Bata Merah/ }).first().click();
    const fieldModal = field.page.getByRole('dialog', { name: /Bata Merah/ });
    await fieldModal.waitFor({ timeout: 8000 });
    const noManage = (await fieldModal.getByRole('button', { name: 'Tambah penawaran' }).count()) === 0 && (await fieldModal.getByRole('button', { name: 'Catat pesanan' }).count()) === 0;
    await fieldModal.getByLabel(/Jumlah diterima/).fill('500');
    await fieldModal.getByRole('button', { name: 'Catat penerimaan' }).click();
    await fieldModal.getByText('Diterima sebagian').first().waitFor({ timeout: 5000 });
    const own = (await fieldModal.getByRole('button', { name: /Hapus penerimaan/ }).count()) === 1;
    check('Tim Lapangan: hanya mencatat penerimaan (miliknya bisa dihapus)', noManage && own);
    check('Tim Lapangan: tanpa galat halaman', field.problems.length === 0, field.problems.join(' | '));
    await field.context.close();
  }

  /* ------------------------------------------------------------ Peninjau: hanya melihat */
  {
    const viewer = await open('editor');
    await projectCard(viewer.page, 'Proyek B').getByRole('button', { name: /Buka untuk Ditinjau/ }).click();
    await viewer.page.waitForTimeout(800);
    await procurementTab(viewer.page).click();
    const viewerView = viewer.page.getByTestId('procurement');
    await viewerView.waitFor({ timeout: 15000 });
    await viewerView.getByRole('button', { name: /Kelola Semen Portland/ }).first().click();
    const viewerModal = viewer.page.getByRole('dialog', { name: /Semen Portland/ });
    await viewerModal.waitFor({ timeout: 8000 });
    const readOnly =
      (await viewerModal.getByRole('button', { name: /Tambah penawaran|Catat pesanan|Catat penerimaan|Simpan satuan/ }).count()) === 0 && /hanya melihat/.test(await viewerView.innerText());
    check('Peninjau proyek: pengadaan hanya dilihat', readOnly);
    check('Peninjau: tanpa galat halaman', viewer.problems.length === 0, viewer.problems.join(' | '));
    await viewer.context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await projectCard(mobile.page, 'Proyek A').getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
    await mobile.page.waitForTimeout(800);
    await mobile.page.evaluate(() => window.scrollTo(0, 0));
    if (await procurementTab(mobile.page).isVisible().catch(() => false)) await procurementTab(mobile.page).click();
    else {
      await mobile.page.getByRole('button', { name: /Modul/ }).first().click();
      await procurementTab(mobile.page).click();
    }
    const mobileView = mobile.page.getByTestId('procurement');
    await mobileView.waitFor({ timeout: 15000 });
    const overflowList = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await mobileView.getByRole('button', { name: /Kelola Semen Portland/ }).last().click();
    await mobile.page.getByRole('dialog', { name: /Semen Portland/ }).waitFor({ timeout: 8000 });
    const overflowModal = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const titleCovered = await mobile.page.evaluate(() => {
      const title = document.getElementById('procurement-modal-title');
      const box = title.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + 12, box.top + box.height / 2);
      return !(hit && (title.contains(hit) || hit.contains(title)));
    });
    check('HP: tab & dialog pengadaan tanpa scroll horizontal, judul terlihat', overflowList <= 1 && overflowModal <= 1 && !titleCovered, `${overflowList}px / ${overflowModal}px / covered=${titleCovered}`);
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
