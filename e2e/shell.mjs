// Uji browser kerangka aplikasi (4.25.0): bilah hasil kalkulator, menu satu baris, dan dialog konfirmasi.
// node e2e/shell.mjs (setelah build harness) atau `npm run test:e2e -- shell`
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
const config = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
for (const rule of config.headers) rule.headers = rule.headers.filter((h) => h.key !== 'Content-Security-Policy');
const noCsp = path.join(TMP, 'vercel-nocsp.json');
writeFileSync(noCsp, JSON.stringify(config));
const server = spawn(process.execPath, [path.join(here, 'lib', 'static-server.mjs'), HARNESS_DIR, noCsp, '4205'], { stdio: 'ignore' });
await new Promise((resolve) => setTimeout(resolve, 1200));

const results = [];
const check = (name, ok, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const browser = await chromium.launch(launchOptions());
const norm = (text) => text.replace(/\s+/g, ' ');

const HOME = 'http://localhost:4205/?as=master#/proyek/proj_e2e_a/';
const problems = [];
async function open(viewport, slug) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 640, isMobile: viewport.width < 640 });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
  page.on('dialog', (dialog) => {
    problems.push(`dialog bawaan browser: ${dialog.message().slice(0, 80)}`);
    dialog.dismiss();
  });
  await page.goto(HOME + slug, { waitUntil: 'load' });
  await page.locator('main h1, main h2').first().waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  return page;
}
const goTab = async (page, slug) => {
  await page.evaluate((next) => { window.location.hash = `#/proyek/proj_e2e_a/${next}`; }, slug);
  await page.waitForTimeout(900);
};
const queue = (page) =>
  page.evaluate(() => {
    const ws = Object.values(globalThis.__SR_E2E__.server.tree.sr_studio_v3)[0];
    return Object.values(ws.docs.proj_e2e_a.boq.queue || {});
  });

