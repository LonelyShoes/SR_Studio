// Uji browser undo/redo + riwayat perubahan per item (4.3.0) memakai harness e2e.
// node e2e/undo-history.mjs (setelah build harness) atau `npm run test:e2e -- undo-history`
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';
import { acceptConfirm } from './lib/confirm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = ROOT;
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4182'], { stdio: 'ignore' });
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
  await page.goto(`http://localhost:4182/?as=${as}`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Library RAB/ }).first().waitFor({ timeout: 20000 });
  return { context, page, problems };
}

/** Buka Proyek A di tab BoQ dan tampilkan semua kategori. */
async function openProjectA(page) {
  await page.getByRole('button', { name: /Library RAB/ }).first().click();
  await page.getByRole('heading', { name: 'Proyek A' }).waitFor({ timeout: 15000 });
  const card = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek A' }) });
  await card.getByRole('button', { name: /Buka & Revisi di BoQ/ }).click();
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Buka Semua' }).click();
}

const row = (page, code) => page.locator('tbody tr').filter({ hasText: code }).first();
const volumeInput = (page, code) => row(page, code).locator('input[type=number]').last();
const serverDoc = (page) =>
  page.evaluate(() => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    return { boq: ws.docs.proj_e2e_a.boq, history: ws.itemHistory?.proj_e2e_a || {} };
  });
const serverVolume = async (page, itemKey) => {
  const { boq } = await serverDoc(page);
  return Object.values(boq.cats).find((cat) => cat.items?.[itemKey])?.items[itemKey].volume ?? 0;
};
/** Tulisan "pengguna lain" langsung ke server (melewati aturan, seperti data yang tiba dari perangkat lain). */
const remoteApply = (page, patch) =>
  page.evaluate((relative) => {
    const srv = globalThis.__SR_E2E__.server;
    const ws = Object.keys(srv.tree.sr_studio_v3)[0];
    const absolute = {};
    for (const [key, value] of Object.entries(relative)) absolute[`sr_studio_v3/${ws}/${key}`] = value;
    const rules = srv.rules;
    srv.rules = null;
    try {
      srv.apply(absolute);
    } finally {
      srv.rules = rules;
    }
  }, patch);
const bodyText = async (page) => (await page.locator('body').innerText()).replace(/\s+/g, ' ');

