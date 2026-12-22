/**
 * Kolaborasi waktu nyata (murni): siapa sedang mengedit baris mana, dan ringkasan perubahan dari orang lain.
 */

const PALETTE = ['#e11d48', '#0284c7', '#7c3aed', '#059669', '#d97706', '#c026d3', '#0d9488', '#4f46e5'];

/** Warna tetap per orang/perangkat (dari hash id). */
export function colorFor(id) {
  let hash = 0;
  for (const char of String(id || '')) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

/** Batas usia penanda fokus (antisipasi perangkat yang ditinggal dalam keadaan fokus). */
export const FOCUS_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * Peta baris → penyunting lain yang sedang fokus di baris itu pada dokumen yang sama.
 * @param {Array<{ sessionId, id, uid?, name, docId, focus?, focusAt? }>} sessions
 * @returns {Map<string, Array<{ sessionId, name, color }>>} kunci "idKategori/kunciItem"
 */
export function editingByRow(sessions, { docId, mySessionId, now = Date.now(), maxAgeMs = FOCUS_MAX_AGE_MS } = {}) {
  const map = new Map();
  if (!docId) return map;
  for (const session of sessions || []) {
    if (!session.focus || session.docId !== docId || session.sessionId === mySessionId) continue;
    if (session.focusAt && now - session.focusAt > maxAgeMs) continue;
    const list = map.get(session.focus) || [];
    list.push({ sessionId: session.sessionId, name: session.name || 'Pengguna', color: colorFor(session.uid || session.id || session.sessionId) });
    map.set(session.focus, list);
  }
  return map;
}

/**
 * Ringkasan perubahan dari orang lain (entri riwayat baru): per penulis dan baris yang tersentuh.
 * @returns {{ authors: Array<{ name, count, labels: string[] }>, rows: Map<string, { name, at }> }}
 */
export function summarizeRemote(entries) {
  const authors = new Map();
  const rows = new Map();
  for (const entry of entries) {
    const name = entry.by?.name || 'Pengguna';
    const author = authors.get(name) || { name, count: 0, labels: [] };
    author.count += 1;
    if (entry.label && !author.labels.includes(entry.label)) author.labels.push(entry.label);
    authors.set(name, author);
    if (entry.kind === 'item' && entry.catId !== undefined && entry.itemKey !== undefined) {
      rows.set(`${entry.catId}/${entry.itemKey}`, { name, at: entry.at });
    }
  }
  return { authors: [...authors.values()], rows };
}

/** Kalimat toast, mis. 'Edi mengubah 3 isian RAB: Pasangan bata, Beton K-250, …'. */
export function describeRemote(author) {
  const shown = author.labels.slice(0, 2).join(', ');
  const more = author.labels.length > 2 ? ', …' : '';
  return `${author.name} mengubah ${author.count} isian RAB${shown ? `: ${shown}${more}` : ''}`;
}
