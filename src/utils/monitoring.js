/**
 * Pemantauan (murni): normalisasi error, pembatas laporan per sesi, pengelompokan untuk Master,
 * dan ambang kuota paket gratis Firebase.
 */

export const FREE_PLAN = Object.freeze({ connections: 100, downloadGbPerMonth: 10, storageGb: 1 });
export const ERROR_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const clip = (text, max) => {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

/** Pesan & jejak ringkas tanpa parameter URL (token/kode tidak ikut terkirim). */
export function normalizeError(error) {
  const raw = error instanceof Error ? error : { message: typeof error === 'string' ? error : error?.message || JSON.stringify(error ?? null) };
  const scrub = (text) => String(text || '').replace(/([?&#][^\s)'"]*)/g, '');
  const message = clip(scrub(raw.message || raw.name || 'Error tanpa pesan').trim() || 'Error tanpa pesan', 500);
  const stack = raw.stack
    ? clip(
        scrub(raw.stack)
          .split('\n')
          .slice(0, 8)
          .map((line) => line.trim())
          .join('\n'),
        2000
      )
    : '';
  return { message, stack };
}

/** Sidik error untuk deduplikasi: pesan + baris jejak pertama (tanpa angka baris/kolom). */
export const fingerprint = ({ message, stack }) => `${message}|${(String(stack || '').split('\n')[1] || '').trim().replace(/:\d+:\d+\)?$/, '')}`;

/**
 * Pembatas laporan: error yang sama hanya sekali per sesi, maksimal `limit` laporan per `windowMs`.
 * @returns {(report: { message, stack }, now?: number) => boolean} true = boleh dikirim
 */
export function createReportGate({ limit = 8, windowMs = 60 * 60 * 1000 } = {}) {
  const seen = new Set();
  const sent = [];
  return (report, now = Date.now()) => {
    const key = fingerprint(report);
    if (seen.has(key)) return false;
    while (sent.length && now - sent[0] > windowMs) sent.shift();
    if (sent.length >= limit) return false;
    seen.add(key);
    sent.push(now);
    return true;
  };
}

/**
 * Kelompok error untuk panel Master: per pesan, jumlah, pengguna, versi, terakhir.
 * @param {Array<{ id, at, message, stack, kind, version, uid, name, route }>} entries
 */
export function groupErrors(entries) {
  const groups = new Map();
  for (const entry of entries || []) {
    const key = fingerprint({ message: entry.message || '', stack: entry.stack || '' });
    const group = groups.get(key) || { key, message: entry.message, stack: entry.stack, kind: entry.kind, count: 0, users: new Set(), versions: new Set(), first: entry.at, last: entry.at, ids: [] };
    group.count += 1;
    if (entry.name || entry.uid) group.users.add(entry.name || entry.uid);
    if (entry.version) group.versions.add(entry.version);
    group.first = Math.min(group.first, entry.at);
    group.last = Math.max(group.last, entry.at);
    group.ids.push(entry.id);
    if (entry.at >= group.last) group.route = entry.route;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, users: [...group.users], versions: [...group.versions].sort() }))
    .sort((a, b) => b.last - a.last);
}

/** Status pemakaian koneksi serentak terhadap batas paket gratis. */
export function connectionStatus(count, limit = FREE_PLAN.connections) {
  const ratio = limit > 0 ? count / limit : 0;
  return { count, limit, ratio, level: ratio >= 0.9 ? 'kritis' : ratio >= 0.8 ? 'waspada' : 'aman' };
}

/** Byte → teks, mis. "12,4 MB". */
export function formatBytes(bytes) {
  if (!(bytes > 0)) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1).replace('.', ',')} ${units[unit]}`;
}
