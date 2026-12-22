/**
 * Label & format bersama laporan lapangan (murni, tanpa React).
 */
import { Cloud, CloudDrizzle, CloudRain, Sun } from 'lucide-react';
import { calculatorStore } from '../../hooks/usePersistentCalculatorState';
import { SCHEDULE_KEYS } from '../../utils/scheduleAnalytics';

export const WEATHER_OPTIONS = Object.freeze([
  { value: '', label: '—' },
  { value: 'cerah', label: 'Cerah', icon: Sun, className: 'text-amber-500' },
  { value: 'berawan', label: 'Berawan', icon: Cloud, className: 'text-slate-500' },
  { value: 'gerimis', label: 'Gerimis', icon: CloudDrizzle, className: 'text-sky-500' },
  { value: 'hujan', label: 'Hujan', icon: CloudRain, className: 'text-blue-700' },
]);
export const WEATHER_BY_VALUE = Object.freeze(Object.fromEntries(WEATHER_OPTIONS.map((option) => [option.value, option])));
export const DAY_PARTS = Object.freeze([
  ['pagi', 'Pagi'],
  ['siang', 'Siang'],
  ['sore', 'Sore'],
]);

const parseDate = (iso) => new Date(`${iso}T00:00:00`);

/** "Senin, 2 Maret 2026" */
export const longDate = (iso) =>
  iso ? parseDate(iso).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '-';
/** "Maret 2026" (kelompok daftar) */
export const monthLabel = (iso) => (iso ? parseDate(iso).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }) : '-');
export const dayParts = (iso) => {
  const date = parseDate(iso);
  return {
    day: date.getDate(),
    weekday: date.toLocaleDateString('id-ID', { weekday: 'short' }),
    month: date.toLocaleDateString('id-ID', { month: 'short' }),
  };
};

/** Tanggal hari ini (zona waktu perangkat) sebagai YYYY-MM-DD. */
export function todayIso(now = new Date()) {
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().slice(0, 10);
}

export const reportTitle = (report) =>
  report.type === 'mingguan' ? `Laporan mingguan · minggu ke-${report.week || 1}` : 'Laporan harian';

/** Progres total tertimbang dari opname { [idKategori]: % } dengan bobot kategori. */
export function opnameTotal(categories, opname) {
  if (!opname || !Object.keys(opname).length) return null;
  return categories.reduce((sum, cat) => sum + (cat.weight * (opname[cat.id] ?? 0)) / 100, 0);
}

export const formatPct = (value, digits = 2) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : `${value.toFixed(digits).replace('.', ',')}%`;

export const formatBytes = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Opname sudah tercermin di progres Kurva S minggu itu? */
export function opnameApplied(report, progressByWeek) {
  const recorded = progressByWeek[report.week] || {};
  const keys = Object.keys(report.opname || {});
  return keys.length > 0 && keys.every((key) => recorded[key] === report.opname[key]);
}

/** Menerapkan opname laporan mingguan ke progres Kurva S minggu itu (isian proyek aktif). */
export function applyOpname(report, progressByWeek) {
  const next = { ...(progressByWeek[report.week] || {}), ...report.opname };
  calculatorStore.set(SCHEDULE_KEYS.progress(report.week), JSON.stringify(next));
}
