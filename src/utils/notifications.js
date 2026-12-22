/**
 * Logika pemberitahuan (murni): mendeteksi item baru sejak pemeriksaan sebelumnya, tanpa memberi tahu
 * item lama saat daftar pertama kali dimuat.
 */

/** @returns {{ fresh: Array, seen: Set<string> }} item yang belum pernah terlihat + himpunan kunci baru */
export function freshItems(seen, items, keyOf = (item) => item.key) {
  const keys = new Set(items.map(keyOf));
  if (seen === null) return { fresh: [], seen: keys };
  return { fresh: items.filter((item) => !seen.has(keyOf(item))), seen: keys };
}

export const ROLE_REQUEST_LABEL = Object.freeze({ editor: 'Editor', lapangan: 'Tim Lapangan' });

/** Kalimat permintaan akses, mis. 'Vina meminta akses Editor di "Rumah A"'. */
export function describeProjectRequest(request) {
  return `${request.name || 'Anggota'} meminta akses ${ROLE_REQUEST_LABEL[request.role] || request.role} di "${request.projectName || 'proyek'}"`;
}