try {
  /* ------------------------------------------------------------ Bilah hasil (HP) */
  const phone = await open({ width: 390, height: 844 }, 'dinding');
  const bar = phone.getByRole('region', { name: 'Hasil kalkulator' });
  await bar.waitFor({ timeout: 8000 });
  check('Bilah tanpa isian: petunjuk & tombol nonaktif', /Isi ukuran/.test(await bar.innerText()) && (await bar.getByRole('button', { name: 'Kirim ke BoQ' }).isDisabled()));

  await phone.getByPlaceholder('mis. 45').fill('100');
  await phone.waitForTimeout(400);
  const text = norm(await bar.innerText());
  check('Bilah memuat hasil & perkiraan biaya', /Pasangan Dinding Bata Merah.* 100 m²/.test(text) && /\+3 item lain/.test(text) && /Rp/.test(text), text);

  await phone.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).scrollIntoViewIfNeeded();
  await phone.waitForTimeout(500);
  check('Bilah hilang saat tombol kirim utama terlihat', (await bar.count()) === 0);
  await phone.evaluate(() => window.scrollTo(0, 0));
  await bar.getByRole('button', { name: 'Kirim ke BoQ' }).click();
  await phone.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await phone.waitForTimeout(2000);
  const sent = await queue(phone);
  check('Kirim dari bilah: 4 item pekerjaan masuk antrean, jumlah sama dengan bilah', sent.length === 4 && sent.every((item) => item.ahsp) && sent.some((item) => /Plesteran/.test(item.label) && item.jumlah === 200), JSON.stringify(sent.map((i) => [i.label, i.jumlah])));

  /* Panel cluster terlipat: isian pertama langsung terlihat, pengali aktif tetap terbaca. */
  await phone.evaluate(() => window.scrollTo(0, 0));
  const luas = phone.getByPlaceholder('mis. 45');
  const panel = phone.locator('[data-panel="cluster"]');
  const toggle = panel.getByRole('button', { name: /Cluster & multi-unit/ });
  const [luasBox, barBox] = [await luas.boundingBox(), await bar.boundingBox()];
  check('HP: isian pertama terlihat tanpa menggulir', luasBox.y + luasBox.height <= barBox.y, `isian ${Math.round(luasBox.y)}–${Math.round(luasBox.y + luasBox.height)}, bilah ${Math.round(barBox.y)}`);
  await luas.fill('100');
  await toggle.click();
  await panel.getByRole('button', { name: '×4', exact: true }).click();
  await toggle.click();
  await phone.waitForTimeout(400);
  const folded = norm(await panel.innerText());
  check('Panel cluster terlipat tetap menyebut pengali; hasil ikut dikalikan', /4 unit · dinding ganda · volume ×4/.test(folded) && / 400 m²/.test(norm(await bar.innerText())), `${folded} | ${norm(await bar.innerText())}`);
  await toggle.click();
  await panel.getByRole('button', { name: '×1', exact: true }).click();
  await toggle.click();

  const missing = [];
  for (const slug of ['pondasi', 'beton', 'besi', 'atap', 'lantai', 'plafon', 'pintu-jendela', 'mep', 'sanitasi', 'infrastruktur']) {
    // Tunggu judul halaman berganti lalu bilahnya muncul (halaman 3D lambat di runner CI).
    const before = await phone.locator('main h1').first().innerText();
    await goTab(phone, slug);
    await phone
      .waitForFunction((old) => {
        const title = document.querySelector('main h1')?.innerText;
        return title && title !== old && document.querySelector('[data-calc-bar]');
      }, before, { timeout: 15000 })
      .catch(() => {});
    const count = await bar.count();
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (count !== 1 || overflow > 0) missing.push(`${slug} (bilah ${count}, lebih ${overflow}px)`);
  }
  check('Bilah ada di 10 kalkulator lainnya, tanpa geser mendatar', missing.length === 0, missing.join(', '));
  await goTab(phone, 'rab');
  await phone.getByRole('button', { name: /^Batalkan/ }).first().waitFor({ timeout: 15000 });
  await bar.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  check('Bilah tidak muncul di luar kalkulator', (await bar.count()) === 0);
  await phone.context().close();

  /* ------------------------------------------------------------ Header: isi terberat, semua lebar */
  const wide = await open({ width: 1366, height: 800 }, 'rab');
  await wide.getByRole('button', { name: /^Batalkan/ }).first().waitFor({ timeout: 15000 });
  const pekerja = wide.locator('tbody tr').filter({ hasText: 'L.01.01' }).first().locator('input[type=number]').last();
  if ((await pekerja.count()) === 0) await wide.getByRole('button', { name: 'Buka Semua' }).click();
  await pekerja.fill('200000');
  await goTab(wide, 'dinding');
  await wide.getByPlaceholder('mis. 45').fill('100');
  await wide.getByRole('button', { name: 'Kirim yang Dicentang ke BoQ' }).click();
  await wide.getByRole('dialog', { name: 'Kirim ke BoQ' }).getByRole('button', { name: 'Lanjut Hitung' }).click();
  await wide.getByTitle(/usulan dari kalkulator siap/).waitFor({ timeout: 5000 });
  const crowded = [];
  const checkHeader = async (state) => {
    for (const width of [1366, 1280, 1024, 768, 640, 500, 390, 360, 320]) {
      await wide.setViewportSize({ width, height: 800 });
      await wide.waitForTimeout(200);
      const report = await wide.locator('[data-header-row]').evaluate((row, w) => {
        const shown = (el) => el.getClientRects().length > 0;
        const [identity, actions] = [...row.children];
        const leaves = [...identity.querySelectorAll('img, span, svg')].filter(shown).map((el) => el.getBoundingClientRect());
        const start = actions.getBoundingClientRect().left;
        const name = identity.querySelector('span[title]');
        return {
          w,
          overlap: Math.max(...leaves.map((box) => box.right)) > start + 0.5,
          outside: [...row.querySelectorAll('button')].filter(shown).some((el) => el.getBoundingClientRect().right > w || el.getBoundingClientRect().left < 0),
          name: name && shown(name) ? Math.round(name.getBoundingClientRect().width) : null,
        };
      }, width);
      if (report.overlap || report.outside || (report.name !== null && report.name < 40)) crowded.push(`${state} ${JSON.stringify(report)}`);
      await wide.locator('header').screenshot({ path: path.join(TMP, `header-${state}-${width}.png`) });
    }
    await wide.setViewportSize({ width: 1366, height: 800 });
  };
  await checkHeader('antrean');
  await goTab(wide, 'rab');
  await wide.getByRole('button', { name: /Terapkan Semua/i }).first().click();
  await wide.getByTitle(/usulan dari kalkulator siap/).waitFor({ state: 'detached', timeout: 5000 });
  await checkHeader('rab');
  await goTab(wide, 'dashboard');
  await checkHeader('dashboard');
  check('Header 320–1366 px: tidak bertumpuk, tidak keluar layar, nama proyek terbaca', crowded.length === 0, crowded.join(' | '));
  await wide.setViewportSize({ width: 320, height: 640 });
  await wide.getByTitle('Menu Pengaturan & Perangkat').click();
  check('Header 320 px: Cetak SPH tersedia di menu', await wide.locator('header').getByRole('button', { name: 'Cetak SPH' }).last().isVisible());
  await wide.context().close();

  /* ------------------------------------------------------------ Menu satu baris */
  for (const width of [1024, 1366]) {
    const page = await open({ width, height: 800 }, 'rab');
    const calc = page.locator('[aria-controls="menu-kalkulator"]');
    const tops = await page.evaluate(() => {
      const row = document.querySelector('[aria-controls="menu-kalkulator"]').parentElement.parentElement;
      const boxes = [...row.querySelectorAll('button')].map((el) => el.getBoundingClientRect());
      return { rows: new Set(boxes.map((box) => Math.round(box.top + box.height / 2))).size, right: Math.max(...boxes.map((box) => box.right)) };
    });
    check(`Menu ${width}px: satu baris & muat di layar`, tops.rows === 1 && tops.right <= width, JSON.stringify(tops));
    await calc.click();
    const menu = page.locator('#menu-kalkulator');
    const box = await menu.boundingBox();
    check(`Menu ${width}px: 11 kalkulator, tidak keluar layar`, (await menu.getByRole('button').count()) === 11 && box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
    await menu.getByRole('button', { name: /Rangka Atap/ }).click();
    await page.waitForURL(/\/atap/, { timeout: 15000 }).catch(() => {});
    await menu.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    check(`Menu ${width}px: memilih membuka kalkulator & menutup menu`, (await menu.count()) === 0 && /atap/.test(page.url()) && /Rangka Atap/.test(await calc.innerText()), page.url());
    if (width === 1024) {
      await page.context().close();
      continue;
    }

    /* ---------------------------------------------------------- Dialog konfirmasi */
    const dialog = page.getByRole('alertdialog');
    const askReset = async () => {
      await page.getByTitle('Menu Pengaturan & Perangkat').click();
      await page.getByRole('button', { name: /Reset Proyek/ }).click();
      await dialog.waitFor({ timeout: 5000 });
    };
    await askReset();
    check('Konfirmasi: fokus di dalam dialog', await dialog.evaluate((el) => el.contains(document.activeElement)));
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
    check('Konfirmasi: Tab tidak keluar dari dialog', await dialog.evaluate((el) => el.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('Konfirmasi: Esc = batal, proyek tetap terbuka', (await dialog.count()) === 0 && /proj_e2e_a/.test(page.url()));

    await page.getByRole('button', { name: /Library RAB/ }).first().click();
    await page.getByRole('button', { name: /Backup/ }).first().click();
    const backup = page.getByRole('dialog', { name: /Backup workspace/ });
    await backup.waitFor({ timeout: 8000 });
    await backup.getByRole('button', { name: /Backup sekarang|Buat backup/i }).click();
    const remove = backup.getByRole('button', { name: 'Hapus backup' }).first();
    await remove.waitFor({ timeout: 8000 });
    await remove.click();
    await dialog.waitFor({ timeout: 5000 });
    check('Tindakan merusak: fokus awal di Batal', (await page.evaluate(() => document.activeElement.textContent.trim())) === 'Batal');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    check('Esc menutup konfirmasi saja; jendela di belakang & datanya tetap', (await dialog.count()) === 0 && (await backup.count()) === 1 && (await remove.count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);

    await goTab(page, 'rab');
    await askReset();
    await dialog.getByRole('button', { name: 'Mulai baru' }).click();
    await page.waitForURL((url) => !/proj_e2e_a/.test(String(url)), { timeout: 15000 }).catch(() => {});
    check('Setuju: area kerja dikosongkan', !/proj_e2e_a/.test(page.url()), page.url());
    await page.context().close();
  }

  /* ------------------------------------------------------------ Kerapian halaman (4.26.0) */
  {
    const page = await open({ width: 390, height: 844 }, 'dashboard');
    await page.getByText('Proporsi Anggaran per Divisi').waitFor({ timeout: 15000 }).catch(() => {});
    check('Tautan /dashboard membuka Dashboard, bukan RAB', /\/dashboard$/.test(page.url()) && (await page.getByText('Proporsi Anggaran per Divisi').count()) === 1, page.url());
    const main = page.locator('main');
    check('Lokasi kosong tidak diisi kota karangan', /Lokasi: belum diisi/.test(norm(await main.innerText())));
    const arc = await page.locator('main svg[viewBox="0 0 220 220"] path').first().boundingBox();
    check('Donat satu divisi tetap tergambar', arc !== null && arc.width > 100, JSON.stringify(arc));
    await main.getByRole('button', { name: /Pekerjaan Persiapan/ }).tap();
    const center = page.locator('main svg[viewBox="0 0 220 220"] + div');
    check('HP: ketuk divisi menampilkan porsinya di tengah donat', /Pekerjaan Persiapan 100,0%/i.test(norm(await center.innerText())), norm(await center.innerText()));

    const pages = ['dinding', 'pondasi', 'beton', 'besi', 'atap', 'lantai', 'plafon', 'pintu-jendela', 'mep', 'sanitasi', 'infrastruktur'];
    const messy = [];
    for (const slug of [...pages, 'laporan', 'pengadaan', 'library', 'kurva-s', 'rab', 'dashboard']) {
      await page.evaluate((next) => { window.location.hash = `#/proyek/proj_e2e_a/${next}`; }, slug);
      if (pages.includes(slug)) await page.getByRole('button', { name: 'Kembali ke BoQ', exact: true }).waitFor({ timeout: 15000 });
      else await page.getByRole('button', { name: 'Kembali ke BoQ', exact: true }).waitFor({ state: 'detached', timeout: 15000 });
      await page.locator('main h1, main h2').first().waitFor({ timeout: 15000 });
      const found = await page.evaluate(() => {
        const text = document.querySelector('main').innerText;
        const out = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('geser mendatar');
        if (/\*[A-Za-z][^*\n]*\*/.test(text)) out.push('tanda bintang mentah');
        const h1 = document.querySelector('main h1');
        for (const button of document.querySelectorAll('main button')) {
          const icon = button.querySelector(':scope > svg:only-child');
          const text = [...button.childNodes].find((node) => node.nodeType === 3 && node.textContent.trim());
          if (!icon || !text || !button.offsetParent) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          if (range.getBoundingClientRect().left - icon.getBoundingClientRect().right > 24) out.push(`ikon jauh dari teks "${text.textContent.trim()}"`);
        }
        if (h1 && !h1.classList.contains('sr-only') && h1.scrollWidth > h1.clientWidth + 1) out.push('judul terpotong');
        return out;
      });
      if (found.length) messy.push(`${slug}: ${found.join(', ')}`);
    }
    check('HP: 17 halaman tanpa geser mendatar, bintang mentah, atau judul terpotong', messy.length === 0, messy.join(' | '));

    await goTab(page, 'kurva-s');
    await page.getByRole('button', { name: 'Susun ulang jadwal' }).click();
    const ask = page.getByRole('alertdialog');
    await ask.waitFor({ timeout: 8000 });
    check('Susun ulang jadwal: bertanya dulu & menyebut realisasi terhapus', /realisasi mingguan .* dihapus/.test(norm(await ask.innerText())));
    await ask.getByRole('button', { name: 'Batal' }).click();
    await page.context().close();

    const fresh = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const blank = await fresh.newPage();
    blank.on('pageerror', (error) => problems.push(String(error).slice(0, 200)));
    await blank.goto('http://localhost:4205/?as=master', { waitUntil: 'load' });
    await blank.getByRole('button', { name: /^Dashboard/ }).first().click();
    const start = blank.getByRole('region', { name: 'Mulai menyusun RAB' });
    await start.waitFor({ timeout: 15000 });
    check('Dashboard kosong: tiga langkah awal, tanpa tabel nol', (await start.getByRole('listitem').count()) === 3 && (await blank.locator('main table').count()) === 0);
    await start.getByRole('button', { name: 'Buka RAB' }).click();
    await blank.waitForURL(/\/rab$/, { timeout: 10000 }).catch(() => {});
    check('Langkah awal membuka RAB', /\/rab$/.test(blank.url()), blank.url());
    await fresh.close();
  }

  check('Tanpa galat halaman & tanpa dialog bawaan browser', problems.length === 0, problems.join(' | '));
} catch (error) {
  check('skenario selesai tanpa pengecualian', false, String(error).slice(0, 600));
} finally {
  await browser.close();
  server.kill();
}
const failed = results.filter((ok) => !ok).length;
console.log(failed ? `\n${failed} cek GAGAL dari ${results.length}` : `\nSEMUA ${results.length} cek LULUS`);
process.exit(failed ? 1 : 0);
