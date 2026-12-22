import React, { useMemo, useState } from 'react';
import { ClipboardList, Copy, HardHat, Plus, Trash2, Wallet, LineChart } from 'lucide-react';
import { applyOpname, opnameApplied, opnameTotal } from '../reports/reportFormat';
import { DecimalInput } from '../common/DecimalInput';
import { calculatorStore } from '../../hooks/usePersistentCalculatorState';
import {
  SCHEDULE_KEYS,
  cashFlow,
  categoryActualAt,
  categoryPlanPct,
  earnedValue,
  normalizeTerms,
  paymentSchedule,
} from '../../utils/scheduleAnalytics';
import { formatRp } from '../../utils/formatters';

const TABS = [
  { id: 'progress', label: 'Progres per pekerjaan', icon: ClipboardList },
  { id: 'cost', label: 'Biaya aktual vs rencana', icon: LineChart },
  { id: 'terms', label: 'Termin & arus kas', icon: Wallet },
];

const pct = (value, digits = 2) => (value === null || value === undefined ? '—' : `${value.toFixed(digits).replace('.', ',')}%`);
const ratio = (value) => (value === null || value === undefined ? '—' : value.toFixed(2).replace('.', ','));
const write = (key, value) => calculatorStore.set(key, value === undefined ? undefined : JSON.stringify(value));

/**
 * Kurva S lanjutan: laporan progres per pekerjaan (opname mingguan), nilai hasil vs biaya aktual,
 * termin pembayaran & arus kas. Data tersimpan per proyek (lihat utils/scheduleAnalytics.js).
 */
