import React, { useCallback, useMemo, useState } from 'react';
import { AlertTriangle, Camera, ClipboardList, CloudRain, HardHat, Plus, Search, Users } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { engine } from '../../context/cloudStore';
import { useFieldReports } from '../../hooks/useFieldReports';
import { useCalculatorValues } from '../../hooks/usePersistentCalculatorState';
import { canManageReport, workforceTotal } from '../../services/cloud/fieldReports';
import { canReportRole, ROLE_LABELS } from '../../services/cloud/identity';
import { SCHEDULE_KEYS, readProgress, scheduleCategories } from '../../utils/scheduleAnalytics';
import { formatRelativeTime } from '../../utils/activity';
import { FieldReportEditor } from './FieldReportEditor';
import { FieldReportDetail } from './FieldReportDetail';
import { DAY_PARTS, WEATHER_BY_VALUE, applyOpname, dayParts, formatPct, monthLabel, opnameApplied, opnameTotal } from './reportFormat';
import { confirmDialog } from '../../utils/confirm';

const FILTERS = [
  ['all', 'Semua'],
  ['harian', 'Harian'],
  ['mingguan', 'Mingguan'],
];

function Stat({ icon: Icon, label, value, tone = 'text-paper-900', className = '' }) {
  return (
    <div className={`rounded-2xl border border-paper-200 bg-white px-3.5 py-2.5 ${className}`}>
      <p className="text-xs uppercase tracking-wide text-paper-500 flex items-center gap-1">
        <Icon className="w-3 h-3" /> {label}
      </p>
      <p className={`font-heading text-lg font-bold ${tone}`}>{value}</p>
    </div>
  );
}

/**
 * Tab Laporan Lapangan: laporan harian/mingguan + foto + opname, per proyek aktif.
 * Dibuat Editor/Master atau Tim Lapangan proyek; diubah/dihapus oleh penulisnya atau Master.
 */
export function FieldReportsView() {
  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-16">
      <FieldReportsViewContent />
    </div>
  );
}

