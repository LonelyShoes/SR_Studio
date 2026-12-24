// Uji browser item RAB yang mengikuti denah: jadwal kusen dari denah, kiriman dari semua kalkulator berdenah, penanda "denah
// berubah", perbandingan volume, penerapan, urungkan, abaikan, serta sentuhan di HP.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleWallDxf } from '../src/utils/calc/dxfSample.js';
import { ACTION_TIMEOUT, HARNESS_DIR, ROOT, TMP, launchOptions } from './lib/env.mjs';

process.on('uncaughtException', (error) => {
  if (error?.name !== 'TargetClosedError') throw error;
});

const here = path.dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp-sinkron.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4213'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));
const sample = path.join(TMP, 'contoh-sinkron.dxf');
writeFileSync(sample, sampleWallDxf());

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch({ ...launchOptions(), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];
const shot = async (page, name) => {
  if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) });
};

try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(ACTION_TIMEOUT);
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/PERMISSION_DENIED/.test(message.text())) problems.push(message.text().slice(0, 200));
  });
  await page.goto('http://localhost:4213/?as=master#/proyek/proj_e2e_a/rab', { waitUntil: 'load' });
  await page.getByRole('button', { name: /^Batalkan/ }).waitFor({ timeout: 20000 });

  const openTab = async (slug) => {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, `#/proyek/proj_e2e_a/${slug}`);
    await page.locator('main').first().waitFor();
    await page.waitForTimeout(400);
  };
  /** Item RAB berjejak di server uji. */
  const items = () => page.evaluate(() => {
    const { boq } = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0].docs.proj_e2e_a;
    return Object.values(boq.cats || {}).flatMap((cat) => Object.values(cat.items || {})).filter((item) => item.trace).map((item) => ({ uraian: item.uraian, satuan: item.satuan, volume: item.volume, trace: item.trace, calc: Object.keys(item.trace).map((id) => boq.traces?.[id]?.calc).join() }));
  });
  const until = async (test, ms = 15000) => {
    const end = Date.now() + ms;
    for (;;) {
      const now = await items();
      if (test(now) || Date.now() > end) return now;
      await page.waitForTimeout(200);
    }
  };
  /** Menekan tombol kirim lalu langsung menerapkannya ke RAB. */
  const send = async () => {
    const before = (await items()).length;
    await page.locator('main').getByRole('button', { name: /^Kirim.*BoQ/ }).last().click();
    const dialog = page.getByRole('dialog', { name: 'Kirim ke BoQ' });
    const labels = await dialog.locator('p.font-semibold').allInnerTexts();
    await dialog.getByRole('button', { name: 'Terapkan & Buka BoQ' }).click();
    const now = await until((list) => list.length > before);
    return { labels, now };
  };
  const usePlan = async (selector) => {
    if (!(await page.locator(selector).count())) await page.locator('main').getByRole('button', { name: 'Denah atau CAD' }).first().click();
    await page.locator(selector).first().waitFor();
  };
  const svg = page.locator('[data-plan-2d]');
  const tap = async (x, y) => {
    await svg.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const box = await svg.boundingBox();
    const v = JSON.parse(await svg.getAttribute('data-view'));
    await page.mouse.click(box.x + v.w / 2 + (x - v.x) * v.s, box.y + v.h / 2 - (y - v.y) * v.s);
  };
  const tool = (selector, name) => page.locator(selector).getByRole('toolbar').getByRole('button', { name, exact: true }).click();

  /* ------------------------------------------------------------ kusen dari denah */
  await openTab('dinding');
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await page.locator('main').getByRole('button', { name: 'Impor DXF' }).first().click();
  const dxf = page.getByRole('dialog', { name: 'Impor gambar CAD' });
  await dxf.locator('input[type=file]').setInputFiles(sample);
  await dxf.locator('[data-plan]').first().waitFor();
  await dxf.getByRole('button', { name: 'Masukkan ke denah' }).click();
  await dxf.waitFor({ state: 'hidden' });
  const sentWall = await send();
  check('Dinding terkirim', sentWall.now.length === 4, sentWall.labels.join(' | '));
  check('Belum ada penanda sebelum denah berubah', (await page.locator('[data-plan-sync]').count()) === 0);

  await openTab('pintu-jendela');
  await page.locator('[data-wall-plan]').waitFor();
  const table = page.locator('main table').first();
  const doors = (await table.locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  const codes = await table.locator('tbody tr td:first-child').allInnerTexts();
  check('Jadwal kusen terisi dari denah', codes.includes('P1') && codes.includes('J1') && doors.some((t) => /Pintu \d,\d\d × 2,10 m/.test(t)), doors.join(' | '));
  const sizes = () => table.locator('tbody tr').evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll('input[type=number]')].map((input) => `${input.value}${input.readOnly ? '' : '*'}`).join(' ')));
  check('Ukuran dan jumlah hanya bisa diubah di denah, kaca bisa diisi', (await sizes()).every((row) => /^[\d.]+ [\d.]+ \d+ [\d.]+\*$/.test(row)), (await sizes()).join(' | '));
  const recap = page.locator('main').getByText('Total Daun Pintu:').locator('xpath=..');
  const leaves = await recap.innerText();
  await table.getByLabel('Jumlah daun P1').selectOption('3');
  check('Jumlah daun mengubah rekap', (await recap.innerText()) !== leaves, `${leaves} → ${await recap.innerText()}`.replace(/\s+/g, ' '));
  await table.getByLabel('Jumlah daun P1').selectOption('1');
  await table.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  await shot(page, 'sinkron-kusen');
  await page.getByRole('button', { name: 'Ketik jadwal' }).click();
  check('Jadwal ketikan tetap tersedia', (await table.getByText('P1 — Pintu Utama Double').count()) === 1);
  await page.getByRole('button', { name: 'Denah atau CAD' }).click();
  await send();

  /* ------------------------------------------------------------ kiriman kalkulator lain */
  await openTab('lantai');
  await usePlan('[data-room-plan]');
  await send();
  await openTab('plafon');
  await usePlan('[data-room-plan]');
  await send();

  await openTab('pondasi');
  await usePlan('[data-line-plan]');
  const main = page.locator('main');
  for (const [k, value] of ['0.3', '0.6', '0.7'].entries()) await main.locator('form input[type=number], [data-line-plan] ~ * input[type=number]').nth(k).fill(value).catch(() => {});
  const stone = await main.locator('input[type=number]').evaluateAll((nodes) => nodes.map((n) => n.placeholder));
  const width = main.getByLabel(/Lebar Atas/i).or(main.locator('label:has-text("Lebar Atas") + div input, label:has-text("Lebar Atas") + input')).first();
  if (await width.count()) {
    for (const [label, value] of [['Lebar Atas', '0.3'], ['Lebar Bawah', '0.6'], ['Tinggi', '0.7']]) await main.locator(`label:has-text("${label}")`).first().locator('xpath=..').locator('input').first().fill(value);
  }
  const stoneSent = await send();
  check('Pondasi terkirim', stoneSent.now.some((i) => i.calc === 'foundation'), `${stoneSent.labels.join(' | ')} [${stone.length}]`);

  await openTab('beton');
  await page.getByRole('button', { name: 'Kolom Struktur' }).click();
  await usePlan('[data-column-plan]');
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  await page.getByRole('button', { name: /Sloof Dasar/ }).click();
  await usePlan('[data-line-plan=sloof]');
  await page.getByPlaceholder('mis. 15').first().fill('15');
  await page.getByPlaceholder('mis. 20').first().fill('20');
  await page.getByRole('button', { name: 'Tambahkan ke Daftar Elemen' }).click();
  const cast = await send();
  check('Kolom dan sloof terkirim', /Kolom/.test(cast.labels.join()) && /Sloof/.test(cast.labels.join()), cast.labels.join(' | '));

  await openTab('besi');
  await page.locator('form select').first().selectOption('kolom');
  await usePlan('[data-column-plan]');
  await page.locator('main form button[type=submit]').first().click();
  await send();

  await openTab('mep');
  await page.locator('[data-mep-plan=listrik]').waitFor();
  await tool('[data-mep-plan=listrik]', 'Panel MCB');
  await tap(1, 0.5);
  await tool('[data-mep-plan=listrik]', 'Lampu');
  await tap(2, 2);
  await tool('[data-mep-plan=listrik]', 'Geser');
  const sentAll = await send();
  const calcs = [...new Set(sentAll.now.map((i) => i.calc))].sort();
  check('Delapan kalkulator mengirim dari denah', calcs.join() === 'concrete,doors,floor,foundation,mep,plafond,rebar,wall', calcs.join());
  check('Masih tanpa penanda: denah belum berubah', (await page.locator('[data-plan-sync]').count()) === 0);

  /* ------------------------------------------------------------ denah berubah */
  await openTab('dinding');
  await page.locator('[data-plan-floors]').getByRole('button', { name: 'Tambah lantai' }).click();
  await openTab('mep');
  await page.locator('[data-plan-floors]').getByRole('button', { name: 'Lantai 1', exact: true }).click();
  await tool('[data-mep-plan=listrik]', 'Lampu');
  await tap(1, 2.5);
  await openTab('rab');
  const banner = page.locator('[data-plan-sync]');
  await banner.waitFor();
  const before = await items();
  const ground = before.filter((i) => i.calc === 'foundation' || /Sloof/.test(i.uraian)).length;
  check('Penanda menyebut jumlah item', /\d+ item RAB/.test(await banner.innerText()), (await banner.innerText()).replace(/\s+/g, ' '));
  await page.getByRole('button', { name: 'Buka Semua' }).click();
  check('Baris RAB ditandai', (await page.locator('[data-trace-chip]', { hasText: 'denah berubah' }).count()) > 0);
  await shot(page, 'sinkron-penanda');
  await banner.getByRole('button', { name: 'Bandingkan volume' }).click();
  const dialog = page.getByRole('dialog', { name: 'Perbarui volume dari denah' });
  await dialog.getByRole('button', { name: /^Perbarui \d+ item/ }).waitFor({ timeout: 60000 });
  const report = (await dialog.innerText()).replace(/\s+/g, ' ');
  check('Semua kiriman bisa dihitung ulang', (await dialog.locator('[data-sync-failed]').count()) === 0, report.slice(0, 900));
  await shot(page, 'sinkron-dialog');
  check('Kalkulator latar tidak tertinggal di halaman', (await page.locator('[data-calc-replay]').count()) === 0 && (await page.locator('[data-calc-bar]').count()) === 0);
  await dialog.getByRole('button', { name: /^Perbarui \d+ item/ }).click();
  await dialog.waitFor({ state: 'detached' });
  const ratio = (list, name, calc) => {
    const pick = (from) => from.find((i) => name.test(i.uraian) && i.calc === calc)?.volume;
    return pick(list) / pick(before);
  };
  const after = await until((list) => ratio(list, /Pasangan Dinding/, 'wall') > 1.5);
  const doubled = [[/Pasangan Dinding/, 'wall'], [/Acian/, 'wall'], [/Plafon Gypsum/, 'plafond'], [/Cor Beton Kolom/, 'concrete'], [/Kunci Tanam/, 'doors']].map(([name, calc]) => [name.source, ratio(after, name, calc)]);
  check('Dua lantai kembar menggandakan volume', doubled.every(([, r]) => Math.abs(r - 2) < 0.002), JSON.stringify(doubled));
  const still = before.filter((i) => i.calc === 'foundation' || /Sloof/.test(i.uraian)).every((i) => after.some((j) => j.uraian === i.uraian && j.calc === i.calc && j.volume === i.volume));
  check('Pondasi dan sloof tidak berubah', ground > 0 && still, `${ground} item`);
  check('Titik lampu mengikuti denah', ratio(after, /Titik Lampu/, 'mep') === 2, String(ratio(after, /Titik Lampu/, 'mep')));
  check('Jumlah item tetap, tidak ada yang digandakan', after.length === before.length, `${before.length} → ${after.length}`);
  await page.waitForTimeout(500);
  check('Penanda hilang setelah diterapkan', (await banner.count()) === 0);

  // Angkanya sama dengan yang akan dikirim kalkulatornya sekarang.
  await openTab('dinding');
  await page.locator('main').getByRole('button', { name: /^Kirim.*BoQ/ }).last().click();
  const again = page.getByRole('dialog', { name: 'Kirim ke BoQ' });
  const shown = (await again.innerText()).match(/Pasangan Dinding[^]*?([\d.,]+) m²/)?.[1];
  const wallNow = after.find((i) => /Pasangan Dinding/.test(i.uraian)).volume;
  check('Volume sama dengan hitungan kalkulator sekarang', Math.abs(Number(shown?.replace(/\./g, '').replace(',', '.')) - wallNow) < 0.001, `${shown} vs ${wallNow}`);
  await again.getByRole('button', { name: 'Lanjut Hitung' }).click();
  await openTab('rab');
  const clearQueue = page.getByRole('button', { name: /Kosongkan|Bersihkan/ }).first();
  if (await clearQueue.count()) await clearQueue.click().catch(() => {});
  const confirm = page.getByRole('alertdialog');
  if (await confirm.isVisible().catch(() => false)) await confirm.locator('[data-confirm-ok]').click();

  /* ------------------------------------------------------------ pilih sebagian, abaikan, urungkan */
  await openTab('dinding');
  await page.locator('[data-plan-floors]').getByRole('button', { name: 'Lantai 2', exact: true }).click();
  await tap(0, 1);
  await page.keyboard.press('Delete');
  await openTab('rab');
  await banner.waitFor();
  await banner.getByRole('button', { name: 'Bandingkan volume' }).click();
  await dialog.getByRole('button', { name: /^Perbarui \d+ item/ }).waitFor({ timeout: 60000 });
  const boxes = dialog.locator('[data-sync-changed] input[type=checkbox]');
  const total = await boxes.count();
  for (let k = 0; k < total; k += 1) if (!/Pasangan Dinding/.test(await dialog.locator('[data-sync-changed] li').nth(k).innerText())) await boxes.nth(k).uncheck();
  await dialog.getByRole('button', { name: 'Perbarui 1 item' }).waitFor();
  await dialog.getByLabel(/^Biarkan/).check();
  await dialog.getByRole('button', { name: 'Perbarui 1 item' }).click();
  const partial = await until((list) => list.find((i) => /Pasangan Dinding/.test(i.uraian)).volume < wallNow - 0.01);
  const plaster = (list) => list.find((i) => /Acian/.test(i.uraian)).volume;
  check('Hanya item yang dicentang berubah', partial.find((i) => /Pasangan Dinding/.test(i.uraian)).volume < wallNow && plaster(partial) === plaster(after), `${total} item berubah`);
  await page.waitForTimeout(500);
  check('Sisanya tidak diingatkan lagi', (await banner.count()) === 0);
  await page.getByRole('button', { name: /^Batalkan/ }).first().click();
  const undone = await until((list) => Math.abs(list.find((i) => /Pasangan Dinding/.test(i.uraian)).volume - wallNow) < 0.001);
  check('Batalkan mengembalikan volume', Math.abs(undone.find((i) => /Pasangan Dinding/.test(i.uraian)).volume - wallNow) < 0.001);

  /* ------------------------------------------------------------ HP */
  await openTab('dinding');
  await page.locator('[data-plan-floors]').getByRole('button', { name: 'Hapus Lantai 2' }).click();
  await page.getByRole('button', { name: 'Hapus lantai', exact: true }).click();
  await openTab('rab');
  await page.setViewportSize({ width: 390, height: 844 });
  await banner.waitFor();
  await banner.getByRole('button', { name: 'Bandingkan volume' }).click();
  await dialog.getByRole('button', { name: /^Perbarui \d+ item/ }).waitFor({ timeout: 60000 });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const spill = await dialog.evaluate((node) => Math.round(node.getBoundingClientRect().right - window.innerWidth));
  check('hp: dialog muat di layar', wide <= 0 && spill <= 0, `${wide}px ${spill}px`);
  const small = await dialog.locator('button, label').evaluateAll((nodes) => nodes.map((n) => [n.innerText || n.ariaLabel, n.getBoundingClientRect().height]).filter(([, h]) => h < 43.5).map(([t, h]) => `${t} ${Math.round(h)}`));
  check('hp: sasaran sentuh minimal 44 px', small.length === 0, small.join(', '));
  await shot(page, 'sinkron-hp');
  check('Tidak ada galat di konsol', problems.length === 0, problems.join(' ; '));
} catch (error) {
  const open = browser.contexts().at(-1)?.pages().at(-1);
  if (open) await shot(open, 'gagal').catch(() => {});
  check('Uji berjalan sampai selesai', false, String(error).slice(0, 500));
} finally {
  await browser.close().catch(() => {});
  server.kill();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} lulus`);
process.exit(results.every(Boolean) ? 0 : 1);