export function ScheduleAdvanced({ categories, weeks, progressByWeek, costByWeek, termsRaw, actualSeries, canEdit, budget, contractValue, fieldOpname = {}, onOpnameApplied }) {
  const [tab, setTab] = useState('progress');
  const durationWeeks = weeks.length;
  const reportedWeeks = Object.keys(progressByWeek).map(Number);
  const [week, setWeek] = useState(() => (reportedWeeks.length ? Math.max(...reportedWeeks) : 1));
  const currentWeek = Math.min(Math.max(1, week), durationWeeks || 1);

  const ids = categories.map((cat) => cat.id);
  const report = progressByWeek[currentWeek] || {};
  const carried = useMemo(() => categoryActualAt(progressByWeek, ids, currentWeek), [progressByWeek, ids, currentWeek]);
  const previous = useMemo(() => categoryActualAt(progressByWeek, ids, currentWeek - 1), [progressByWeek, ids, currentWeek]);
  const planCum = weeks.map((w) => w.planCum);
  const plannedTotal = planCum[currentWeek - 1] ?? 0;
  const actualTotal = categories.reduce((sum, cat) => sum + (cat.weight * (carried[cat.id] ?? 0)) / 100, 0);

  const setProgress = (catId, value) => {
    const next = { ...report };
    if (value === null) delete next[catId];
    else next[catId] = Math.min(100, Math.max(0, value));
    write(SCHEDULE_KEYS.progress(currentWeek), Object.keys(next).length ? next : undefined);
  };
  const copyPrevious = () => {
    const next = {};
    for (const catId of ids) if (previous[catId] !== null) next[catId] = previous[catId];
    write(SCHEDULE_KEYS.progress(currentWeek), Object.keys(next).length ? next : undefined);
  };

  // Opname terbaru dari laporan lapangan mingguan untuk minggu terpilih (persetujuan Editor).
  const opnameReport = fieldOpname[currentWeek] || null;
  const opnameDone = opnameReport ? opnameApplied(opnameReport, progressByWeek) : false;

  const ev = useMemo(() => earnedValue({ planCum, actualCum: actualSeries, costByWeek, budget }), [planCum, actualSeries, costByWeek, budget]);
  const latestEv = [...ev].reverse().find((row) => row.ev !== null || row.ac !== null) || null;

  const terms = normalizeTerms(termsRaw);
  const payments = useMemo(() => paymentSchedule({ terms, contractValue, planCum, actualCum: actualSeries }), [terms, contractValue, planCum, actualSeries]);
  const flow = useMemo(() => cashFlow({ planWeekly: weeks.map((w) => w.planWeekly), costBasis: budget, payments }), [weeks, budget, payments]);
  const saveTerms = (patch) => write(SCHEDULE_KEYS.terms, { ...terms, ...patch });
  const setTerm = (id, field, value) => saveTerms({ terms: terms.terms.map((term) => (term.id === id ? { ...term, [field]: value } : term)) });

  const input = 'w-20 text-right font-mono rounded border border-paper-300 bg-white py-1 px-1.5 text-[11px] disabled:bg-paper-100 disabled:text-paper-500';

  return (
    <section className="rounded-3xl bg-white border border-paper-300 shadow-sm overflow-hidden" aria-labelledby="schedule-advanced-title">
      <div className="p-4 sm:p-5 border-b border-paper-200 space-y-3">
        <div>
          <h2 id="schedule-advanced-title" className="font-heading text-base font-bold text-paper-900">
            Kurva S lanjutan
          </h2>
          <p className="text-xs text-paper-600">
            Opname progres per pekerjaan, nilai hasil vs biaya aktual, termin pembayaran &amp; arus kas.
            {!canEdit && ' Hanya melihat — isian butuh peran Editor di proyek ini.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Analisa Kurva S">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                tab === id ? 'bg-blueprint-700 text-white border-blueprint-700' : 'bg-white text-paper-700 border-paper-300 hover:bg-paper-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'progress' && (
        <div className="p-4 sm:p-5 space-y-3 text-xs" role="tabpanel" aria-label="Progres per pekerjaan">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <span className="text-paper-600">Laporan minggu ke-</span>
              <select
                value={currentWeek}
                onChange={(event) => setWeek(Number(event.target.value))}
                className="rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs"
                aria-label="Minggu laporan"
              >
                {weeks.map((w) => (
                  <option key={w.weekNum} value={w.weekNum}>
                    {w.weekNum} ({w.dateLabel}){progressByWeek[w.weekNum] ? ' ✓' : ''}
                  </option>
                ))}
              </select>
            </label>
            {canEdit && currentWeek > 1 && (
              <button type="button" onClick={copyPrevious} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-paper-300 hover:bg-paper-50 font-semibold">
                <Copy className="w-3.5 h-3.5" /> Salin dari minggu sebelumnya
              </button>
            )}
          </div>
          {opnameReport && (
            <div className={`flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 ${opnameDone ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-orange-200 bg-orange-50 text-orange-900'}`} role="status">
              <HardHat className="w-4 h-4 shrink-0" />
              <p className="flex-1 min-w-[200px]">
                Opname lapangan minggu ke-{currentWeek} dari <strong>{opnameReport.by.name || 'Tim Lapangan'}</strong> ({opnameReport.date}): total{' '}
                <strong>{pct(opnameTotal(categories, opnameReport.opname))}</strong>
                {opnameDone ? ' — sudah tercatat di progres.' : '.'}
              </p>
              {canEdit && !opnameDone && (
                <button
                  type="button"
                  onClick={() => {
                    applyOpname(opnameReport, progressByWeek);
                    onOpnameApplied?.(opnameReport);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-orange-600 text-white font-semibold hover:bg-orange-700"
                >
                  Terapkan opname
                </button>
              )}
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-paper-200">
            <table className="w-full min-w-[560px] text-[11px]">
              <thead className="bg-paper-50 text-paper-600">
                <tr>
                  <th className="text-left font-semibold px-2.5 py-1.5">Pekerjaan</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Bobot</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Rencana s.d. minggu ini</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Aktual kumulatif</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Deviasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-paper-100">
                {categories.map((cat) => {
                  const plan = categoryPlanPct(cat, currentWeek);
                  const own = report[cat.id];
                  const value = own ?? carried[cat.id];
                  const deviation = value === null || value === undefined ? null : value - plan;
                  return (
                    <tr key={cat.id}>
                      <td className="px-2.5 py-1.5">{cat.name}</td>
                      <td className="px-2.5 py-1.5 text-right font-mono">{pct(cat.weight)}</td>
                      <td className="px-2.5 py-1.5 text-right font-mono">{pct(plan)}</td>
                      <td className="px-2.5 py-1.5 text-right">
                        <span className="inline-flex items-center gap-1">
                          <DecimalInput
                            value={own ?? ''}
                            onValue={(next) => setProgress(cat.id, next)}
                            emptyValue={null}
                            maxDigits={2}
                            disabled={!canEdit}
                            placeholder={carried[cat.id] !== null ? String(carried[cat.id]).replace('.', ',') : '0'}
                            className={input}
                            aria-label={`Progres aktual ${cat.name} minggu ${currentWeek}`}
                          />
                          %
                        </span>
                      </td>
                      <td className={`px-2.5 py-1.5 text-right font-mono ${deviation === null ? '' : deviation < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {deviation === null ? '—' : `${deviation > 0 ? '+' : ''}${pct(deviation)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-paper-50 font-semibold">
                <tr>
                  <td className="px-2.5 py-1.5">Total tertimbang</td>
                  <td className="px-2.5 py-1.5 text-right font-mono">100%</td>
                  <td className="px-2.5 py-1.5 text-right font-mono">{pct(plannedTotal)}</td>
                  <td className="px-2.5 py-1.5 text-right font-mono">{pct(actualTotal)}</td>
                  <td className={`px-2.5 py-1.5 text-right font-mono ${actualTotal - plannedTotal < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {`${actualTotal - plannedTotal > 0 ? '+' : ''}${pct(actualTotal - plannedTotal)}`}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="text-[11px] text-paper-500">
            Isi progres kumulatif (% selesai) tiap pekerjaan. Kolom kosong memakai laporan terakhir sebelumnya (abu-abu). Progres total
            tertimbang bobot biaya menggantikan input progres mingguan tunggal pada grafik Kurva S.
          </p>
        </div>
      )}

      {tab === 'cost' && (
        <div className="p-4 sm:p-5 space-y-3 text-xs" role="tabpanel" aria-label="Biaya aktual vs rencana">
          {latestEv && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                ['Minggu terakhir', String(latestEv.week)],
                ['Nilai hasil (EV)', latestEv.ev === null ? '—' : formatRp(latestEv.ev)],
                ['SPI (jadwal)', ratio(latestEv.spi), latestEv.spi === null ? '' : latestEv.spi >= 1 ? 'text-emerald-700' : 'text-rose-700'],
                ['CPI (biaya)', ratio(latestEv.cpi), latestEv.cpi === null ? '' : latestEv.cpi >= 1 ? 'text-emerald-700' : 'text-rose-700'],
              ].map(([label, value, tone]) => (
                <div key={label} className="rounded-xl border border-paper-200 bg-paper-50 p-2.5">
                  <p className="text-[10px] uppercase tracking-wider text-paper-500 font-semibold">{label}</p>
                  <p className={`font-mono font-bold text-sm ${tone || 'text-paper-900'}`}>{value}</p>
                </div>
              ))}
            </div>
          )}
          <div className="overflow-x-auto rounded-xl border border-paper-200 max-h-[420px] overflow-y-auto">
            <table className="w-full min-w-[720px] text-[11px]">
              <thead className="bg-paper-50 text-paper-600 sticky top-0">
                <tr>
                  <th className="text-left font-semibold px-2.5 py-1.5">Minggu</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Rencana (PV)</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Nilai hasil (EV)</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Biaya minggu ini</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Biaya kumulatif (AC)</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">SPI</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">CPI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-paper-100">
                {ev.map((row) => (
                  <tr key={row.week}>
                    <td className="px-2.5 py-1">{row.week}</td>
                    <td className="px-2.5 py-1 text-right font-mono">{formatRp(row.pv)}</td>
                    <td className="px-2.5 py-1 text-right font-mono">{row.ev === null ? '—' : formatRp(row.ev)}</td>
                    <td className="px-2.5 py-1 text-right">
                      <DecimalInput
                        value={costByWeek[row.week] ?? ''}
                        onValue={(value) => write(SCHEDULE_KEYS.cost(row.week), value > 0 ? value : undefined)}
                        emptyValue={null}
                        maxDigits={0}
                        disabled={!canEdit}
                        placeholder="0"
                        className="w-28 text-right font-mono rounded border border-paper-300 bg-white py-1 px-1.5 text-[11px] disabled:bg-paper-100"
                        aria-label={`Biaya aktual minggu ${row.week}`}
                      />
                    </td>
                    <td className="px-2.5 py-1 text-right font-mono">{row.ac === null ? '—' : formatRp(row.ac)}</td>
                    <td className={`px-2.5 py-1 text-right font-mono ${row.spi === null ? '' : row.spi >= 1 ? 'text-emerald-700' : 'text-rose-700'}`}>{ratio(row.spi)}</td>
                    <td className={`px-2.5 py-1 text-right font-mono ${row.cpi === null ? '' : row.cpi >= 1 ? 'text-emerald-700' : 'text-rose-700'}`}>{ratio(row.cpi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-paper-500">
            Anggaran acuan = jumlah biaya langsung RAB ({formatRp(budget)}). EV = progres aktual × anggaran. SPI &lt; 1 berarti terlambat dari
            jadwal; CPI &lt; 1 berarti biaya aktual melebihi nilai pekerjaan yang sudah selesai.
          </p>
        </div>
      )}

      {tab === 'terms' && (
        <div className="p-4 sm:p-5 space-y-4 text-xs" role="tabpanel" aria-label="Termin dan arus kas">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5">
              <span className="text-paper-600">Uang muka</span>
              <DecimalInput value={terms.advance} onValue={(value) => saveTerms({ advance: value })} maxDigits={2} disabled={!canEdit} className={input} aria-label="Uang muka dalam persen" />%
            </label>
            <label className="flex items-center gap-1.5">
              <span className="text-paper-600">Retensi</span>
              <DecimalInput value={terms.retention} onValue={(value) => saveTerms({ retention: value })} maxDigits={2} disabled={!canEdit} className={input} aria-label="Retensi dalam persen" />%
            </label>
            <span className="text-paper-600">
              Nilai kontrak (Total RAB): <strong className="font-mono">{formatRp(contractValue)}</strong>
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-paper-200">
            <table className="w-full min-w-[820px] text-[11px]">
              <thead className="bg-paper-50 text-paper-600">
                <tr>
                  <th className="text-left font-semibold px-2.5 py-1.5">Termin</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Syarat progres</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Porsi</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Nilai bruto</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Potongan</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Dibayar</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Rencana</th>
                  <th className="text-right font-semibold px-2.5 py-1.5">Tercapai</th>
                  {canEdit && <th className="w-8" aria-label="Aksi" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-paper-100">
                {payments.advanceAmount > 0 && (
                  <tr className="bg-emerald-50/40">
                    <td className="px-2.5 py-1">Uang muka</td>
                    <td className="px-2.5 py-1 text-right">awal</td>
                    <td className="px-2.5 py-1 text-right font-mono">{pct(terms.advance, 0)}</td>
                    <td className="px-2.5 py-1 text-right font-mono">{formatRp(payments.advanceAmount)}</td>
                    <td className="px-2.5 py-1 text-right font-mono">—</td>
                    <td className="px-2.5 py-1 text-right font-mono">{formatRp(payments.advanceAmount)}</td>
                    <td className="px-2.5 py-1 text-right">minggu 1</td>
                    <td className="px-2.5 py-1 text-right">—</td>
                    {canEdit && <td />}
                  </tr>
                )}
                {payments.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-2.5 py-1">
                      {canEdit ? (
                        <input
                          value={row.label}
                          onChange={(event) => setTerm(row.id, 'label', event.target.value)}
                          className="w-28 rounded border border-paper-300 py-1 px-1.5 text-[11px]"
                          aria-label="Nama termin"
                        />
                      ) : (
                        row.label
                      )}
                    </td>
                    <td className="px-2.5 py-1 text-right">
                      <DecimalInput value={row.progress} onValue={(value) => setTerm(row.id, 'progress', value)} maxDigits={2} disabled={!canEdit} className={input} aria-label={`Syarat progres ${row.label}`} />%
                    </td>
                    <td className="px-2.5 py-1 text-right">
                      <DecimalInput value={row.percent} onValue={(value) => setTerm(row.id, 'percent', value)} maxDigits={2} disabled={!canEdit} className={input} aria-label={`Porsi ${row.label}`} />%
                    </td>
                    <td className="px-2.5 py-1 text-right font-mono">{formatRp(row.gross)}</td>
                    <td className="px-2.5 py-1 text-right font-mono" title="Retensi + potongan uang muka">
                      {formatRp(row.retention + row.advanceRecovery)}
                    </td>
                    <td className="px-2.5 py-1 text-right font-mono font-semibold">{formatRp(row.net)}</td>
                    <td className="px-2.5 py-1 text-right">{row.plannedWeek ? `minggu ${row.plannedWeek}` : '—'}</td>
                    <td className={`px-2.5 py-1 text-right ${row.actualWeek ? 'text-emerald-700 font-semibold' : 'text-paper-500'}`}>
                      {row.actualWeek ? `minggu ${row.actualWeek}` : 'belum'}
                    </td>
                    {canEdit && (
                      <td className="px-1 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => saveTerms({ terms: terms.terms.filter((term) => term.id !== row.id) })}
                          className="p-1 rounded text-paper-400 hover:text-red-600 hover:bg-red-50"
                          aria-label={`Hapus ${row.label}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {payments.retentionTotal > 0 && (
                  <tr className="bg-amber-50/40">
                    <td className="px-2.5 py-1" colSpan={5}>
                      Pengembalian retensi (setelah masa pemeliharaan)
                    </td>
                    <td className="px-2.5 py-1 text-right font-mono font-semibold">{formatRp(payments.retentionTotal)}</td>
                    <td className="px-2.5 py-1 text-right" colSpan={canEdit ? 3 : 2}>
                      di luar jadwal
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {canEdit ? (
              <button
                type="button"
                onClick={() =>
                  saveTerms({ terms: [...terms.terms, { id: `t${Date.now().toString(36)}`, label: `Termin ${terms.terms.length + 1}`, progress: 100, percent: 0 }] })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-paper-300 hover:bg-paper-50 font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Tambah termin
              </button>
            ) : (
              <span />
            )}
            {Math.abs(payments.totalPercent - 100) > 0.001 && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                Jumlah porsi termin {pct(payments.totalPercent, 2)} — seharusnya 100%.
              </p>
            )}
          </div>

          <div>
            <p className="font-semibold text-paper-800 mb-1">
              Arus kas rencana · kebutuhan modal kerja puncak:{' '}
              <span className="font-mono text-rose-700">{formatRp(flow.peakNeed)}</span>
              {flow.peakWeek ? ` (minggu ${flow.peakWeek})` : ''}
            </p>
            <div className="overflow-x-auto rounded-xl border border-paper-200 max-h-[360px] overflow-y-auto">
              <table className="w-full min-w-[520px] text-[11px]">
                <thead className="bg-paper-50 text-paper-600 sticky top-0">
                  <tr>
                    <th className="text-left font-semibold px-2.5 py-1.5">Minggu</th>
                    <th className="text-right font-semibold px-2.5 py-1.5">Kas keluar (biaya)</th>
                    <th className="text-right font-semibold px-2.5 py-1.5">Kas masuk (termin)</th>
                    <th className="text-right font-semibold px-2.5 py-1.5">Saldo kumulatif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-paper-100">
                  {flow.rows.map((row) => (
                    <tr key={row.week}>
                      <td className="px-2.5 py-1">{row.week}</td>
                      <td className="px-2.5 py-1 text-right font-mono">{formatRp(row.out)}</td>
                      <td className="px-2.5 py-1 text-right font-mono">{row.in ? formatRp(row.in) : '—'}</td>
                      <td className={`px-2.5 py-1 text-right font-mono ${row.balance < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {row.balance < 0 ? '−' : ''}
                        {formatRp(Math.abs(row.balance))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-paper-500 mt-1">
              Kas keluar = biaya langsung ({formatRp(budget)}) × bobot rencana mingguan. Kas masuk = uang muka &amp; termin bersih pada minggu
              rencana tercapainya syarat progres.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
