/* global __APP_VERSION__ */
/**
 * Deteksi rilis baru untuk tab yang sudah lama terbuka (PWA bisa hidup berhari-hari).
 *
 * Build menulis `version.json` ({ version }) — tidak di-cache service worker maupun CDN. Aplikasi
 * membandingkannya dengan versi bundle yang sedang berjalan; bila berbeda, pengguna ditawari muat
 * ulang dan tab dimuat ulang otomatis saat disembunyikan (tanpa perubahan yang belum terkirim).
 * Dengan begitu perangkat lama tidak terus menyunting data dengan skema dokumen versi sebelumnya.
 */

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** Versi yang sedang ter-deploy, atau null bila tidak dapat dibaca (offline / dev). */
export async function fetchDeployedVersion(fetchImpl = globalThis.fetch) {
  const response = await fetchImpl(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!response?.ok) return null;
  const data = await response.json().catch(() => null);
  return typeof data?.version === 'string' && data.version.trim() ? data.version.trim() : null;
}

/** True bila versi ter-deploy berbeda dari bundle ini (versi dev tidak pernah dianggap usang). */
export const isUpdateAvailable = (deployed, current = APP_VERSION) => Boolean(deployed) && current !== 'dev' && deployed !== current;
