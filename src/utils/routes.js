/**
 * Tautan langsung berbasis hash: `#/proyek/<id>/<tab>`, `#/<tab>`.
 *
 * Hash (bukan path) dipakai karena aset dibangun dengan base relatif (`./`) agar bisa dihosting di subfolder;
 * hash bekerja di semua hosting, saat offline, dan tanpa aturan rewrite server.
 */

/** id tab ↔ potongan URL berbahasa Indonesia. */
export const TAB_SLUGS = Object.freeze({
  dashboard: 'dashboard',
  boq: 'rab',
  schedule: 'kurva-s',
  reports: 'laporan',
  procurement: 'pengadaan',
  library: 'library',
  foundation: 'pondasi',
  concrete: 'beton',
  rebar: 'besi',
  floor: 'lantai',
  wall: 'dinding',
  plafond: 'plafon',
  roof: 'atap',
  doors: 'pintu-jendela',
  mep: 'mep',
  sanitasi: 'sanitasi',
  infrastructure: 'infrastruktur',
});
const SLUG_TO_TAB = Object.freeze(Object.fromEntries(Object.entries(TAB_SLUGS).map(([tab, slug]) => [slug, tab])));

const tabOf = (slug) => {
  if (!slug) return null;
  const clean = decodeURIComponent(slug).toLowerCase();
  if (SLUG_TO_TAB[clean]) return SLUG_TO_TAB[clean];
  return TAB_SLUGS[clean] ? clean : null;
};

/**
 * @param {string} hash  mis. "#/proyek/proj_1/rab"
 * @returns {{ projectId: string|null, tab: string|null, valid: boolean }}
 */
export function parseRoute(hash) {
  const raw = String(hash || '').replace(/^#/, '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (!raw) return { projectId: null, tab: null, valid: false };
  const parts = raw.split('/').filter(Boolean);
  if (parts[0] === 'proyek' && parts[1]) {
    let projectId = null;
    try {
      projectId = decodeURIComponent(parts[1]);
    } catch {
      projectId = null;
    }
    return { projectId, tab: tabOf(parts[2]), valid: Boolean(projectId) };
  }
  const tab = tabOf(parts[0]);
  return { projectId: null, tab, valid: Boolean(tab) };
}

/** Hash untuk proyek/tab, mis. "#/proyek/proj_1/kurva-s" atau "#/library". */
export function buildRoute({ projectId, tab } = {}) {
  const slug = tab ? TAB_SLUGS[tab] || tab : '';
  if (projectId) return `#/proyek/${encodeURIComponent(projectId)}${slug ? `/${slug}` : ''}`;
  return slug ? `#/${slug}` : '#/';
}

/** Tautan lengkap yang bisa dibagikan (tanpa query/hash lama). */
export function shareUrl(location, route) {
  const base = `${location.origin}${location.pathname}`;
  return `${base}${buildRoute(route)}`;
}

const TAB_TITLES = Object.freeze({
  dashboard: 'Dashboard',
  boq: 'RAB',
  schedule: 'Kurva S',
  reports: 'Laporan',
  procurement: 'Pengadaan',
  library: 'Library',
  foundation: 'Pondasi',
  concrete: 'Beton',
  rebar: 'Pembesian',
  floor: 'Lantai',
  wall: 'Dinding',
  plafond: 'Plafon',
  roof: 'Atap',
  doors: 'Pintu & Jendela',
  mep: 'MEP',
  sanitasi: 'Sanitasi',
  infrastructure: 'Infrastruktur',
});
export const BASE_TITLE = 'SR Studio — BoQ & Construction Estimator Suite';

/** Judul tab peramban, mis. "Rumah A · Kurva S — SR Studio". */
export function pageTitle(projectName, tab) {
  const name = String(projectName || '').trim();
  const section = TAB_TITLES[tab] || '';
  if (!name) return section && tab !== 'dashboard' ? `${section} — SR Studio` : BASE_TITLE;
  return `${name}${section ? ` · ${section}` : ''} — SR Studio`;
}