try {
  /* ------------------------------------------------------------ Master: undo / redo */
  {
    const { context, page, problems } = await open('master');
    await openProjectA(page);
    const vol = volumeInput(page, 'L.01.01'); // Pekerja (persiapan-0), awal 3
    check('Awal: volume Pekerja = 3', (await vol.inputValue()) === '3');
    check('Tombol undo nonaktif sebelum ada edit', await page.getByRole('button', { name: /^Batalkan/ }).isDisabled());

    await vol.fill('8');
    await page.waitForTimeout(2000);
    check('Edit tersimpan ke server', (await serverVolume(page, 'persiapan-0')) === 8);
    const undoBtn = page.getByRole('button', { name: /^Batalkan/ });
    check('Label undo menyebut item', /Volume "Pekerja"/.test((await undoBtn.getAttribute('aria-label')) || ''), await undoBtn.getAttribute('aria-label'));

    await undoBtn.click();
    await page.waitForTimeout(2000);
    check('Undo (tombol): volume kembali 3 di layar', (await vol.inputValue()) === '3');
    check('Undo ikut tersinkron ke server', (await serverVolume(page, 'persiapan-0')) === 3);

    await page.locator('body').click({ position: { x: 5, y: 300 } });
    await page.keyboard.press('Control+y');
    await page.waitForTimeout(300);
    check('Redo (Ctrl+Y): volume 8', (await vol.inputValue()) === '8');

    await vol.click();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    check('Undo (Ctrl+Z saat fokus di kolom volume): volume 3', (await vol.inputValue()) === '3');

    // Kolom pencarian memakai undo bawaan (tidak membatalkan RAB).
    const search = page.getByPlaceholder(/Cari item di seluruh kategori/);
    await page.keyboard.press('Control+y'); // kembali 8 dulu
    await page.waitForTimeout(200);
    await search.fill('semen');
    await search.press('Control+z');
    await page.waitForTimeout(300);
    await search.fill('');
    await page.waitForTimeout(300);
    check('Volume tetap 8 setelah Ctrl+Z di pencarian', (await volumeInput(page, 'L.01.01').inputValue()) === '8');

    // Kolom di dalam overlay modal (fixed inset-0) memakai undo bawaan, tidak membatalkan RAB.
    await page.evaluate(() =>
      document.body.insertAdjacentHTML('beforeend', '<div class="fixed inset-0" id="fake-modal" style="pointer-events:none"><input id="fake-input"></div>')
    );
    await page.locator('#fake-input').focus();
    await page.keyboard.type('abc');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    check('Ctrl+Z di kolom modal tidak membatalkan RAB', (await volumeInput(page, 'L.01.01').inputValue()) === '8');
    await page.evaluate(() => document.getElementById('fake-modal').remove());

    // Konflik: pengguna lain mengubah field yang sama → undo tidak menimpanya.
    await page.waitForTimeout(1800);
    const catKey = 'persiapan';
    await remoteApply(page, { [`docs/proj_e2e_a/boq/cats/${catKey}/items/persiapan-0/volume`]: 20 });
    await page.waitForTimeout(800);
    check('Perubahan pengguna lain tampil (20)', (await volumeInput(page, 'L.01.01').inputValue()) === '20');
    await page.getByRole('button', { name: /^Batalkan/ }).click();
    await page.waitForTimeout(600);
    check('Undo melewati field yang sudah diubah orang lain', (await volumeInput(page, 'L.01.01').inputValue()) === '20');
    check('Toast menjelaskan alasan dilewati', /sudah diubah pengguna lain/.test(await bodyText(page)));

    /* ---------------------------------------------------------- Riwayat per item */
    await page.waitForTimeout(2500);
    const { history } = await serverDoc(page);
    const mine = Object.values(history).filter((entry) => entry.ref === 'item:persiapan-0');
    check('Riwayat cloud mencatat edit Master pada Pekerja', mine.length === 1 && mine[0].by.name === 'Rafi (Master)', JSON.stringify(mine[0]?.changes));

    // Entri dari "Edi" untuk Kepala Tukang (persiapan-1) + nilai dokumennya.
    await remoteApply(page, {
      'docs/proj_e2e_a/boq/cats/persiapan/items/persiapan-1/volume': 6,
      'itemHistory/proj_e2e_a/-Zedi000001': {
        at: Date.now() - 60 * 60 * 1000,
        by: { uid: 'e2e-editor', id: 'dev-edi', name: 'Edi (Editor)' },
        ref: 'item:persiapan-1',
        kind: 'item',
        op: 'update',
        label: 'Kepala Tukang',
        catId: 'persiapan',
        catName: 'Pekerjaan Persiapan',
        itemKey: 'persiapan-1',
        changes: { volume: { from: 0, to: 6 } },
      },
    });
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Riwayat perubahan Kepala Tukang' }).first().click();
    const dialog = page.getByRole('dialog', { name: /Riwayat item/ });
    await dialog.waitFor({ timeout: 5000 });
    await dialog.getByText('Edi (Editor)').waitFor({ timeout: 5000 });
    const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ');
    check('Riwayat item: menampilkan pengubah & nilai dari → ke', /Edi \(Editor\)/.test(dialogText) && /Volume: 0 → 6/.test(dialogText), dialogText.slice(0, 200));
    await page.screenshot({ path: path.join(TMP, 'history-item.png') });

    await dialog.getByRole('button', { name: 'Kembalikan nilai sebelumnya' }).first().click();
    await acceptConfirm(page);
    await page.waitForTimeout(400);
    await dialog.getByRole('button', { name: 'Tutup' }).click();
    check('Kembalikan: volume Kepala Tukang 6 → 0', (await volumeInput(page, 'L.03.01').inputValue()) === '');
    await page.waitForTimeout(2200);
    check('Kembalikan tersinkron ke server', (await serverVolume(page, 'persiapan-1')) === 0);
    const after = Object.values((await serverDoc(page)).history).filter((entry) => entry.ref === 'item:persiapan-1');
    check('Pengembalian tercatat sebagai entri baru oleh Master', after.some((entry) => entry.by.name === 'Rafi (Master)' && entry.changes.volume.to === 0));

    await page.locator('body').click({ position: { x: 5, y: 300 } });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(400);
    check('Pengembalian bisa di-undo (kembali 6)', (await volumeInput(page, 'L.03.01').inputValue()) === '6');

    // Riwayat seluruh proyek.
    await page.getByRole('button', { name: 'Riwayat perubahan proyek' }).click();
    const docDialog = page.getByRole('dialog', { name: /Riwayat perubahan/ });
    await docDialog.waitFor({ timeout: 5000 });
    await docDialog.getByText('Edi (Editor)').first().waitFor({ timeout: 5000 });
    const docText = (await docDialog.innerText()).replace(/\s+/g, ' ');
    check('Riwayat proyek: memuat entri Master & Edi', /Rafi \(Master\)/.test(docText) && /Edi \(Editor\)/.test(docText));
    await docDialog.getByRole('button', { name: 'Kategori' }).click();
    check('Filter Kategori: kosong', /Belum ada perubahan tercatat/.test((await docDialog.innerText()).replace(/\s+/g, ' ')));
    await page.screenshot({ path: path.join(TMP, 'history-doc.png') });
    await docDialog.getByRole('button', { name: 'Tutup' }).click();

    check('Master: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  /* ------------------------------------------------------------ Editor: aturan mengizinkan entri milik sendiri */
  {
    const { context, page, problems } = await open('editor');
    await openProjectA(page);
    await volumeInput(page, 'L.04.01').fill('2'); // Mandor
    await page.waitForTimeout(2500);
    const entries = Object.values((await serverDoc(page)).history).filter((entry) => entry.ref === 'item:persiapan-2');
    check('Editor: riwayat tercatat atas nama Edi (diizinkan aturan)', entries.length === 1 && entries[0].by.uid === 'e2e-editor');
    check('Editor: tidak ada penolakan server', !/ditolak server/.test(await bodyText(page)));
    check('Editor: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  /* ------------------------------------------------------------ Peninjau: riwayat dari Library (hanya-baca) */
  {
    const { context, page, problems } = await open('viewer');
    await remoteApply(page, {
      'itemHistory/proj_e2e_b/-Zedi000002': {
        at: Date.now() - 5 * 60 * 1000,
        by: { uid: 'e2e-editor', id: 'dev-edi', name: 'Edi (Editor)' },
        ref: 'item:persiapan-0',
        kind: 'item',
        op: 'update',
        label: 'Pekerja',
        catId: 'persiapan',
        catName: 'Pekerjaan Persiapan',
        itemKey: 'persiapan-0',
        changes: { volume: { from: 2, to: 5 } },
      },
    });
    await page.getByRole('button', { name: /Library RAB/ }).first().click();
    await page.getByRole('heading', { name: 'Proyek B' }).waitFor({ timeout: 15000 });
    const cardB = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Proyek B' }) });
    await cardB.getByRole('button', { name: 'Riwayat versi' }).click();
    await page.getByRole('button', { name: /Riwayat perubahan item/ }).click();
    const dlg = page.getByRole('dialog', { name: /Riwayat perubahan/ });
    await dlg.getByText('Edi (Editor)').waitFor({ timeout: 8000 });
    const text = (await dlg.innerText()).replace(/\s+/g, ' ');
    check('Peninjau: riwayat proyek terbaca dari Library', /Volume: 2 → 5/.test(text), text.slice(0, 160));
    check('Peninjau: tampilan hanya-baca (tanpa tombol kembalikan)', /hanya-baca/.test(text) && (await dlg.getByRole('button', { name: /Kembalikan|Pulihkan/ }).count()) === 0);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(TMP, 'history-viewer.png') });
    await page.keyboard.press('Escape');
    check('Peninjau: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
  }

  /* ------------------------------------------------------------ HP */
  {
    const { context, page, problems } = await open('master', { width: 390, height: 844 });
    await openProjectA(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check('HP: BoQ tanpa scroll horizontal halaman', overflow <= 1, `${overflow}px`);
    const box = await page.getByRole('button', { name: /^Batalkan/ }).boundingBox();
    check('HP: tombol undo terlihat di bilah bawah', Boolean(box) && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
    await page.screenshot({ path: path.join(TMP, 'history-mobile.png') });
    check('HP: tanpa galat halaman', problems.length === 0, problems.join(' | '));
    await context.close();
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
