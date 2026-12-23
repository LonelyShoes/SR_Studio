/**
 * Geometri Kurva S — fungsi murni, dipakai grafik di layar dan dokumen cetak.
 *
 * Satu titik = progres kumulatif di AKHIR minggu; minggu 0 = awal proyek (0%).
 */

const round = (value) => Math.round(value * 100) / 100;

/**
 * Titik kurva dari deret kumulatif mingguan, diawali 0% di minggu 0. Minggu tanpa nilai (null) dilewati.
 * @param {(number|null|undefined)[]} cumulative nilai minggu ke-1, ke-2, …
 * @returns {{ week: number, value: number }[]} kosong bila belum ada nilai
 */
export function curvePoints(cumulative) {
  const points = [];
  cumulative.forEach((value, index) => {
    if (value !== null && value !== undefined && Number.isFinite(value)) points.push({ week: index + 1, value });
  });
  return points.length ? [{ week: 0, value: 0 }, ...points] : [];
}

/** Minggu pertama saat rencana mencapai 100%, atau null bila tidak pernah. */
export function finishWeek(cumulative) {
  const index = cumulative.findIndex((value) => value >= 100 - 1e-6);
  return index === -1 ? null : index + 1;
}

/**
 * Path SVG halus yang melewati semua titik tanpa gelombang tambahan (interpolasi kubik monoton,
 * Fritsch–Carlson): kemiringan di tiap titik mengikuti segmen di kiri-kanannya, dan garis tidak pernah
 * turun atau melewati nilai data. Titik harus berurutan menurut x.
 * @param {{ x: number, y: number }[]} points
 */
export function monotonePath(points) {
  if (points.length < 2) return '';
  const last = points.length - 1;
  const width = [];
  const slope = [];
  for (let i = 0; i < last; i++) {
    width.push(points[i + 1].x - points[i].x);
    slope.push((points[i + 1].y - points[i].y) / width[i]);
  }
  const tangent = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === last) return slope[last - 1];
    const before = slope[i - 1];
    const after = slope[i];
    if (before * after <= 0) return 0;
    // Rata-rata harmonik berbobot: menjamin kurva tetap monoton di kedua segmen.
    const w1 = 2 * width[i] + width[i - 1];
    const w2 = width[i] + 2 * width[i - 1];
    return (w1 + w2) / (w1 / before + w2 / after);
  });
  let path = `M ${round(points[0].x)} ${round(points[0].y)}`;
  for (let i = 0; i < last; i++) {
    const third = width[i] / 3;
    const a = points[i];
    const b = points[i + 1];
    path += ` C ${round(a.x + third)} ${round(a.y + tangent[i] * third)}, ${round(b.x - third)} ${round(b.y - tangent[i + 1] * third)}, ${round(b.x)} ${round(b.y)}`;
  }
  return path;
}

/**
 * Penanda termin di kurva rencana; termin yang jatuh di minggu yang sama digabung.
 * @param {{ label: string, progress: number, plannedWeek: number|null }[]} rows
 */
export function termMarkers(rows, planCumulative) {
  const byWeek = new Map();
  for (const row of rows) {
    if (!row.plannedWeek) continue;
    const marker = byWeek.get(row.plannedWeek) || { week: row.plannedWeek, value: planCumulative[row.plannedWeek - 1], labels: [] };
    marker.labels.push(row.label);
    byWeek.set(row.plannedWeek, marker);
  }
  return [...byWeek.values()].sort((a, b) => a.week - b.week);
}

/** Posisi hari ini dalam minggu sejak mulai (mis. 3,5 = pertengahan minggu ke-4); null di luar jadwal. */
export function weeksElapsed(startDate, durationWeeks, now = new Date()) {
  const [year, month, day] = String(startDate).slice(0, 10).split('-').map(Number);
  const start = new Date(year, month - 1, day);
  const elapsed = (now - start) / (7 * 24 * 3600 * 1000);
  return elapsed >= 0 && elapsed <= durationWeeks ? elapsed : null;
}
