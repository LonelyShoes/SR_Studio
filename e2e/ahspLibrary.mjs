// Uji browser pustaka AHSP resmi: Pemeriksa RAB mengenali koefisien pustaka lama & memperbaruinya, status kesesuaian
// di editor analisa (resmi → disunting → kembali ke tabel resmi), lencana & rujukan tabel di pemilih AHSP.
// node e2e/ahspLibrary.mjs (setelah build harness) atau `npm run test:e2e -- ahspLibrary`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';
import { analysisSource, computeAnalysis, createAnalysis, findTemplate } from '../src/utils/ahsp.js';
import { AHSP_PREVIOUS } from '../src/data/ahspPrevious.js';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4204'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());

// Analisa yang dibuat perangkat ≤4.22: galian dengan koefisien pustaka lama (mandor 0,025) dan beton seri K.
const oldGalian = createAnalysis({ ...findTemplate('tanah.galian-1m'), components: AHSP_PREVIOUS['tanah.galian-1m'] });
const k225 = createAnalysis(findTemplate('beton.k225'));
const GALIAN = 'Galian lama e2e';
const BETON = 'Beton K-225 e2e';
const flat = (value) => value.replace(/\s+/g, ' ');

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto('http://localhost:4204/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });

  await page.evaluate(
    ({ galian, beton, galianPrice, betonPrice, GALIAN, BETON }) => {
      const srv = globalThis.__SR_E2E__.server;
      const ws = Object.keys(srv.tree.sr_studio_v3)[0];
      const rules = srv.rules;
      srv.rules = null;
      const cats = `sr_studio_v3/${ws}/docs/proj_e2e_a/boq/cats`;
      const ahspItem = (uraian, source, harga, volume) => ({ code: 'AHSP', uraian, satuan: 'm3', harga, hargaDefault: harga, volume, custom: true, order: 90, source });
      srv.apply({
        [`${cats}/tanah_pondasi/items/e2e-galian-lama`]: ahspItem(GALIAN, galian, galianPrice, 10),
        [`${cats}/struktur/items/e2e-k225`]: ahspItem(BETON, beton, betonPrice, 1),
      });
      srv.rules = rules;
    },
    {
      galian: analysisSource(oldGalian),
      beton: analysisSource(k225),
      galianPrice: computeAnalysis(oldGalian).unitPrice,
      betonPrice: computeAnalysis(k225).unitPrice,
      GALIAN,
      BETON,
    }
  );
  const serverGalian = () =>
    page.evaluate(() => Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a.boq.cats.tanah_pondasi.items['e2e-galian-lama']);

  /* -------------------------------------------------------------- Pemeriksa RAB */
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Periksa RAB/ }).click();
  const audit = page.getByRole('dialog', { name: 'Pemeriksa RAB' });
  await audit.waitFor();
  const library = audit.locator('li[data-rule="ahsp-library"]');
  await library.first().waitFor({ timeout: 5000 }).catch(() => {});
  const libraryText = flat(await library.first().innerText().catch(() => ''));
  check(
    'Pemeriksa: koefisien pustaka lama ditandai dengan rujukan tabel resmi',
    (await library.count()) === 1 && /Permen PUPR 8\/2023 · U\.3\.4\.1\.a\.1/.test(libraryText) && /Koef\. Mandor: 0,025 → 0,038/.test(libraryText),
    libraryText.slice(0, 220)
  );
  check('Pemeriksa: dampak ke total (+Rp 24.310 = 2.431 × 10 m³)', /\+Rp\s?24\.310/.test(libraryText), libraryText.slice(-120));
  const legacyText = flat(await audit.locator('li[data-rule="ahsp-legacy"]').first().innerText().catch(() => ''));
  check("Pemeriksa: beton seri K → info padanan resmi f'c 20 MPa", /SNI 7394:2008/.test(legacyText) && /f'c 20 MPa/.test(legacyText), legacyText.slice(0, 200));
  await page.screenshot({ path: path.join(TMP, 'ahsp-library-audit.png') });

  await library.getByRole('button', { name: 'Perbarui ke koefisien resmi' }).click();
  await page.waitForTimeout(1500);
  const saved = await serverGalian();
  const savedAnalysis = JSON.parse(String(saved?.source || 'AHSP:{}').slice(5));
  const mandor = savedAnalysis.comps?.find((c) => c.code === 'L.04.01');
  check('Perbarui → harga Rp 126.731 & mandor 0,038 tersimpan ke cloud', saved?.harga === 126731 && mandor?.koef === 0.038, JSON.stringify({ harga: saved?.harga, mandor: mandor?.koef }));
  check('Temuan pustaka lama hilang setelah diperbarui', (await audit.locator('li[data-rule="ahsp-library"]').count()) === 0);
  await page.keyboard.press('Escape');
  await audit.waitFor({ state: 'detached', timeout: 5000 });

  /* -------------------------------------------------------------- Editor analisa */
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  const row = page.locator('tbody tr').filter({ has: page.locator(`input[value="${GALIAN}"]`) }).first();
  await row.getByRole('button', { name: /Analisa harga/ }).click();
  const editor = page.getByRole('dialog', { name: /Analisa harga satuan/ });
  await editor.waitFor({ timeout: 5000 });
  const statusBar = editor.locator('[data-library-status]');
  const officialText = flat(await statusBar.innerText());
  check(
    'Editor: status "Sesuai tabel resmi" + dasar tabel',
    (await statusBar.getAttribute('data-library-status')) === 'official' && /Sesuai tabel resmi/.test(officialText) && /U\.3\.4\.1\.a\.1/.test(officialText),
    officialText
  );
  const koef = editor.getByLabel('Koefisien Pekerja');
  await koef.click();
  await koef.fill('0,9');
  await page.waitForTimeout(200);
  check('Editor: menyunting koefisien → "Koefisien disunting"', (await statusBar.getAttribute('data-library-status')) === 'edited', await statusBar.getAttribute('data-library-status'));
  await editor.locator('[data-restore-template]').click();
  await page.waitForTimeout(200);
  check(
    'Editor: "Pakai koefisien Permen 8/2023" → kembali resmi (0,75)',
    (await statusBar.getAttribute('data-library-status')) === 'official' && (await koef.inputValue()) === '0,75',
    `${await statusBar.getAttribute('data-library-status')} / ${await koef.inputValue()}`
  );
  await page.screenshot({ path: path.join(TMP, 'ahsp-library-editor.png') });
  await page.keyboard.press('Escape');
  await editor.waitFor({ state: 'detached', timeout: 5000 });

  /* -------------------------------------------------------------- Pemilih AHSP */
  await page.getByRole('button', { name: /Pekerjaan dari AHSP/ }).click();
  const picker = page.getByRole('dialog', { name: /Tambah pekerjaan dari analisa/ });
  await picker.waitFor({ timeout: 5000 });
  await picker.getByLabel('Cari analisa').fill('3.7.4');
  const plester = picker.getByRole('button', { name: /Plesteran 1PC : 4PP/ });
  check('Pemilih: cari lewat kode tabel "3.7.4" → plesteran 1:4 berlencana SE 47/2026', (await plester.count()) === 1 && /SE 47\/2026/.test(await plester.innerText()), await plester.innerText().catch(() => '-'));
  await plester.click();
  const provenance = picker.locator('[data-provenance]');
  const provenanceText = flat(await provenance.innerText());
  check(
    'Pemilih: pratinjau menyebut tabel 3.7.4 & dokumen SE 47/2026',
    (await provenance.getAttribute('data-provenance')) === 'official' && /3\.7\.4/.test(provenanceText) && /47\/SE\/Dk\/2026/.test(provenanceText),
    provenanceText
  );
  await picker.getByLabel('Cari analisa').fill('K-250');
  await picker.getByRole('button', { name: /K-250/ }).click();
  check('Pemilih: seri K ditandai tabel lama', (await provenance.getAttribute('data-provenance')) === 'legacy', await provenance.getAttribute('data-provenance'));
  await provenance.getByRole('button', { name: /Lihat padanan resmi/ }).click();
  const after = flat(await picker.innerText());
  check(
    "Pemilih: 'Lihat padanan resmi' membuka f'c 21 MPa (2.2.1.4.6)",
    (await provenance.getAttribute('data-provenance')) === 'official' && /f'c 21 MPa/.test(after) && /2\.2\.1\.4\.6/.test(after),
    after.slice(0, 200)
  );
  await page.screenshot({ path: path.join(TMP, 'ahsp-library-picker.png') });

  check('Tanpa galat halaman', problems.length === 0, problems.join(' | '));
  await context.close();
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 500));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
