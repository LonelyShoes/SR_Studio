import React, { useCallback, useMemo, useState } from 'react';
import { ChevronRight, Download, PackageCheck, Search, Store, Truck, Wallet } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { useProcurement } from '../../hooks/useProcurement';
import { calculateMaterialTakeoff } from '../../utils/materialTakeoff';
import { PROCUREMENT_STATUS, buildProcurementRows, procurementSheetRows, procurementSummary, supplierRecap } from '../../utils/procurement';
import { canReportRole, ROLE_LABELS } from '../../services/cloud/identity';
import { MaterialProcurementModal } from './MaterialProcurementModal';
import { baseQtyText, deltaText, deltaTone, formatRupiah, priceText, qtyText } from './procurementFormat';
import { formatNumber } from '../../utils/formatters';

const loadXlsx = () => import('xlsx');

const GROUPS = [
  ['all', 'Semua kelompok'],
  ['semen_agregat', 'Semen & agregat'],
  ['besi_baja', 'Besi & baja'],
  ['dinding_lantai', 'Dinding & lantai'],
  ['finishing_mep', 'Finishing & MEP'],
];

function Stat({ icon: Icon, label, value, sub, tone = 'text-paper-900', className = '' }) {
  return (
    <div className={`rounded-2xl border border-paper-200 bg-white px-3.5 py-2.5 ${className}`}>
      <p className="text-xs uppercase tracking-wide text-paper-500 flex items-center gap-1">
        <Icon className="w-3 h-3" /> {label}
      </p>
      <p className={`font-heading text-lg font-bold ${tone}`}>{value}</p>
      {sub && <p className="text-xs text-paper-500">{sub}</p>}
    </div>
  );
}

function StatusChip({ status }) {
  const meta = PROCUREMENT_STATUS[status];
  return <span className={`inline-block px-2 py-0.5 rounded-md border text-xs font-bold whitespace-nowrap ${meta.className}`}>{meta.label}</span>;
}

/**
 * Tab Pengadaan: kebutuhan material dari BOM → penawaran pemasok, pesanan, penerimaan di lokasi.
 */
export function ProcurementView() {
  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-16">
      <ProcurementViewContent />
    </div>
  );
}