function FieldReportsViewContent() {
  const { state, activeLibraryId: activeDocId, activeProject, activeRole, isMaster, authUser, canEdit, scheduleConfig, showToast, setActiveTab } = useBoQ();
  const isSaved = Boolean(activeDocId && activeProject && activeProject.status !== 'draft');
  const { reports, loading, error } = useFieldReports(isSaved ? activeDocId : null);
  const canReport = canReportRole(activeRole);
  const uid = authUser?.uid || null;

  const durationWeeks = scheduleConfig.durationWeeks || 12;
  const schedule = useMemo(
    () => ({ startDate: scheduleConfig.startDate || state.project.date || '', durationWeeks }),
    [scheduleConfig.startDate, state.project.date, durationWeeks]
  );
  const categories = useMemo(() => scheduleCategories(state.categories, scheduleConfig), [state.categories, scheduleConfig]);
  const progressKeys = useMemo(() => Array.from({ length: durationWeeks }, (_, i) => SCHEDULE_KEYS.progress(i + 1)), [durationWeeks]);
  const progressValues = useCalculatorValues(progressKeys);
  const progressByWeek = useMemo(() => readProgress(progressValues, durationWeeks), [progressValues, durationWeeks]);

  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // { report: object|null, type }
  const [viewingId, setViewingId] = useState(null);
  const viewing = reports.find((report) => report.id === viewingId) || null;

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return reports.filter(
      (report) =>
        (filter === 'all' || report.type === filter) &&
        (!needle || [report.work, report.materials, report.equipment, report.issues, report.by.name, report.date].join(' ').toLowerCase().includes(needle))
    );
  }, [reports, filter, query]);

  const groups = useMemo(() => {
    const out = [];
    for (const report of visible) {
      const label = monthLabel(report.date);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(report);
      else out.push({ label, items: [report] });
    }
    return out;
  }, [visible]);

  const stats = useMemo(() => {
    const daily = reports.filter((report) => report.type === 'harian');
    const weekly = reports.filter((report) => report.type === 'mingguan' && Object.keys(report.opname).length);
    const workforce = daily.reduce((sum, report) => sum + workforceTotal(report), 0);
    const rainy = new Set(daily.filter((report) => DAY_PARTS.some(([key]) => report.weather[key] === 'hujan')).map((report) => report.date)).size;
    const latestOpname = weekly.sort((a, b) => b.week - a.week || b.date.localeCompare(a.date))[0] || null;
    return {
      daily: daily.length,
      weekly: reports.length - daily.length,
      avgWorkforce: daily.length ? workforce / daily.length : 0,
      rainy,
      photos: reports.reduce((sum, report) => sum + report.photos.length, 0),
      latestOpname,
    };
  }, [reports]);

  const closeEditor = useCallback(() => setEditing(null), []);
  const closeDetail = useCallback(() => setViewingId(null), []);

  if (!activeDocId || !activeProject) {
    return (
      <EmptyState title="Belum ada proyek yang dibuka">
        Buka proyek dari{' '}
        <button type="button" onClick={() => setActiveTab('library')} className="font-semibold text-blueprint-700 underline">
          Library RAB
        </button>{' '}
        untuk melihat atau membuat laporan lapangan.
      </EmptyState>
    );
  }
  if (!isSaved) {
    return <EmptyState title="Proyek masih berupa draf">Simpan draf sebagai proyek di Library terlebih dahulu; laporan lapangan melekat pada proyek tersimpan.</EmptyState>;
  }

  const remove = async (report) => {
    const photos = report.photos.length;
    if (!(await confirmDialog({ title: `Hapus laporan ${report.type} tanggal ${report.date}?`, message: photos ? `${photos} foto di dalamnya ikut terhapus.` : '', confirmLabel: 'Hapus laporan', danger: true }))) return;
    try {
      await engine.deleteFieldReport(activeDocId, report);
      setViewingId(null);
      showToast('Laporan dihapus.', 'success');
    } catch (err) {
      showToast(`Gagal menghapus: ${err?.message || err}`, 'error');
    }
  };

  return (
    <div className="space-y-4 animate-fadeIn" data-testid="field-reports">
      <section className="rounded-3xl bg-white border border-paper-300 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-heading text-lg font-bold text-paper-900 flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-orange-600" /> Laporan Lapangan
            </h2>
            <p className="text-xs text-paper-600">
              Laporan harian &amp; mingguan proyek <strong>{state.project.name || 'tanpa nama'}</strong>: cuaca, tenaga kerja, pekerjaan, material, kendala, foto, dan opname progres.
            </p>
            <p className="text-xs text-paper-500 mt-1 flex items-center gap-1">
              <HardHat className="w-3.5 h-3.5" /> Peran Anda di proyek ini: <strong>{ROLE_LABELS[activeRole] || 'Peninjau'}</strong>
              {!canReport && ' — hanya melihat. Minta Master memberi peran Tim Lapangan atau Editor untuk melapor.'}
            </p>
          </div>
          {canReport && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setEditing({ report: null, type: 'harian' })} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold hover:bg-orange-700">
                <Plus className="w-4 h-4" /> Laporan harian
              </button>
              <button type="button" onClick={() => setEditing({ report: null, type: 'mingguan' })} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-orange-300 bg-orange-50 text-orange-800 text-xs font-bold hover:bg-orange-100">
                <Plus className="w-4 h-4" /> Laporan mingguan + opname
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <Stat icon={ClipboardList} label="Laporan" value={`${stats.daily} harian · ${stats.weekly} mingguan`} className="col-span-2 sm:col-span-1" />
          <Stat icon={Users} label="Rata-rata tenaga" value={`${stats.avgWorkforce.toFixed(1).replace('.', ',')} org/hari`} />
          <Stat icon={CloudRain} label="Hari hujan" value={stats.rainy} tone={stats.rainy ? 'text-blue-700' : 'text-paper-900'} />
          <Stat icon={Camera} label="Foto" value={stats.photos} />
          <Stat
            icon={HardHat}
            label="Opname terakhir"
            value={stats.latestOpname ? `Mg ${stats.latestOpname.week} · ${formatPct(opnameTotal(categories, stats.latestOpname.opname), 1)}` : '—'}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-paper-300 overflow-hidden" role="group" aria-label="Saring jenis laporan">
            {FILTERS.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`px-3 py-1.5 text-xs font-semibold ${filter === value ? 'bg-slate-900 text-white' : 'bg-white text-paper-700 hover:bg-paper-50'}`}>
                {label}
              </button>
            ))}
          </div>
          <label className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-paper-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari pekerjaan, material, kendala, pelapor…"
              aria-label="Cari laporan"
              data-native-undo
              className="w-full rounded-xl border border-paper-300 bg-white py-1.5 pl-8 pr-2 text-xs"
            />
          </label>
        </div>
      </section>

      {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">Laporan gagal dimuat: {error}</p>}

      {loading ? (
        <p className="text-xs text-paper-500 px-1">Memuat laporan…</p>
      ) : visible.length === 0 ? (
        <EmptyState title={reports.length ? 'Tidak ada laporan yang cocok' : 'Belum ada laporan lapangan'}>
          {reports.length ? 'Ubah saringan atau kata kunci pencarian.' : canReport ? 'Mulai dengan laporan harian pertama — bisa langsung dari HP di lokasi proyek.' : 'Laporan dari tim lapangan akan muncul di sini.'}
        </EmptyState>
      ) : (
        groups.map((group) => (
          <section key={group.label} className="space-y-2" aria-label={`Laporan ${group.label}`}>
            <h3 className="text-xs font-bold uppercase tracking-wide text-paper-500 px-1">{group.label}</h3>
            <ul className="space-y-2">
              {group.items.map((report) => (
                <li key={report.id}>
                  <ReportCard report={report} categories={categories} onOpen={() => setViewingId(report.id)} />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {editing && (
        <FieldReportEditor
          docId={activeDocId}
          report={editing.report}
          initialType={editing.type}
          categories={categories}
          schedule={schedule}
          progressByWeek={progressByWeek}
          showToast={showToast}
          onClose={closeEditor}
          onSaved={(id) => {
            setEditing(null);
            if (id) setViewingId(id);
          }}
        />
      )}
      {viewing && !editing && (
        <FieldReportDetail
          docId={activeDocId}
          report={viewing}
          project={state.project}
          categories={categories}
          canManage={canManageReport(viewing, { uid, isMaster })}
          canApply={canEdit}
          applied={opnameApplied(viewing, progressByWeek)}
          onApply={() => {
            applyOpname(viewing, progressByWeek);
            engine.logActivity({ type: 'edit.schedule', projectId: activeDocId, projectName: state.project.name || undefined, count: Object.keys(viewing.opname).length });
            showToast(`Opname minggu ke-${viewing.week} diterapkan ke Kurva S.`, 'success');
          }}
          onEdit={() => setEditing({ report: viewing, type: viewing.type })}
          onDelete={() => remove(viewing)}
          onClose={closeDetail}
          showToast={showToast}
        />
      )}
    </div>
  );
}

function EmptyState({ title, children }) {
  return (
    <div className="rounded-3xl border border-dashed border-paper-300 bg-white/70 p-8 text-center space-y-1.5">
      <ClipboardList className="w-8 h-8 mx-auto text-paper-400" />
      <p className="font-heading font-bold text-paper-800">{title}</p>
      <p className="text-xs text-paper-600 max-w-md mx-auto">{children}</p>
    </div>
  );
}

function ReportCard({ report, categories, onOpen }) {
  const { day, weekday, month } = dayParts(report.date);
  const total = workforceTotal(report);
  const isWeekly = report.type === 'mingguan';
  const opname = isWeekly ? opnameTotal(categories, report.opname) : null;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full text-left rounded-2xl bg-white border border-paper-300 hover:border-orange-300 hover:shadow-md transition-all p-3 sm:p-4 flex gap-3"
      aria-label={`Buka laporan ${isWeekly ? 'mingguan' : 'harian'} ${report.date}`}
    >
      <div className={`shrink-0 w-14 rounded-xl text-center py-1.5 ${isWeekly ? 'bg-orange-600 text-white' : 'bg-slate-900 text-white'}`}>
        <p className="text-xs uppercase opacity-80">{weekday}</p>
        <p className="font-heading text-xl font-bold leading-none">{day}</p>
        <p className="text-xs uppercase opacity-80">{month}</p>
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className={`px-2 py-0.5 rounded-md font-bold ${isWeekly ? 'bg-orange-100 text-orange-800' : 'bg-slate-100 text-slate-700'}`}>
            {isWeekly ? `Mingguan · mg ${report.week}` : 'Harian'}
          </span>
          {DAY_PARTS.map(([key, label]) => {
            const weather = WEATHER_BY_VALUE[report.weather[key]];
            if (!weather?.icon) return null;
            const Icon = weather.icon;
            return <Icon key={key} className={`w-3.5 h-3.5 ${weather.className}`} aria-label={`${label}: ${weather.label}`} />;
          })}
          {total > 0 && (
            <span className="inline-flex items-center gap-0.5 text-paper-600">
              <Users className="w-3.5 h-3.5" /> {total} org
            </span>
          )}
          {opname !== null && <span className="font-mono font-semibold text-orange-800">opname {formatPct(opname, 1)}</span>}
        </div>
        <p className="text-xs text-paper-800 line-clamp-2">{report.work || <span className="text-paper-400">Tanpa uraian pekerjaan</span>}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-paper-500">
          <span>
            {report.by.name || 'Anggota'} · {formatRelativeTime(report.updatedAt || report.createdAt)}
          </span>
          {report.photos.length > 0 && (
            <span className="inline-flex items-center gap-0.5">
              <Camera className="w-3 h-3" /> {report.photos.length} foto
            </span>
          )}
          {report.issues && (
            <span className="inline-flex items-center gap-0.5 text-amber-700">
              <AlertTriangle className="w-3 h-3" /> ada kendala
            </span>
          )}
        </div>
      </div>
    </button>
  );
}
