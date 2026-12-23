// Uji browser Laporan Lapangan (4.9.0) memakai harness e2e.
// node e2e/field-reports.mjs (setelah build harness) atau `npm run test:e2e -- field-reports`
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
const root = ROOT;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4191'], { stdio: 'ignore' });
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
  await page.goto(`http://localhost:4191/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const tree = (page) => page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0]);
const reportsTab = (page) => page.getByRole('button', { name: 'Laporan', exact: true }).first();
async function pngFiles(page, count) {
  const files = [];
  for (let i = 0; i < count; i++) {
    const base64 = await page.evaluate((seed) => {
      const canvas = document.createElement('canvas');
      canvas.width = 2400;
      canvas.height = 1800;
      const g = canvas.getContext('2d');
      const gradient = g.createLinearGradient(0, 0, 2400, 1800);
      gradient.addColorStop(0, '#f97316');
      gradient.addColorStop(1, '#0ea5e9');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 2400, 1800);
      for (let k = 0; k < 300; k++) {
        g.fillStyle = `hsl(${(k * 13 + seed * 50) % 360},70%,50%)`;
        g.fillRect((k * 97) % 2400, (k * 61) % 1800, 80, 80);
      }
      return canvas.toDataURL('image/png').split(',')[1];
    }, i);
    files.push({ name: `foto-${i + 1}.png`, mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') });
  }
  return files;
}

try {
  /* ------------------------------------------------------------ Master: laporan harian berfoto */
  const { context, page, problems } = await open('master');
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await card.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  await reportsTab(page).click();
  const view = page.getByTestId('field-reports');
  await view.waitFor({ timeout: 15000 });
  check('Tab Laporan: keadaan kosong & tombol buat laporan', /Belum ada laporan lapangan/.test(await view.innerText()));

  await view.getByRole('button', { name: 'Laporan harian' }).click();
  const editor = page.getByRole('dialog', { name: /Laporan harian baru/ });
  await editor.waitFor({ timeout: 8000 });
  await editor.getByLabel('Cuaca pagi').selectOption('cerah');
  await editor.getByLabel('Cuaca siang').selectOption('hujan');
  await editor.getByLabel('Jumlah tukang').fill('3');
  await editor.getByLabel('Jumlah pekerja').fill('5');
  await editor.getByLabel('Pekerjaan yang dilaksanakan').fill('Pasangan bata lantai 1 as A–C');
  await editor.getByLabel('Kendala & catatan').fill('Hujan deras 13.00–15.00');
  await editor.getByLabel('Pilih foto').setInputFiles(await pngFiles(page, 2));
  await editor.getByRole('img', { name: 'Foto baru' }).nth(1).waitFor({ timeout: 15000 });
  await editor.getByLabel('Keterangan foto').first().fill('Dinding as A');
  check('Editor: total tenaga kerja & foto terkompresi', /total 8 orang/.test(await editor.innerText()) && /KB/.test(await editor.innerText()));
  await editor.getByRole('button', { name: 'Simpan laporan' }).click();
  const detail = page.getByRole('dialog', { name: /Laporan lapangan/ });
  await detail.waitFor({ timeout: 10000 });
  await detail.getByRole('img', { name: 'Dinding as A' }).waitFor({ timeout: 10000 });
  const detailText = (await detail.innerText()).replace(/\s+/g, ' ');
  check('Detail: lembar laporan harian lengkap', /Laporan Harian/i.test(detailText) && detailText.includes('Pasangan bata lantai 1') && /Jumlah 8 org/.test(detailText) && /Hujan/.test(detailText), detailText.slice(0, 160));

  let data = await tree(page);
  const [reportId] = Object.keys(data.fieldReports?.proj_e2e_a || {});
  const saved = data.fieldReports?.proj_e2e_a?.[reportId] || {};
  const photoData = Object.values(data.fieldPhotos?.proj_e2e_a?.[reportId] || {});
  const metas = Object.values(saved.photos || {});
  check(
    'Cloud: laporan + 2 foto JPEG ≤ 1280 px tersimpan terpisah',
    saved.by?.uid === 'e2e-master' && photoData.length === 2 && photoData.every((p) => p.startsWith('data:image/jpeg;base64,') && p.length < 700000) && metas.every((m) => Math.max(m.w, m.h) === 1280),
    JSON.stringify({ by: saved.by, n: photoData.length, sizes: photoData.map((p) => p.length), dims: metas.map((m) => `${m.w}x${m.h}`) })
  );

  // Cetak: lembar tampil, aplikasi tersembunyi.
  await page.emulateMedia({ media: 'print' });
  const printVisible = await detail.locator('article').isVisible();
  const mainHidden = await page.evaluate(() => getComputedStyle(document.querySelector('main')).display === 'none');
  const toolbarHidden = !(await detail.getByRole('button', { name: /Cetak/ }).isVisible());
  await page.emulateMedia({ media: 'screen' });
  check('Cetak: hanya lembar laporan yang tercetak', printVisible && mainHidden && toolbarHidden, JSON.stringify({ printVisible, mainHidden, toolbarHidden }));

  // Ubah: hapus satu foto + ubah uraian.
  await detail.getByRole('button', { name: 'Ubah' }).click();
  const edit = page.getByRole('dialog', { name: /Ubah laporan harian/ });
  await edit.waitFor({ timeout: 8000 });
  await edit.getByLabel('Pekerjaan yang dilaksanakan').fill('Pasangan bata lantai 1 as A–D');
  await edit.getByRole('button', { name: 'Hapus foto' }).nth(1).click();
  await edit.getByRole('button', { name: 'Simpan laporan' }).click();
  await detail.waitFor({ timeout: 10000 });
  await page.waitForTimeout(500);
  data = await tree(page);
  check(
    'Ubah: uraian diperbarui, foto yang dihapus ikut terbuang dari cloud',
    data.fieldReports.proj_e2e_a[reportId].work === 'Pasangan bata lantai 1 as A–D' && Object.keys(data.fieldPhotos.proj_e2e_a[reportId]).length === 1 && Object.keys(data.fieldReports.proj_e2e_a[reportId].photos).length === 1
  );
  await detail.getByRole('button', { name: 'Tutup laporan' }).click();

  /* ------------------------------------------------------------ Laporan mingguan + opname → Kurva S */
  await view.getByRole('button', { name: /Laporan mingguan \+ opname/ }).click();
  const weekly = page.getByRole('dialog', { name: /Laporan mingguan baru/ });
  await weekly.waitFor({ timeout: 8000 });
  await weekly.getByLabel('Minggu pelaksanaan').selectOption('2');
  await weekly.getByLabel('Opname Pekerjaan Persiapan').fill('60');
  await weekly.getByLabel('Pekerjaan yang dilaksanakan').fill('Rekap minggu 2');
  await weekly.getByRole('button', { name: 'Simpan laporan' }).click();
  await detail.waitFor({ timeout: 10000 });
  const weeklyText = (await detail.innerText()).replace(/\s+/g, ' ');
  check('Laporan mingguan: tabel opname & total tertimbang', /Opname progres minggu ke-2/i.test(weeklyText) && /Progres total tertimbang/i.test(weeklyText) && /60%/.test(weeklyText), weeklyText.slice(0, 200));
  await detail.getByRole('button', { name: 'Terapkan opname ke Kurva S' }).click();
  await detail.getByRole('button', { name: 'Opname sudah di Kurva S' }).waitFor({ timeout: 5000 });
  await page.waitForTimeout(2000);
  data = await tree(page);
  check('Opname diterapkan ke progres Kurva S minggu 2', data.docs.proj_e2e_a.calc?.sr_calc_sched_prog_w2 === '{"persiapan":60}', JSON.stringify(data.docs.proj_e2e_a.calc || {}));
  await detail.getByRole('button', { name: 'Tutup laporan' }).click();
  const listText = (await view.innerText()).replace(/\s+/g, ' ');
  check('Daftar: 2 laporan, statistik foto & opname terakhir', /1 harian · 1 mingguan/.test(listText) && /Mg 2 ·/.test(listText) && /1 foto/.test(listText), listText.slice(0, 300));

  // Opname Tim Lapangan (minggu 3) yang belum diterapkan tampil di Kurva S.
  await page.evaluate(() => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const rules = srv.rules;
    srv.rules = null;
    srv.apply({
      [`sr_studio_v3/${ws}/fieldReports/proj_e2e_a/lap_mandor_1`]: {
        date: '2026-12-15',
        type: 'mingguan',
        week: 3,
        opname: { persiapan: 85 },
        workforce: { tukang: 2 },
        by: { uid: 'e2e-field', name: 'Pak Mandor' },
        createdAt: 1765800000000,
        updatedAt: 1765800000000,
      },
    });
    srv.rules = rules;
  });
  await page.getByRole('button', { name: /Kurva S/ }).first().click();
  const section = page.getByRole('region', { name: 'Kurva S lanjutan' });
  await section.waitFor({ timeout: 15000 });
  await section.getByLabel('Minggu laporan').selectOption('3');
  const banner = section.getByRole('status').filter({ hasText: 'Opname lapangan minggu ke-3' });
  check('Kurva S: opname Tim Lapangan menunggu diterapkan', (await banner.count()) === 1 && /Pak Mandor/.test(await banner.innerText()));
  await banner.getByRole('button', { name: 'Terapkan opname' }).click();
  await page.waitForTimeout(300);
  check('Kurva S: opname diterapkan dari banner', /sudah tercatat di progres/.test(await banner.innerText()) && (await section.getByLabel(/Progres aktual Pekerjaan Persiapan minggu 3/).inputValue()) === '85');

  // Hapus laporan harian (beserta fotonya).
  await reportsTab(page).click();
  await view.getByRole('button', { name: /Buka laporan harian/ }).click();
  await detail.getByRole('button', { name: 'Hapus' }).click();
  await acceptConfirm(page);
  await page.waitForTimeout(600);
  data = await tree(page);
  check('Hapus: laporan & foto terbuang', !data.fieldReports.proj_e2e_a[reportId] && !data.fieldPhotos?.proj_e2e_a?.[reportId]);
  check('Log aktivitas mencatat laporan', JSON.stringify(data.activity || {}).includes('report.create') && JSON.stringify(data.activity || {}).includes('report.delete'));
  // Master menetapkan Tim Lapangan per proyek.
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  const cardB = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek B' }) });
  await cardB.getByRole('button', { name: 'Akses proyek' }).click();
  const accessDialog = page.getByRole('dialog', { name: /Akses proyek/ });
  await accessDialog.getByLabel(/Akses Vina/).selectOption('lapangan');
  await page.waitForTimeout(500);
  data = await tree(page);
  check('Master: menetapkan Tim Lapangan per proyek', data.projectAccess?.proj_e2e_b?.['e2e-viewer'] === 'lapangan' && /di proyek ini: Tim Lapangan/.test(await accessDialog.innerText()));
  await accessDialog.getByRole('button', { name: 'Tutup' }).click();
  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Tim Lapangan */
  {
    const field = await open('lapangan');
    const cardA = field.page.locator('article').filter({ has: field.page.getByRole('heading', { name: 'Proyek A' }) });
    const badge = await cardA.getByText('Tim Lapangan').count();
    await cardA.getByRole('button', { name: /Buka & Kirim Laporan/ }).click();
    const fieldView = field.page.getByTestId('field-reports');
    await fieldView.waitFor({ timeout: 15000 });
    check('Tim Lapangan: lencana & langsung ke tab Laporan', badge > 0);
    await fieldView.getByRole('button', { name: 'Laporan harian' }).click();
    const fieldEditor = field.page.getByRole('dialog', { name: /Laporan harian baru/ });
    await fieldEditor.getByLabel('Pekerjaan yang dilaksanakan').fill('Galian pondasi 12 m');
    await fieldEditor.getByLabel('Pilih foto').setInputFiles(await pngFiles(field.page, 1));
    await fieldEditor.getByRole('img', { name: 'Foto baru' }).waitFor({ timeout: 15000 });
    await fieldEditor.getByRole('button', { name: 'Simpan laporan' }).click();
    const fieldDetail = field.page.getByRole('dialog', { name: /Laporan lapangan/ });
    await fieldDetail.waitFor({ timeout: 10000 });
    const ownButtons = (await fieldDetail.getByRole('button', { name: 'Ubah' }).count()) === 1;
    const noApply = (await fieldDetail.getByRole('button', { name: /Terapkan opname/ }).count()) === 0;
    check('Tim Lapangan: membuat laporan berfoto & boleh mengubah miliknya', ownButtons && noApply);
    await fieldDetail.getByRole('button', { name: 'Tutup laporan' }).click();

    // Tab BoQ terkunci untuk Tim Lapangan.
    await field.page.getByRole('button', { name: /BoQ \/ RAB/ }).first().click();
    await field.page.waitForTimeout(400);
    check('Tim Lapangan: tab BoQ terkunci', (await fieldView.count()) === 1);

    // Proyek B: hanya melihat.
    await field.page.getByRole('button', { name: /Library RAB/ }).first().click();
    const cardB = field.page.locator('article').filter({ has: field.page.getByRole('heading', { name: 'Proyek B' }) });
    await cardB.getByRole('button', { name: /Buka untuk Ditinjau/ }).click();
    await field.page.waitForTimeout(800);
    await reportsTab(field.page).click();
    await fieldView.waitFor({ timeout: 10000 });
    const viewOnly = (await fieldView.getByRole('button', { name: 'Laporan harian' }).count()) === 0 && /hanya melihat/.test(await fieldView.innerText());
    check('Tim Lapangan di proyek lain: hanya melihat', viewOnly);
    check('Tim Lapangan: tanpa galat halaman', field.problems.length === 0, field.problems.join(' | '));
    await field.context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    const cardA = mobile.page.locator('article').filter({ has: mobile.page.getByRole('heading', { name: 'Proyek A' }) });
    await cardA.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
    await mobile.page.waitForTimeout(800);
    await mobile.page.evaluate(() => window.scrollTo(0, 0));
    const menu = mobile.page.getByRole('button', { name: /menu/i }).first();
    if (await reportsTab(mobile.page).isVisible().catch(() => false)) await reportsTab(mobile.page).click();
    else {
      await menu.click();
      await reportsTab(mobile.page).click();
    }
    const mobileView = mobile.page.getByTestId('field-reports');
    await mobileView.waitFor({ timeout: 15000 });
    await mobileView.getByRole('button', { name: 'Laporan harian' }).click();
    await mobile.page.getByRole('dialog', { name: /Laporan harian baru/ }).waitFor({ timeout: 8000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const titleCovered = await mobile.page.evaluate(() => {
      const title = document.getElementById('field-report-editor-title');
      const box = title.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + 12, box.top + box.height / 2);
      return !(hit && (title.contains(hit) || hit.contains(title)));
    });
    check('HP: judul form tidak tertutup bilah navigasi', !titleCovered);
    check('HP: tab Laporan & form tanpa scroll horizontal', overflow <= 1, `${overflow}px`);
    const cameraButton = await mobile.page.getByRole('button', { name: 'Kamera' }).isVisible();
    check('HP: tombol kamera tersedia', cameraButton);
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