function ProcurementViewContent() {
  const { state, activeLibraryId: docId, activeProject, activeRole, authUser, canEdit, showToast, setActiveTab } = useBoQ();
  const isSaved = Boolean(docId && activeProject && activeProject.status !== 'draft');
  const { records, loading, error } = useProcurement(isSaved ? docId : null);
  const canReceive = canReportRole(activeRole);
  const uid = authUser?.uid || null;

  const takeoff = useMemo(() => calculateMaterialTakeoff(state, { cementPackWeight: 40 }), [state]);
  const rows = useMemo(() => buildProcurementRows(takeoff.materials, records), [takeoff.materials, records]);
  const summary = useMemo(() => procurementSummary(rows), [rows]);
  const recap = useMemo(() => supplierRecap(rows), [rows]);
  const suppliers = useMemo(() => recap.map((entry) => entry.supplier), [recap]);

  const [status, setStatus] = useState('all');
  const [group, setGroup] = useState('all');
  const [query, setQuery] = useState('');
  const [openKey, setOpenKey] = useState(null);
  const openRow = rows.find((row) => row.key === openKey) || null;
  const closeModal = useCallback(() => setOpenKey(null), []);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter(
      (row) =>
        (status === 'all' || row.status === status) &&
        (group === 'all' || row.group === group) &&
        (!needle || `${row.name} ${row.suppliers.join(' ')}`.toLowerCase().includes(needle))
    );
  }, [rows, status, group, query]);

  if (!docId || !activeProject) {
    return (
      <EmptyState title="Belum ada proyek yang dibuka">
        Buka proyek dari{' '}
        <button type="button" onClick={() => setActiveTab('library')} className="font-semibold text-blueprint-700 underline">
          Library RAB
        </button>{' '}
        untuk mengelola pengadaan materialnya.
      </EmptyState>
    );
  }
  if (!isSaved) {
    return <EmptyState title="Proyek masih berupa draf">Simpan draf sebagai proyek di Library terlebih dahulu; catatan pengadaan melekat pada proyek tersimpan.</EmptyState>;
  }

  const exportExcel = async () => {
    try {
      const XLSX = await loadXlsx();
      const sheet = XLSX.utils.aoa_to_sheet(procurementSheetRows(rows));
      sheet['!cols'] = [{ wch: 34 }, { wch: 7 }, { wch: 11 }, { wch: 12 }, { wch: 14 }, { wch: 26 }, { wch: 14 }, { wch: 10 }, { wch: 11 }, { wch: 14 }, { wch: 11 }, { wch: 11 }, { wch: 18 }];
      const recapSheet = XLSX.utils.aoa_to_sheet([
        ['Pemasok', 'Material ditawar', 'Termurah', 'Nilai penawaran (kebutuhan penuh)', 'Pesanan', 'Nilai pesanan'],
        ...recap.map((entry) => [entry.supplier, entry.quoted, entry.cheapest, Math.round(entry.quoteValue), entry.orders, Math.round(entry.orderedValue)]),
      ]);
      recapSheet['!cols'] = [{ wch: 28 }, { wch: 15 }, { wch: 10 }, { wch: 30 }, { wch: 9 }, { wch: 15 }];
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, 'Status Pengadaan');
      XLSX.utils.book_append_sheet(book, recapSheet, 'Rekap Pemasok');
      XLSX.writeFile(book, `Pengadaan_${(state.project.name || 'Proyek').replace(/[^a-zA-Z0-9_-]+/g, '_')}.xlsx`);
    } catch (err) {
      showToast(`Gagal mengekspor: ${err?.message || err}`, 'error');
    }
  };

  const receivedPct = summary.orderedValue > 0 ? (summary.receivedValue / summary.orderedValue) * 100 : 0;
  const statusFilters = [['all', 'Semua', rows.length], ...Object.entries(PROCUREMENT_STATUS).map(([key, meta]) => [key, meta.label, summary.status[key]])];

  return (
    <div className="space-y-4 animate-fadeIn" data-testid="procurement">
      <section className="rounded-3xl bg-white border border-paper-300 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-heading text-lg font-bold text-paper-900 flex items-center gap-2">
              <PackageCheck className="w-5 h-5 text-teal-700" /> Pengadaan Material
            </h2>
            <p className="text-xs text-paper-600">
              Kebutuhan dari BOM proyek <strong>{state.project.name || 'tanpa nama'}</strong>: bandingkan penawaran pemasok, catat pesanan, dan pantau penerimaan di lokasi.
            </p>
            <p className="text-xs text-paper-500 mt-1">
              Peran Anda: <strong>{ROLE_LABELS[activeRole] || 'Peninjau'}</strong>
              {canEdit ? ' — mengelola penawaran, pesanan & penerimaan.' : canReceive ? ' — mencatat penerimaan material.' : ' — hanya melihat.'}
            </p>
          </div>
          <button type="button" onClick={exportExcel} disabled={!rows.length} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-paper-300 bg-white text-xs font-bold hover:bg-paper-50 disabled:opacity-50">
            <Download className="w-4 h-4" /> Ekspor Excel
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Stat icon={Wallet} label="Anggaran material" value={formatRupiah(summary.budget)} sub={`${summary.count} material dari BOM`} className="col-span-2 sm:col-span-1" />
          <Stat icon={Truck} label="Nilai pesanan" value={formatRupiah(summary.orderedValue)} sub={`${summary.status.dipesan + summary.status.sebagian + summary.status.lengkap} material dipesan`} />
          <Stat
            icon={Store}
            label="Selisih vs RAB"
            value={summary.orderedBudget > 0 ? formatRupiah(Math.abs(summary.savings)) : '—'}
            sub={summary.orderedBudget > 0 ? (summary.savings >= 0 ? 'lebih hemat dari RAB' : 'lebih mahal dari RAB') : 'belum ada pesanan'}
            tone={summary.orderedBudget > 0 ? (summary.savings >= 0 ? 'text-emerald-700' : 'text-rose-700') : 'text-paper-900'}
          />
          <Stat icon={PackageCheck} label="Diterima" value={formatRupiah(summary.receivedValue)} sub={summary.orderedValue > 0 ? `${formatNumber(receivedPct, 0)}% dari nilai pesanan` : '—'} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Saring status pengadaan">
            {statusFilters.map(([value, label, total]) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
                className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${status === value ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-paper-700 border-paper-300 hover:bg-paper-50'}`}
              >
                {label} <span className="opacity-70">{total}</span>
              </button>
            ))}
          </div>
          <select value={group} onChange={(event) => setGroup(event.target.value)} className="rounded-xl border border-paper-300 bg-white py-1.5 px-2 text-xs" aria-label="Kelompok material">
            {GROUPS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <label className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-paper-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cari material atau pemasok…"
              aria-label="Cari material"
              data-native-undo
              className="w-full rounded-xl border border-paper-300 bg-white py-1.5 pl-8 pr-2 text-xs"
            />
          </label>
        </div>
      </section>

      {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">Data pengadaan gagal dimuat: {error}</p>}

      {rows.length === 0 ? (
        <EmptyState title="BOM masih kosong">Isi volume item RAB terlebih dahulu; kebutuhan material dihitung otomatis dari BoQ.</EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState title="Tidak ada material yang cocok">Ubah saringan atau kata kunci pencarian.</EmptyState>
      ) : (
        <section className="rounded-3xl bg-white border border-paper-300 shadow-sm overflow-hidden" aria-label="Daftar material">
          {loading && <p className="text-xs text-paper-500 px-4 pt-3">Memuat catatan pengadaan…</p>}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-paper-50 text-paper-600 text-left">
                <tr>
                  <th className="font-semibold px-3 py-2">Material</th>
                  <th className="font-semibold px-3 py-2 text-right">Kebutuhan</th>
                  <th className="font-semibold px-3 py-2 text-right">Harga RAB</th>
                  <th className="font-semibold px-3 py-2">Penawaran</th>
                  <th className="font-semibold px-3 py-2 text-right">Dipesan</th>
                  <th className="font-semibold px-3 py-2 text-right">Diterima</th>
                  <th className="font-semibold px-3 py-2">Status</th>
                  <th className="px-3 py-2" aria-label="Kelola" />
                </tr>
              </thead>
              <tbody className="divide-y divide-paper-100">
                {visible.map((row) => {
                  const reference = row.chosen || row.best;
                  return (
                    <tr key={row.key} className="hover:bg-paper-50/70">
                      <td className="px-3 py-2">
                        <p className="font-semibold text-paper-900">{row.name}</p>
                        <p className="text-xs text-paper-500">{row.orphan ? 'Tidak lagi di BOM' : row.note}</p>
                      </td>
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                        {qtyText(row.need, row)}
                        {row.buy && <span className="block text-xs text-paper-500">{baseQtyText(row.need, row)}</span>}
                      </td>
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{row.budgetPrice > 0 ? priceText(row.budgetPrice, row) : '—'}</td>
                      <td className="px-3 py-2">
                        {reference ? (
                          <>
                            <span className="font-semibold">{reference.supplier}</span> <span className="font-mono">{priceText(reference.price, row)}</span>{' '}
                            <span className={`font-mono ${deltaTone(row.priceDelta)}`}>{deltaText(row.priceDelta)}</span>
                            <span className="block text-xs text-paper-500">
                              {row.chosen ? 'dipilih' : 'termurah'} · {row.quotes.length} penawaran
                            </span>
                          </>
                        ) : (
                          <span className="text-paper-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{row.ordered > 0 ? qtyText(row.ordered, row) : '—'}</td>
                      <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{row.received > 0 ? qtyText(row.received, row) : '—'}</td>
                      <td className="px-3 py-2">
                        <StatusChip status={row.status} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button type="button" onClick={() => setOpenKey(row.key)} className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-lg border border-paper-300 font-semibold hover:bg-white" aria-label={`Kelola ${row.name}`}>
                          {canEdit ? 'Kelola' : 'Lihat'} <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="md:hidden divide-y divide-paper-100">
            {visible.map((row) => {
              const reference = row.chosen || row.best;
              return (
                <li key={row.key}>
                  <button type="button" onClick={() => setOpenKey(row.key)} className="w-full text-left px-4 py-3 space-y-1" aria-label={`Kelola ${row.name}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-paper-900 text-xs">{row.name}</p>
                      <StatusChip status={row.status} />
                    </div>
                    <p className="text-xs text-paper-600">
                      Butuh {qtyText(row.need, row)} · dipesan {qtyText(row.ordered, row)} · diterima {qtyText(row.received, row)}
                    </p>
                    {reference && (
                      <p className="text-xs">
                        {reference.supplier} {priceText(reference.price, row)} <span className={deltaTone(row.priceDelta)}>{deltaText(row.priceDelta)}</span>
                      </p>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {recap.length > 0 && (
        <section className="rounded-3xl bg-white border border-paper-300 shadow-sm p-4 sm:p-5 space-y-2" aria-label="Rekap pemasok">
          <h3 className="font-heading font-bold text-paper-900 flex items-center gap-2">
            <Store className="w-4 h-4 text-teal-700" /> Rekap pemasok
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-xs">
              <thead className="text-paper-600 text-left">
                <tr>
                  <th className="font-semibold py-1.5 pr-3">Pemasok</th>
                  <th className="font-semibold py-1.5 px-3 text-right">Material ditawar</th>
                  <th className="font-semibold py-1.5 px-3 text-right">Termurah</th>
                  <th className="font-semibold py-1.5 px-3 text-right">Pesanan</th>
                  <th className="font-semibold py-1.5 pl-3 text-right">Nilai pesanan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-paper-100">
                {recap.map((entry) => (
                  <tr key={entry.supplier}>
                    <td className="py-1.5 pr-3 font-semibold">{entry.supplier}</td>
                    <td className="py-1.5 px-3 text-right font-mono">{entry.quoted}</td>
                    <td className="py-1.5 px-3 text-right font-mono">{entry.cheapest}</td>
                    <td className="py-1.5 px-3 text-right font-mono">{entry.orders}</td>
                    <td className="py-1.5 pl-3 text-right font-mono">{formatRupiah(entry.orderedValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {openRow && (
        <MaterialProcurementModal docId={docId} row={openRow} suppliers={suppliers} canEdit={canEdit} canReceive={canReceive} uid={uid} onClose={closeModal} showToast={showToast} />
      )}
    </div>
  );
}

function EmptyState({ title, children }) {
  return (
    <div className="rounded-3xl border border-dashed border-paper-300 bg-white/70 p-8 text-center space-y-1.5">
      <PackageCheck className="w-8 h-8 mx-auto text-paper-400" />
      <p className="font-heading font-bold text-paper-800">{title}</p>
      <p className="text-xs text-paper-600 max-w-md mx-auto">{children}</p>
    </div>
  );
}
