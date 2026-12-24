/**
 * Menjalankan seluruh uji browser:
 *   npm run test:e2e                 build harness + semua suite
 *   npm run test:e2e -- search collab  hanya suite tertentu
 *   npm run test:e2e -- --no-build     pakai build harness yang sudah ada (dist-e2e/)
 * Kode keluar ≠ 0 bila ada suite gagal (dipakai CI).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HARNESS_DIR, ROOT } from './lib/env.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SUITES = [
  'roles',
  'backup',
  'undo-history',
  'revisionDiff',
  'ahsp',
  'pricelist',
  'import-rab',
  'costs',
  'schedule-advanced',
  'field-reports',
  'procurement',
  'documents',
  'routing',
  'access-requests',
  'collab',
  'search',
  'mobile-boq',
  'monitoring',
  'calculators',
  'calcWork',
  'mepPlan',
  'wallPlan',
  'roomPlan',
  'linePlan',
  'columnPlan',
  'floorPlan',
  'planSync',
  'roofPlan',
  'stairPlan',
  'structure3d',
  'audit',
  'trace',
  'ahspLibrary',
  'shell',
];

const args = process.argv.slice(2);
const build = !args.includes('--no-build');
const picked = args.filter((arg) => !arg.startsWith('--'));
const unknown = picked.filter((name) => !SUITES.includes(name));
if (unknown.length) {
  console.error(`Suite tidak dikenal: ${unknown.join(', ')}. Pilihan: ${SUITES.join(', ')}`);
  process.exit(2);
}
const suites = picked.length ? picked : SUITES;

if (build) {
  console.log('▶ Build harness (VITE_E2E_HARNESS=1) →', path.relative(ROOT, HARNESS_DIR));
  const result = spawnSync(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', HARNESS_DIR, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: ROOT,
    env: { ...process.env, VITE_E2E_HARNESS: '1' },
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    annotate('e2e: build harness gagal', [`status ${result.status}`]);
    process.exit(result.status || 1);
  }
}

// Di GitHub Actions, kegagalan juga dikirim sebagai anotasi (terlihat di ringkasan run & API publik).
const annotate = (title, lines) => {
  if (!process.env.GITHUB_ACTIONS) return;
  const message = lines.slice(0, 12).join('\n').replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  console.log(`::error title=${title}::${message}`);
};

const summary = [];
for (const name of suites) {
  const started = Date.now();
  const result = spawnSync(process.execPath, [path.join(here, `${name}.mjs`)], { cwd: ROOT, env: process.env, encoding: 'utf8', timeout: 10 * 60 * 1000 });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  const lines = output.split('\n').filter((line) => /^(PASS|FAIL)/.test(line));
  const failed = lines.filter((line) => line.startsWith('FAIL'));
  const ok = result.status === 0 && failed.length === 0;
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  console.log(`${ok ? '✓' : '✗'} ${name.padEnd(18)} ${lines.length - failed.length}/${lines.length} cek · ${seconds} dtk`);
  if (!ok) {
    // Tiap FAIL disertai cek terakhir yang lulus dan rinciannya (mis. elemen yang ditunggu Playwright).
    const blocks = output.split(/\n(?=PASS|FAIL)/);
    const context = blocks.flatMap((block, i) => (block.startsWith('FAIL') ? [block.replace(/\s+/g, ' ').trim(), ...(i ? [`  setelah: ${blocks[i - 1].split('\n')[0]}`] : [])] : []));
    const detail = failed.length ? context : output.split('\n').filter(Boolean).slice(-25);
    console.log(detail.map((line) => `    ${line}`).join('\n'));
    annotate(`e2e: ${name}`, detail.map((line) => line.slice(0, 400)));
  }
  summary.push({ name, ok, checks: lines.length });
}

const failedSuites = summary.filter((entry) => !entry.ok);
const totalChecks = summary.reduce((sum, entry) => sum + entry.checks, 0);
console.log(
  failedSuites.length
    ? `\n${failedSuites.length} dari ${summary.length} suite GAGAL: ${failedSuites.map((entry) => entry.name).join(', ')}`
    : `\nSEMUA ${summary.length} suite LULUS (${totalChecks} cek).`
);
process.exit(failedSuites.length ? 1 : 0);
