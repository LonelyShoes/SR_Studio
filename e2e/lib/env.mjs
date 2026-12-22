/**
 * Lingkungan uji browser: lokasi build harness, folder artefak, dan opsi peluncuran browser.
 *   E2E_CHANNEL  kanal browser playwright (bawaan "msedge"; CI memakai "chrome"; "bundled" = Chromium unduhan)
 *   E2E_HEADED=1 tampilkan jendela browser
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');
/** Build harness (VITE_E2E_HARNESS=1): server memori + simulator Security Rules + akun tiruan. */
export const HARNESS_DIR = path.join(ROOT, 'dist-e2e');
/** Tangkapan layar, unduhan, berkas uji sementara. */
export const TMP = path.join(ROOT, 'e2e', '.tmp');
mkdirSync(TMP, { recursive: true });

export function launchOptions() {
  const channel = process.env.E2E_CHANNEL ?? 'msedge';
  return { headless: !process.env.E2E_HEADED, ...(channel && channel !== 'bundled' ? { channel } : {}) };
}
