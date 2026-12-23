// Uji browser Kurva S lanjutan (4.8.0) memakai harness e2e.
// node e2e/schedule-advanced.mjs (setelah build harness) atau `npm run test:e2e -- schedule-advanced`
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
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4190'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const pctText = (value) => `${value.toFixed(2).replace('.', ',')}%`;

async function open(as, viewport = { width: 1366, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(`http://localhost:4190/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  return { context, page, problems };
}
const calcDoc = (page, docId) => page.evaluate((id) => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs[id]?.calc || {}, docId);

try {
  const { context, page, problems } = await open('master');
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await card.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  // Dua pekerjaan berbiaya: Persiapan 3 × 145.000 dan Tanah & Pondasi 4 × 160.000.
  await page.locator('tbody tr').filter({ hasText: 'L.02.03' }).first().locator('input[type=number]').last().fill('4');
  await page.waitForTimeout(1500);
  const weightA = (435000 / 1075000) * 100;

  await page.getByRole('button', { name: /Kurva S/ }).first().click();
  const section = page.getByRole('region', { name: 'Kurva S lanjutan' });
  await section.waitFor({ timeout: 15000 });
  await section.getByLabel('Minggu laporan').selectOption('2');
  await section.getByLabel(/Progres aktual Pekerjaan Persiapan minggu 2/).fill('50');
  await page.waitForTimeout(400);
  const progressText = (await section.innerText()).replace(/\s+/g, ' ');
  const expectedTotal = (weightA * 50) / 100;
  check('Progres total tertimbang dihitung dari laporan per pekerjaan', progressText.includes(`Total tertimbang 100% `) && progressText.includes(pctText(expectedTotal)), progressText.slice(-200));
  await page.waitForTimeout(2000);
  const calc = await calcDoc(page, 'proj_e2e_a');
  check('Laporan tersimpan ke cloud per minggu (kunci isian proyek)', calc.sr_calc_sched_prog_w2 === '{"persiapan":50}', JSON.stringify(calc).slice(0, 200));
  const label = page.getByText('Realisasi Mingguan (dari progres per pekerjaan)', { exact: false });
  check('Tabel jadwal memakai progres per pekerjaan (input mingguan lama terkunci)', (await label.count()) === 1);

  // Grafik: mulai 0%, garis rencana tidak pernah turun, dan titik minggu terbaca lewat papan tik.
  const curve = await page.locator('[data-curve="plan"]').evaluate((path) => {
    const total = path.getTotalLength();
    const points = Array.from({ length: 201 }, (_, i) => path.getPointAtLength((total * i) / 200));
    const slopes = points.slice(1).map((point, i) => (points[i].y - point.y) / Math.max(1e-6, point.x - points[i].x));
    return { rising: points.every((point, i) => i === 0 || point.y <= points[i - 1].y + 0.05), flat: slopes.filter((slope) => slope < 0.02).length };
  });
  check('Kurva rencana selalu naik tanpa anak tangga', curve.rising && curve.flat === 0, JSON.stringify(curve));
  await page.getByRole('group', { name: /Grafik Kurva S/ }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const tip = (await page.getByTestId('s-curve-tooltip').innerText()).replace(/\s+/g, ' ');
  check('Grafik: rincian minggu ke-2 lewat papan tik', /Minggu ke-2/.test(tip) && tip.includes(pctText(expectedTotal)), tip);
  check('Penanda termin mengikuti pengaturan termin', (await page.locator('[data-term-week]').count()) >= 1 && /Termin IV/.test(await page.getByTestId('s-curve').innerHTML()));

  // Laporan minggu 3 tanpa isi → dibawa maju dari minggu 2 (placeholder).
  await section.getByLabel('Minggu laporan').selectOption('3');
  const placeholder = await section.getByLabel(/Progres aktual Pekerjaan Persiapan minggu 3/).getAttribute('placeholder');
  check('Minggu tanpa laporan memakai laporan terakhir', placeholder === '50', placeholder);

  // Biaya aktual & nilai hasil.
  await section.getByRole('tab', { name: /Biaya aktual vs rencana/ }).click();
  await section.getByLabel('Biaya aktual minggu 2').fill('300000');
  await page.waitForTimeout(400);
  const costText = (await section.innerText()).replace(/\s+/g, ' ');
  check('Biaya aktual: kartu SPI/CPI & biaya kumulatif tampil', /SPI \(jadwal\)/i.test(costText) && /CPI \(biaya\)/i.test(costText) && costText.includes('Rp 300.000'), costText.slice(0, 220));

  // Termin & arus kas.
  await section.getByRole('tab', { name: /Termin & arus kas/ }).click();
  await section.getByLabel('Uang muka dalam persen').fill('10');
  await page.waitForTimeout(400);
  const termsText = (await section.innerText()).replace(/\s+/g, ' ');
  check('Termin: uang muka, 4 termin bawaan, retensi & arus kas', /Uang muka/.test(termsText) && (await section.getByLabel('Nama termin').nth(3).inputValue()) === 'Termin IV' && /Pengembalian retensi/.test(termsText) && /kebutuhan modal kerja puncak/.test(termsText), termsText.slice(0, 200));
  await page.screenshot({ path: path.join(TMP, 'schedule-advanced.png'), fullPage: false });
  await page.waitForTimeout(1800);
  check('Pengaturan termin tersimpan', JSON.parse((await calcDoc(page, 'proj_e2e_a')).sr_calc_sched_terms || '{}').advance === 10);

  // Cetak jadwal memakai progres yang sama.
  await page.getByRole('button', { name: /Cetak Jadwal/ }).first().click();
  await page.getByRole('dialog', { name: 'Pratinjau dokumen jadwal' }).waitFor({ timeout: 8000 });
  const printed = page.getByRole('dialog', { name: 'Pratinjau dokumen jadwal' });
  if (await printed.count()) {
    const printedText = (await printed.innerText()).replace(/\s+/g, ' ');
    check('Cetak jadwal memuat progres dari laporan per pekerjaan', printedText.includes(expectedTotal.toFixed(2).replace('.', ',')), printedText.slice(0, 120));
    await page.keyboard.press('Escape');
  } else {
    check('Cetak jadwal memuat progres dari laporan per pekerjaan', false, 'tombol cetak tidak ditemukan');
  }

  check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();

  /* ------------------------------------------------------------ Peninjau: hanya melihat */
  {
    const viewer = await open('viewer');
    const cardB = viewer.page.locator('article').filter({ has: viewer.page.getByRole('heading', { name: 'Proyek B' }) });
    await cardB.getByRole('button', { name: /Buka untuk Ditinjau/ }).click();
    await viewer.page.getByText(/dibuka untuk ditinjau/).waitFor({ timeout: 10000 });
    await viewer.page.getByRole('button', { name: /Kurva S/ }).first().click();
    const sectionB = viewer.page.getByRole('region', { name: 'Kurva S lanjutan' });
    await sectionB.waitFor({ timeout: 15000 });
    const disabled = await sectionB.getByLabel(/Progres aktual .* minggu/).first().isDisabled();
    check('Peninjau: isian Kurva S lanjutan terkunci', disabled && /Hanya melihat/.test(await sectionB.innerText()));
    check('Peninjau: tanpa galat halaman', viewer.problems.length === 0, viewer.problems.join(' | '));
    await viewer.context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const mobile = await open('master', { width: 390, height: 844 });
    await mobile.page.getByRole('button', { name: /Kurva S/ }).first().click();
    await mobile.page.getByRole('region', { name: 'Kurva S lanjutan' }).waitFor({ timeout: 15000 });
    const overflow = await mobile.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: halaman Kurva S tanpa scroll horizontal', overflow <= 1, `${overflow}px`);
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
