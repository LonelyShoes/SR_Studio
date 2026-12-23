import React, { useMemo } from 'react';
import { useBoQ } from '../../context/BoQContext';
import {
  Clock,
  Printer,
  RotateCcw,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
  FileSpreadsheet,
  Info,
  CalendarDays,
  Percent,
} from 'lucide-react';
import { formatNumber, formatRp, toRoman } from '../../utils/formatters';
import { ScheduleAdvanced } from './ScheduleAdvanced';
import { SCurveChart, SCurveLegend } from './SCurveChart';
import { useCalculatorValues } from '../../hooks/usePersistentCalculatorState';
import { SCHEDULE_KEYS, overallActualSeries, paymentSchedule, readCosts, readProgress } from '../../utils/scheduleAnalytics';
import { finishWeek, weeksElapsed } from '../../utils/sCurve';
import { useFieldReports } from '../../hooks/useFieldReports';
import { engine } from '../../context/cloudStore';
import { confirmDialog } from '../../utils/confirm';

export function ScheduleView() {
  const {
    state,
    subtotal,
    grandTotal,
    scheduleConfig,
    updateScheduleDuration,
    updateScheduleStartDate,
    updateCategorySchedule,
    updateActualProgress,
    resetScheduleToDefault,
    setScheduleModalOpen,
    setActiveTab,
    canEdit,
    activeLibraryId: activeDocId,
    activeProject,
    showToast,
  } = useBoQ();

  const durationWeeks = scheduleConfig.durationWeeks || 12;
  const startDateStr = scheduleConfig.startDate || state.project.date || new Date().toISOString().slice(0, 10);

  // Kategori aktif yang memiliki subtotal biaya > 0
  const activeCategories = useMemo(() => {
    const cats = Array.isArray(state?.categories) ? state.categories : [];
    const withCost = cats
      .map(cat => ({
        ...cat,
        subtotal: (Array.isArray(cat?.items) ? cat.items : []).reduce((s, it) => s + (Number(it?.harga) || 0) * (Number(it?.volume) || 0), 0)
      }))
      .filter(cat => cat.subtotal > 0);

    return withCost.length > 0
      ? withCost
      : cats.map(cat => ({
          ...cat,
          subtotal: (Array.isArray(cat?.items) ? cat.items : []).reduce((s, it) => s + (Number(it?.harga) || 0) * (Number(it?.volume) || 0), 0)
        }));
  }, [state?.categories]);

  // Kalkulasi Bobot (%) masing-masing kategori
  const categoriesWithWeight = useMemo(() => {
    return activeCategories.map((cat, idx) => {
      const weight = subtotal > 0 ? (cat.subtotal / subtotal) * 100 : 0;
      const sched = scheduleConfig.categorySchedules?.[cat.id] || {
        startWeek: 1,
        endWeek: durationWeeks
      };

      const startW = Math.max(1, Math.min(durationWeeks, sched.startWeek || 1));
      const endW = Math.max(startW, Math.min(durationWeeks, sched.endWeek || durationWeeks));
      const spanWeeks = Math.max(1, endW - startW + 1);
      const weeklyWeight = weight / spanWeeks;

      return {
        ...cat,
        index: idx,
        romanNo: toRoman(idx + 1),
        weight,
        startWeek: startW,
        endWeek: endW,
        spanWeeks,
        weeklyWeight
      };
    });
  }, [activeCategories, subtotal, scheduleConfig, durationWeeks]);

  // Kurva S lanjutan: laporan progres per pekerjaan & biaya aktual per minggu, termin (isian proyek).
  const advancedKeys = useMemo(() => {
    const keys = [SCHEDULE_KEYS.terms];
    for (let w = 1; w <= durationWeeks; w++) keys.push(SCHEDULE_KEYS.progress(w), SCHEDULE_KEYS.cost(w));
    return keys;
  }, [durationWeeks]);
  const advancedValues = useCalculatorValues(advancedKeys);
  const progressByWeek = useMemo(() => readProgress(advancedValues, durationWeeks), [advancedValues, durationWeeks]);
  const costByWeek = useMemo(() => readCosts(advancedValues, durationWeeks), [advancedValues, durationWeeks]);
  // Opname dari laporan lapangan mingguan (terbaru per minggu), untuk diterapkan Editor ke progres.
  const { reports: fieldReports } = useFieldReports(activeProject && activeProject.status !== 'draft' ? activeDocId : null);
  const fieldOpname = useMemo(() => {
    const out = {};
    for (const report of fieldReports) {
      if (report.type !== 'mingguan' || !Object.keys(report.opname).length) continue;
      const current = out[report.week];
      if (!current || report.date > current.date || (report.date === current.date && report.updatedAt > current.updatedAt)) out[report.week] = report;
    }
    return out;
  }, [fieldReports]);

  // Bila ada laporan per pekerjaan, progres total tertimbang menggantikan input mingguan tunggal.
  const categorySeries = useMemo(
    () => overallActualSeries(categoriesWithWeight, progressByWeek, durationWeeks),
    [categoriesWithWeight, progressByWeek, durationWeeks]
  );

  // Kalkulasi Rencana Mingguan & Kumulatif
  const scheduleData = useMemo(() => {
    const weeks = [];
    let runningPlannedCum = 0;
    let runningActualCum = 0;
    let hasActualData = false;

    // Kalkulasi tanggal tiap minggu
    const startDateObj = new Date(startDateStr);

    for (let w = 1; w <= durationWeeks; w++) {
      // Sum rencana minggu ke-w
      let planWeekly = 0;
      categoriesWithWeight.forEach(cat => {
        if (w >= cat.startWeek && w <= cat.endWeek) {
          planWeekly += cat.weeklyWeight;
        }
      });

      runningPlannedCum += planWeekly;

      // Adjust rounding pada minggu terakhir agar tepat 100%
      if (w === durationWeeks && Math.abs(runningPlannedCum - 100) < 0.5) {
        planWeekly += (100 - runningPlannedCum);
        runningPlannedCum = 100;
      }

      // Input aktual minggu ke-w
      const actualVal = scheduleConfig.actualProgress?.[w];
      let actualWeekly = null;
      let actualCum = null;
      let deviasi = null;

      if (categorySeries) {
        const cum = categorySeries[w - 1];
        if (cum !== null) {
          actualWeekly = cum - runningActualCum;
          runningActualCum = cum;
          actualCum = cum;
          deviasi = actualCum - runningPlannedCum;
          hasActualData = true;
        }
      } else if (actualVal !== undefined && actualVal !== null && actualVal !== '') {
        actualWeekly = parseFloat(actualVal) || 0;
        runningActualCum += actualWeekly;
        actualCum = runningActualCum;
        deviasi = actualCum - runningPlannedCum;
        hasActualData = true;
      }

      // Hitung range tanggal minggu
      const wStart = new Date(startDateObj);
      wStart.setDate(wStart.getDate() + (w - 1) * 7);
      const wEnd = new Date(wStart);
      wEnd.setDate(wEnd.getDate() + 6);

      const dateLabel = `${wStart.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })} - ${wEnd.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}`;

      weeks.push({
        weekNum: w,
        dateLabel,
        planWeekly,
        planCum: Math.min(100, runningPlannedCum),
        actualWeekly,
        actualCum,
        deviasi
      });
    }

    return { weeks, hasActualData };
  }, [categoriesWithWeight, durationWeeks, startDateStr, scheduleConfig.actualProgress, categorySeries]);

  // Target Tanggal Selesai (PHO)
  const targetCompletionDate = useMemo(() => {
    try {
      const d = new Date(startDateStr);
      d.setDate(d.getDate() + (durationWeeks * 7) - 1);
      return d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      });
    } catch (e) {
      return '-';
    }
  }, [startDateStr, durationWeeks]);

  // Deviasi Terakhir
  const latestDeviasi = useMemo(() => {
    const filled = scheduleData.weeks.filter(w => w.deviasi !== null);
    if (filled.length === 0) return null;
    return filled[filled.length - 1];
  }, [scheduleData]);

  // Termin mengikuti pengaturan di "Termin & arus kas", bukan persentase tetap.
  const termRows = useMemo(
    () => paymentSchedule({ terms: advancedValues[SCHEDULE_KEYS.terms], contractValue: grandTotal, planCum: scheduleData.weeks.map((w) => w.planCum), actualCum: null }).rows,
    [advancedValues, grandTotal, scheduleData.weeks]
  );
  const planFinish = useMemo(() => finishWeek(scheduleData.weeks.map((w) => w.planCum)), [scheduleData.weeks]);
  const today = weeksElapsed(startDateStr, durationWeeks);
  // Tanpa laporan, kartu progres menunjuk rencana minggu yang sedang berjalan.
  const currentWeek = scheduleData.weeks[today === null ? 0 : Math.min(durationWeeks - 1, Math.floor(today))];

  return (
    <div className="space-y-6 pt-6 pb-20 max-w-7xl mx-auto px-2 sm:px-4">

      {/* ==================== 1. EXECUTIVE HERO BANNER ==================== */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-900 text-white p-5 sm:p-7 border border-slate-800 shadow-2xl">
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-blue-600/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-heading font-black tracking-tight text-white">
              Kurva S & Jadwal Pelaksanaan Proyek
            </h1>

            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
              Distribusi bobot terintegrasi langsung dari BoQ. Susun waktu pelaksanaan tiap divisi, pantau progres fisik mingguan, dan cetak dokumen resmi berkop SR Studio.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-400">
              <span className="flex items-center gap-1.5 font-medium text-slate-300">
                <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
                Proyek: {state.project.name || 'Proyek Belum Dinamai'}
              </span>
              <span>&bull;</span>
              <span>Klien: {state.project.client || '-'}</span>
              <span>&bull;</span>
              <span>Total RAB: {formatRp(grandTotal)}</span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setScheduleModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs shadow-lg shadow-blue-900/40 transition-all transform hover:-translate-y-0.5"
            >
              <Printer className="w-4 h-4" />
              <span>Cetak Jadwal & Kurva S</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                if (await confirmDialog({ title: 'Susun ulang jadwal?', message: 'Rentang minggu tiap divisi dikembalikan ke urutan standar, dan realisasi mingguan yang sudah diisi di tabel jadwal dihapus.', confirmLabel: 'Susun ulang', danger: true })) resetScheduleToDefault();
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-medium text-xs border border-slate-700 transition-all"
              title="Kembalikan rentang minggu tiap divisi ke urutan standar"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Susun ulang jadwal</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('boq')}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-medium text-xs border border-slate-700 transition-all"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Buka RAB</span>
            </button>
          </div>
        </div>
      </div>

      {/* ==================== 2. EXECUTIVE KPI CARDS & TIME CONFIG ==================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">

        {/* Card 1: Durasi Pelaksanaan */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-paper-300 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Durasi Proyek</span>
            <div className="w-8 h-8 shrink-0 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl sm:text-3xl font-black font-mono text-slate-900">{durationWeeks}</span>
              <span className="text-xs font-bold text-slate-600 uppercase">Minggu</span>
            </div>
            <p className="text-xs text-slate-500 font-mono mt-0.5">
              Setara {durationWeeks * 7} Hari Kalender
            </p>
          </div>

          {/* Durasi Quick Switch */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-xs text-slate-600">Pilihan Cepat:</span>
            <div className="inline-flex gap-1">
              {[8, 12, 16, 24].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => updateScheduleDuration(w)}
                  className={`px-1.5 py-0.5 rounded text-xs font-mono font-bold transition-colors ${
                    durationWeeks === w
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {w}M
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Card 2: Periode Kalender */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-paper-300 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Target Waktu (PHO)</span>
            <div className="w-8 h-8 shrink-0 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
              <CalendarDays className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <span className="text-sm sm:text-base font-bold text-slate-900 block truncate">
              {targetCompletionDate}
            </span>
            <p className="text-xs text-slate-500 mt-0.5">
              Mulai: {new Date(startDateStr).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}
            </p>
          </div>

          {/* Start Date Picker Input */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-xs text-slate-600">Mulai Kerja:</span>
            <input
              type="date"
              value={startDateStr}
              onChange={(e) => updateScheduleStartDate(e.target.value)}
              className="text-xs font-mono text-slate-700 bg-slate-50 px-2 py-0.5 rounded border border-slate-200 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Card 3: Rencana vs Aktual Terakhir */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-paper-300 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Progres Fisik</span>
            <div className="w-8 h-8 shrink-0 rounded-xl bg-indigo-500/10 text-indigo-600 flex items-center justify-center">
              <Percent className="w-4 h-4" />
            </div>
          </div>

          <div className="my-2">
            <div className="flex items-baseline gap-3">
              <div>
                <span className="text-xs text-slate-600 block uppercase font-mono">Rencana</span>
                <span className="text-xl sm:text-2xl font-black font-mono text-blue-600">
                  {formatNumber((latestDeviasi || currentWeek)?.planCum, 2)}%
                </span>
              </div>
              <span className="text-slate-300 text-xl font-light">/</span>
              <div>
                <span className="text-xs text-slate-600 block uppercase font-mono">Aktual</span>
                <span className="text-xl sm:text-2xl font-black font-mono text-emerald-700">
                  {latestDeviasi ? `${formatNumber(latestDeviasi.actualCum, 2)}%` : '–'}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-mono">
            <span>{latestDeviasi ? 'Laporan terakhir:' : 'Minggu berjalan:'}</span>
            <span className="font-bold text-slate-800">
              Minggu ke-{(latestDeviasi || currentWeek)?.weekNum}
            </span>
          </div>
        </div>

        {/* Card 4: Deviasi Waktu (Ahead/Behind) */}
        <div className="bg-white rounded-2xl p-4 sm:p-5 border border-paper-300 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Status Deviasi Waktu</span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              !latestDeviasi || latestDeviasi.deviasi === 0
                ? 'bg-blue-500/10 text-blue-600'
                : latestDeviasi.deviasi > 0
                ? 'bg-emerald-500/10 text-emerald-600'
                : 'bg-rose-500/10 text-rose-600'
            }`}>
              {!latestDeviasi ? (
                <Clock className="w-4 h-4" />
              ) : latestDeviasi.deviasi === 0 ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : latestDeviasi.deviasi > 0 ? (
                <ArrowUpRight className="w-4 h-4" />
              ) : (
                <ArrowDownRight className="w-4 h-4" />
              )}
            </div>
          </div>

          <div className="my-2">
            {!latestDeviasi ? (
              <div>
                <span className="text-base sm:text-lg font-black text-slate-800">Belum ada progres</span>
                <p className="text-xs text-slate-500 mt-0.5">Isi progres aktual untuk melihat deviasi</p>
              </div>
            ) : latestDeviasi.deviasi > 0 ? (
              <div>
                <span className="text-xl sm:text-2xl font-black font-mono text-emerald-700">
                  +{formatNumber(latestDeviasi.deviasi, 2)}%
                </span>
                <p className="text-xs text-emerald-700 font-semibold mt-0.5">Proyek Lebih Cepat (Ahead)</p>
              </div>
            ) : latestDeviasi.deviasi < 0 ? (
              <div>
                <span className="text-xl sm:text-2xl font-black font-mono text-rose-600">
                  {formatNumber(latestDeviasi.deviasi, 2)}%
                </span>
                <p className="text-xs text-rose-700 font-semibold mt-0.5">Proyek Terlambat (Behind)</p>
              </div>
            ) : (
              <div>
                <span className="text-xl sm:text-2xl font-black font-mono text-blue-600">0.00%</span>
                <p className="text-xs text-blue-700 font-semibold mt-0.5">Tepat Sesuai Rencana</p>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Toleransi Kritis: &plusmn;5%</span>
            <span className="text-slate-600 font-mono">Standar PU</span>
          </div>
        </div>

      </div>

      {/* ==================== 3. GRAFIK KURVA S ==================== */}
      <div className="bg-white rounded-3xl p-4 sm:p-7 border border-paper-300 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-4">
          <div>
            <h2 className="text-base sm:text-lg font-heading font-black text-slate-900">Kurva S pelaksanaan pekerjaan</h2>
            <p className="text-xs text-slate-600 mt-0.5">Progres kumulatif di akhir tiap minggu, dalam persen bobot biaya.</p>
          </div>
          <SCurveLegend />
        </div>

        <SCurveChart weeks={scheduleData.weeks} termRows={termRows} today={today} contractValue={grandTotal} />

        {planFinish !== null && planFinish < durationWeeks && (
          <p className="mt-3 flex items-start gap-2 text-xs text-slate-700" data-testid="s-curve-note">
            <Info className="w-4 h-4 shrink-0 text-amber-600" />
            <span>
              Rencana sudah 100% di minggu ke-{planFinish}, sedangkan durasi proyek {durationWeeks} minggu. Atur minggu mulai dan selesai
              tiap divisi di tabel bawah, atau sesuaikan durasinya.
            </span>
          </p>
        )}
      </div>

      {/* ==================== 4. TIME SCHEDULE MATRIX & GANTT TABLE ==================== */}
      <div className="bg-white rounded-3xl p-5 sm:p-7 border border-paper-300 shadow-xl">

        {/* Table Controls Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h3 className="text-base sm:text-lg font-heading font-black text-slate-900 flex items-center gap-2">
              Matriks Penjadwalan Kerja & Distribusi Bobot
              <span className="px-2 py-0.5 rounded text-xs font-mono uppercase bg-slate-100 text-slate-700">
                {categoriesWithWeight.length} Divisi Aktif
              </span>
            </h3>
            <p className="text-xs text-slate-500">
              Atur minggu mulai dan selesai tiap divisi. Sistem membagi bobot secara proporsional dan menjamin kumulatif tepat 100%.
            </p>
          </div>

          {/* Quick Info & Helper */}
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-medium text-xs">
              <Info className="w-3.5 h-3.5" />
              {categorySeries ? 'Realisasi dihitung dari progres per pekerjaan (Kurva S lanjutan di bawah)' : 'Ketik realisasi mingguan di baris tabel bawah'}
            </span>
          </div>
        </div>

        {/* Scrollable Matrix Table */}
        <div className="overflow-x-auto custom-scrollbar mt-4">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white font-heading uppercase text-xs tracking-wider">
                <th className="py-2.5 px-2 border-r border-slate-800 text-center w-10 sticky left-0 z-10 bg-slate-900">No</th>
                <th className="py-2.5 px-3 border-r border-slate-800 text-left min-w-[200px] sticky left-10 z-10 bg-slate-900">Uraian Divisi Pekerjaan</th>
                <th className="py-2.5 px-2.5 border-r border-slate-800 text-right w-20 sticky left-[250px] z-10 bg-slate-900">Bobot (%)</th>
                <th className="py-2.5 px-2 border-r border-slate-800 text-center w-24">Rentang Waktu</th>

                {/* Kolom Minggu W1 .. WN */}
                {scheduleData.weeks.map(w => (
                  <th key={w.weekNum} className="py-2 px-1.5 border-r border-slate-800 text-center min-w-[48px]">
                    <div className="font-bold font-mono">W{w.weekNum}</div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200">
              {categoriesWithWeight.map((cat) => {
                return (
                  <tr key={cat.id} className="hover:bg-slate-50 transition-colors">
                    {/* No */}
                    <td className="py-2 px-2 text-center border-r border-slate-200 font-mono font-bold text-slate-600 sticky left-0 bg-white z-10">
                      {cat.romanNo}
                    </td>

                    {/* Uraian Pekerjaan */}
                    <td className="py-2 px-3 border-r border-slate-200 font-semibold text-slate-900 sticky left-10 bg-white z-10 truncate max-w-[220px]">
                      {cat.name}
                    </td>

                    {/* Bobot % */}
                    <td className="py-2 px-2.5 border-r border-slate-200 text-right font-mono font-bold text-blue-600 sticky left-[250px] bg-white z-10">
                      {formatNumber(cat.weight, 2)}%
                    </td>

                    {/* Start & End Week Selectors */}
                    <td className="py-1.5 px-1.5 border-r border-slate-200 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <select
                          value={cat.startWeek}
                          onChange={(e) => updateCategorySchedule(cat.id, e.target.value, cat.endWeek)}
                          className="bg-slate-100 border border-slate-300 rounded text-xs font-mono px-1 py-0.5 focus:outline-none focus:border-blue-500"
                        >
                          {Array.from({ length: durationWeeks }, (_, i) => i + 1).map(w => (
                            <option key={w} value={w}>W{w}</option>
                          ))}
                        </select>
                        <span className="text-slate-600 font-light">-</span>
                        <select
                          value={cat.endWeek}
                          onChange={(e) => updateCategorySchedule(cat.id, cat.startWeek, e.target.value)}
                          className="bg-slate-100 border border-slate-300 rounded text-xs font-mono px-1 py-0.5 focus:outline-none focus:border-blue-500"
                        >
                          {Array.from({ length: durationWeeks }, (_, i) => i + 1).map(w => (
                            <option key={w} value={w} disabled={w < cat.startWeek}>W{w}</option>
                          ))}
                        </select>
                      </div>
                    </td>

                    {/* Gantt Bar Cells across weeks */}
                    {scheduleData.weeks.map(w => {
                      const isActive = w.weekNum >= cat.startWeek && w.weekNum <= cat.endWeek;

                      return (
                        <td
                          key={w.weekNum}
                          className={`py-1.5 px-1 text-center border-r border-slate-200 font-mono text-xs transition-colors ${
                            isActive
                              ? 'bg-blue-50/80 font-bold text-blue-900'
                              : 'text-slate-500'
                          }`}
                        >
                          {isActive ? (
                            <div className="py-1 rounded bg-blue-500/20 text-blue-700 border border-blue-500/30">
                              {formatNumber(cat.weeklyWeight, 2)}%
                            </div>
                          ) : (
                            <span>-</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>

            {/* Table Summary & Actual Tracking Rows */}
            <tfoot className="border-t-2 border-slate-900 font-bold">

              {/* Row 1: Rencana Mingguan (%) */}
              <tr className="bg-slate-100 text-slate-900">
                <td colSpan={2} className="py-2 px-3 text-right uppercase sticky left-0 bg-slate-100 z-10 border-r border-slate-300">
                  Rencana Mingguan (%) :
                </td>
                <td className="py-2 px-2.5 text-right font-mono text-blue-600 sticky left-[250px] bg-slate-100 z-10 border-r border-slate-300">
                  100.00%
                </td>
                <td className="border-r border-slate-300 bg-slate-100"></td>
                {scheduleData.weeks.map(w => (
                  <td key={w.weekNum} className="py-2 px-1 text-center font-mono text-slate-800 border-r border-slate-300 text-xs">
                    {formatNumber(w.planWeekly, 2)}%
                  </td>
                ))}
              </tr>

              {/* Row 2: Kumulatif Rencana (%) */}
              <tr className="bg-blue-50 text-blue-950">
                <td colSpan={2} className="py-2 px-3 text-right uppercase sticky left-0 bg-blue-50 z-10 border-r border-slate-300">
                  Kumulatif Rencana (%) :
                </td>
                <td className="py-2 px-2.5 text-right font-mono text-blue-700 sticky left-[250px] bg-blue-50 z-10 border-r border-slate-300">
                  100.00%
                </td>
                <td className="border-r border-slate-300 bg-blue-50"></td>
                {scheduleData.weeks.map(w => (
                  <td key={w.weekNum} className="py-2 px-1 text-center font-mono font-black text-blue-700 border-r border-slate-300 text-xs">
                    {formatNumber(w.planCum, 2)}%
                  </td>
                ))}
              </tr>

              {/* Row 3: Realisasi Mingguan (%) Input */}
              <tr className="bg-emerald-50 text-emerald-950">
                <td colSpan={2} className="py-2 px-3 text-right uppercase sticky left-0 bg-emerald-50 z-10 border-r border-slate-300">
                  {categorySeries ? 'Realisasi Mingguan (dari progres per pekerjaan) :' : 'Input Realisasi Fisik Mingguan (%) :'}
                </td>
                <td className="py-2 px-2.5 text-right font-mono text-emerald-700 sticky left-[250px] bg-emerald-50 z-10 border-r border-slate-300">
                  {latestDeviasi && latestDeviasi.actualCum !== null ? latestDeviasi.actualCum.toFixed(2) : '0.00'}%
                </td>
                <td className="border-r border-slate-300 bg-emerald-50"></td>
                {scheduleData.weeks.map(w => (
                  <td key={w.weekNum} className="py-1 px-1 text-center border-r border-slate-300">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      placeholder="0.00"
                      value={categorySeries ? (w.actualWeekly === null ? '' : w.actualWeekly.toFixed(2)) : scheduleConfig.actualProgress?.[w.weekNum] ?? ''}
                      readOnly={Boolean(categorySeries)}
                      title={categorySeries ? 'Dihitung dari progres per pekerjaan (Kurva S lanjutan)' : undefined}
                      onChange={(e) => updateActualProgress(w.weekNum, e.target.value)}
                      className="w-full text-center font-mono font-bold text-xs bg-white border border-emerald-300 rounded py-1 px-0.5 focus:outline-none focus:ring-1 focus:ring-emerald-500 text-emerald-900"
                    />
                  </td>
                ))}
              </tr>

              {/* Row 4: Kumulatif Realisasi (%) */}
              <tr className="bg-emerald-100/70 text-emerald-950">
                <td colSpan={2} className="py-2 px-3 text-right uppercase sticky left-0 bg-emerald-100/70 z-10 border-r border-slate-300">
                  Kumulatif Realisasi (%) :
                </td>
                <td className="py-2 px-2.5 text-right font-mono text-emerald-800 sticky left-[250px] bg-emerald-100/70 z-10 border-r border-slate-300">
                  {latestDeviasi && latestDeviasi.actualCum !== null ? latestDeviasi.actualCum.toFixed(2) : '0.00'}%
                </td>
                <td className="border-r border-slate-300 bg-emerald-100/70"></td>
                {scheduleData.weeks.map(w => (
                  <td key={w.weekNum} className="py-2 px-1 text-center font-mono font-black text-emerald-800 border-r border-slate-300 text-xs">
                    {w.actualCum !== null ? `${formatNumber(w.actualCum, 2)}%` : '-'}
                  </td>
                ))}
              </tr>

              {/* Row 5: Deviasi Proyek (+/- %) */}
              <tr className="bg-slate-200 text-slate-950">
                <td colSpan={2} className="py-2 px-3 text-right uppercase sticky left-0 bg-slate-200 z-10 border-r border-slate-300">
                  Deviasi (+/- %) :
                </td>
                <td className="py-2 px-2.5 text-right font-mono sticky left-[250px] bg-slate-200 z-10 border-r border-slate-300">
                  {latestDeviasi ? (
                    <span className={latestDeviasi.deviasi >= 0 ? 'text-emerald-700 font-black' : 'text-rose-700 font-black'}>
                      {latestDeviasi.deviasi >= 0 ? `+${formatNumber(latestDeviasi.deviasi, 2)}%` : `${formatNumber(latestDeviasi.deviasi, 2)}%`}
                    </span>
                  ) : '-'}
                </td>
                <td className="border-r border-slate-300 bg-slate-200"></td>
                {scheduleData.weeks.map(w => (
                  <td
                    key={w.weekNum}
                    className={`py-2 px-1 text-center font-mono font-black border-r border-slate-300 text-xs ${
                      w.deviasi === null
                        ? 'text-slate-600'
                        : w.deviasi >= 0
                        ? 'text-emerald-700 bg-emerald-100/50'
                        : 'text-rose-700 bg-rose-100/50'
                    }`}
                  >
                    {w.deviasi !== null ? (w.deviasi >= 0 ? `+${formatNumber(w.deviasi, 2)}%` : `${formatNumber(w.deviasi, 2)}%`) : '-'}
                  </td>
                ))}
              </tr>

            </tfoot>
          </table>
        </div>

      </div>

      {/* ==================== 5. KURVA S LANJUTAN ==================== */}
      <ScheduleAdvanced
        categories={categoriesWithWeight}
        weeks={scheduleData.weeks}
        progressByWeek={progressByWeek}
        costByWeek={costByWeek}
        termsRaw={advancedValues[SCHEDULE_KEYS.terms]}
        actualSeries={categorySeries || scheduleData.weeks.map((w) => w.actualCum)}
        canEdit={canEdit}
        budget={subtotal}
        contractValue={grandTotal}
        fieldOpname={fieldOpname}
        onOpnameApplied={(report) => {
          engine.logActivity({ type: 'edit.schedule', projectId: activeDocId || undefined, projectName: state.project.name || undefined, count: Object.keys(report.opname).length });
          showToast(`Opname minggu ke-${report.week} diterapkan ke progres.`, 'success');
        }}
      />

    </div>
  );
}
