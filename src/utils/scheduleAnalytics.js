/**
 * Kurva S lanjutan — fungsi murni: progres aktual per pekerjaan, nilai hasil (earned value),
 * termin pembayaran, dan arus kas.
 *
 * Penyimpanan (per proyek, lewat kanal isian kalkulator yang dipertahankan SEMUA versi aplikasi —
 * codec jadwal versi ≤4.7 membuang field yang tidak dikenalnya):
 *   sr_calc_sched_prog_w<N>  JSON { <idKategori>: % kumulatif }   laporan progres minggu ke-N
 *   sr_calc_sched_cost_w<N>  JSON angka                            biaya aktual yang keluar di minggu ke-N
 *   sr_calc_sched_terms      JSON { advance, retention, terms: [{ id, label, progress, percent }] }
 * Kunci per minggu → dua orang yang melapor minggu berbeda tidak saling menimpa.
 */

export const SCHEDULE_KEYS = Object.freeze({
  progress: (week) => `sr_calc_sched_prog_w${week}`,
  cost: (week) => `sr_calc_sched_cost_w${week}`,
  terms: 'sr_calc_sched_terms',
});

const finite = (value, fallback = 0) => {
  const parsed = typeof value === 'number' ? value : parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const parse = (raw) => {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/** Rencana kumulatif (%) satu kategori di akhir minggu `week`: tersebar merata startWeek..endWeek. */
export function categoryPlanPct(category, week) {
  const span = Math.max(1, category.endWeek - category.startWeek + 1);
  return clamp(((week - category.startWeek + 1) / span) * 100, 0, 100);
}

/** Laporan progres per minggu: { [minggu]: { [idKategori]: % } } dari isian kalkulator. */
export function readProgress(values, durationWeeks) {
  const byWeek = {};
  for (let week = 1; week <= durationWeeks; week++) {
    const data = parse(values?.[SCHEDULE_KEYS.progress(week)]);
    if (!data || typeof data !== 'object') continue;
    const clean = {};
    for (const [catId, pct] of Object.entries(data)) {
      const number = finite(pct, NaN);
      if (Number.isFinite(number)) clean[catId] = clamp(number, 0, 100);
    }
    if (Object.keys(clean).length) byWeek[week] = clean;
  }
  return byWeek;
}

/** Biaya aktual per minggu: { [minggu]: Rp }. */
export function readCosts(values, durationWeeks) {
  const byWeek = {};
  for (let week = 1; week <= durationWeeks; week++) {
    const amount = finite(parse(values?.[SCHEDULE_KEYS.cost(week)]), NaN);
    if (Number.isFinite(amount) && amount >= 0) byWeek[week] = amount;
  }
  return byWeek;
}

/**
 * Progres kumulatif tiap kategori di minggu `week` — laporan terakhir ≤ minggu itu (dibawa maju).
 * @returns {{ [catId]: number|null }}
 */
export function categoryActualAt(progressByWeek, categoryIds, week) {
  const out = {};
  for (const catId of categoryIds) {
    let value = null;
    for (let w = week; w >= 1; w--) {
      const report = progressByWeek[w];
      if (report && report[catId] !== undefined) {
        value = report[catId];
        break;
      }
    }
    out[catId] = value;
  }
  return out;
}

/**
 * Progres total tertimbang (bobot biaya kategori) per minggu, null sebelum laporan pertama.
 * @param {Array<{ id: string, weight: number }>} categories bobot dalam % (jumlah 100)
 */
export function overallActualSeries(categories, progressByWeek, durationWeeks) {
  const reportedWeeks = Object.keys(progressByWeek).map(Number);
  if (reportedWeeks.length === 0) return null;
  const first = Math.min(...reportedWeeks);
  const last = Math.max(...reportedWeeks);
  const ids = categories.map((cat) => cat.id);
  const series = [];
  for (let week = 1; week <= durationWeeks; week++) {
    if (week < first || week > last) {
      series.push(null);
      continue;
    }
    const actual = categoryActualAt(progressByWeek, ids, week);
    series.push(categories.reduce((sum, cat) => sum + (cat.weight * (actual[cat.id] ?? 0)) / 100, 0));
  }
  return series;
}

/**
 * Nilai hasil per minggu: PV (rencana), EV (progres aktual × anggaran), AC (biaya aktual kumulatif),
 * SPI = EV/PV, CPI = EV/AC. Baris hanya terisi sampai minggu terakhir yang punya laporan / biaya.
 */
export function earnedValue({ planCum, actualCum, costByWeek, budget }) {
  const rows = [];
  let ac = 0;
  let lastReported = 0;
  planCum.forEach((_, index) => {
    if (actualCum?.[index] !== null && actualCum?.[index] !== undefined) lastReported = index + 1;
    if (costByWeek[index + 1] !== undefined) lastReported = Math.max(lastReported, index + 1);
  });
  for (let week = 1; week <= planCum.length; week++) {
    if (costByWeek[week] !== undefined) ac += costByWeek[week];
    const pv = (budget * planCum[week - 1]) / 100;
    const actualPct = actualCum?.[week - 1];
    const ev = actualPct === null || actualPct === undefined ? null : (budget * actualPct) / 100;
    rows.push({
      week,
      pv,
      ev,
      ac: week <= lastReported ? ac : null,
      spi: ev !== null && pv > 0 ? ev / pv : null,
      cpi: ev !== null && ac > 0 && week <= lastReported ? ev / ac : null,
    });
  }
  return rows;
}

/* ------------------------------------------------------------------ Termin pembayaran */

export const DEFAULT_TERMS = Object.freeze({
  advance: 0,
  retention: 5,
  terms: [
    { id: 't1', label: 'Termin I', progress: 25, percent: 25 },
    { id: 't2', label: 'Termin II', progress: 50, percent: 25 },
    { id: 't3', label: 'Termin III', progress: 75, percent: 25 },
    { id: 't4', label: 'Termin IV', progress: 100, percent: 25 },
  ],
});

export function normalizeTerms(raw) {
  const source = parse(raw);
  const value = source && typeof source === 'object' ? source : DEFAULT_TERMS;
  const terms = (Array.isArray(value.terms) ? value.terms : DEFAULT_TERMS.terms)
    .filter((term) => term && typeof term === 'object')
    .map((term, index) => ({
      id: String(term.id || `t${index + 1}`),
      label: String(term.label || `Termin ${index + 1}`).slice(0, 60),
      progress: clamp(finite(term.progress), 0, 100),
      percent: clamp(finite(term.percent), 0, 100),
    }))
    .sort((a, b) => a.progress - b.progress);
  return {
    advance: clamp(finite(value.advance), 0, 100),
    retention: clamp(finite(value.retention), 0, 100),
    terms,
  };
}

/**
 * Jadwal pembayaran: tiap termin cair saat progres mencapai syaratnya.
 * Uang muka dibayar di minggu 1 dan dipotong proporsional dari tiap termin; retensi ditahan dari tiap
 * termin dan dikembalikan setelah masa pemeliharaan (di luar jadwal pelaksanaan).
 * @param {{ terms: object, contractValue: number, planCum: number[], actualCum: (number|null)[] | null }} input
 */
export function paymentSchedule({ terms, contractValue, planCum, actualCum }) {
  const config = normalizeTerms(terms);
  const totalPercent = config.terms.reduce((sum, term) => sum + term.percent, 0);
  const weekReaching = (series, threshold) => {
    if (!series) return null;
    const index = series.findIndex((value) => value !== null && value + 1e-9 >= threshold);
    return index === -1 ? null : index + 1;
  };
  const rows = config.terms.map((term) => {
    const gross = (contractValue * term.percent) / 100;
    const retention = (gross * config.retention) / 100;
    const advanceRecovery = (gross * config.advance) / 100;
    return {
      ...term,
      gross,
      retention,
      advanceRecovery,
      net: gross - retention - advanceRecovery,
      plannedWeek: weekReaching(planCum, term.progress),
      actualWeek: weekReaching(actualCum, term.progress),
    };
  });
  const advanceAmount = (contractValue * config.advance) / 100;
  const retentionTotal = rows.reduce((sum, row) => sum + row.retention, 0);
  return { config, rows, totalPercent, advanceAmount, retentionTotal };
}

/**
 * Arus kas rencana per minggu: kas keluar = porsi biaya pelaksanaan sesuai rencana mingguan; kas masuk =
 * uang muka (minggu 1) + termin bersih di minggu rencananya. Saldo kumulatif terendah = kebutuhan modal kerja.
 */
export function cashFlow({ planWeekly, costBasis, payments }) {
  const inflow = new Array(planWeekly.length).fill(0);
  if (payments.advanceAmount > 0 && inflow.length) inflow[0] += payments.advanceAmount;
  for (const row of payments.rows) {
    if (row.plannedWeek) inflow[row.plannedWeek - 1] += row.net;
  }
  let balance = 0;
  let peakNeed = 0;
  let peakWeek = null;
  const rows = planWeekly.map((pct, index) => {
    const out = (costBasis * pct) / 100;
    balance += inflow[index] - out;
    if (balance < peakNeed) {
      peakNeed = balance;
      peakWeek = index + 1;
    }
    return { week: index + 1, out, in: inflow[index], balance };
  });
  return { rows, peakNeed: -peakNeed, peakWeek };
}

/**
 * Progres mingguan (tambahan % per minggu) bergaya `scheduleConfig.actualProgress` dari laporan per
 * pekerjaan, untuk konsumen lama (cetak jadwal, Excel). null bila belum ada laporan per pekerjaan.
 */
export function weeklyActualFromReports(categories, progressByWeek, durationWeeks) {
  const series = overallActualSeries(categories, progressByWeek, durationWeeks);
  if (!series) return null;
  const out = {};
  let previous = 0;
  series.forEach((cumulative, index) => {
    if (cumulative === null) return;
    out[index + 1] = Math.round((cumulative - previous) * 10000) / 10000;
    previous = cumulative;
  });
  return out;
}

/**
 * Pekerjaan (kategori RAB) yang dijadwalkan beserta bobot biaya & rentang minggunya — sama dengan
 * perhitungan tab Kurva S: kategori berbiaya > 0 (bila tidak ada, semua kategori).
 */
export function scheduleCategories(categories, scheduleConfig = {}) {
  const durationWeeks = scheduleConfig.durationWeeks || 12;
  const all = (Array.isArray(categories) ? categories : []).map((cat) => ({
    ...cat,
    subtotal: (Array.isArray(cat?.items) ? cat.items : []).reduce((sum, item) => sum + (Number(item?.harga) || 0) * (Number(item?.volume) || 0), 0),
  }));
  const withCost = all.filter((cat) => cat.subtotal > 0);
  const active = withCost.length ? withCost : all;
  const total = active.reduce((sum, cat) => sum + cat.subtotal, 0);
  return active.map((cat, index) => {
    const sched = scheduleConfig.categorySchedules?.[cat.id] || { startWeek: 1, endWeek: durationWeeks };
    const startWeek = Math.max(1, Math.min(durationWeeks, sched.startWeek || 1));
    const endWeek = Math.max(startWeek, Math.min(durationWeeks, sched.endWeek || durationWeeks));
    const spanWeeks = endWeek - startWeek + 1;
    const weight = total > 0 ? (cat.subtotal / total) * 100 : 0;
    return { ...cat, index, weight, startWeek, endWeek, spanWeeks, weeklyWeight: weight / spanWeeks };
  });
}

/** Minggu pelaksanaan (1..durasi) sebuah tanggal ISO relatif terhadap tanggal mulai jadwal. */
export function weekOfDate(startDate, date, durationWeeks = 52) {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const at = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(at)) return 1;
  const week = Math.floor((at - start) / (7 * 86400000)) + 1;
  return Math.max(1, Math.min(Math.max(1, durationWeeks), week));
}
