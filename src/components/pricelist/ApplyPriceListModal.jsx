import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookOpenCheck, Loader2, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { engine } from '../../context/cloudStore';
import {
  BUILTIN_PRICE_LIST_ID,
  BUILTIN_PRICE_LIST_NAME,
  builtinPriceList,
  planPriceListApply,
  refreshAnalysesFromList,
} from '../../utils/priceList';
import { formatRp } from '../../utils/formatters';
import { formatMoney } from '../../utils/ahsp';

/**
 * Master memilih daftar harga untuk proyek aktif lalu menerapkannya ke harga standar RAB,
 * dengan pratinjau perubahan sebelum diterapkan.
 */
export function ApplyPriceListModal({ onClose, onManage }) {
  const { state, isMaster, applyPriceList, showToast } = useBoQ();
  const [index, setIndex] = useState([]);
  const [listId, setListId] = useState(state.project?.priceList || BUILTIN_PRICE_LIST_ID);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [options, setOptions] = useState({ overwriteEdited: false, addMissing: false, refreshAhsp: true });

  useEffect(() => {
    let stop = () => {};
    try {
      stop = engine.watchPriceLists(setIndex, (err) => setError(err?.message || String(err)));
    } catch {
      // Belum tersambung: hanya daftar bawaan yang tersedia.
    }
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stop();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const selectedMeta = index.find((entry) => entry.id === listId);
  useEffect(() => {
    let cancelled = false;
    setList(null);
    setError('');
    if (listId === BUILTIN_PRICE_LIST_ID) {
      setList(builtinPriceList());
      return undefined;
    }
    engine
      .loadPriceList(listId, { updatedAt: selectedMeta?.updatedAt })
      .then((loaded) => {
        if (!cancelled) setList(loaded);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [listId, selectedMeta?.updatedAt]);

  const plan = useMemo(() => (list ? planPriceListApply(state, list, options) : null), [state, list, options]);
  const ahspUpdates = useMemo(() => (list && options.refreshAhsp ? refreshAnalysesFromList(state, list).updated : 0), [state, list, options.refreshAhsp]);
  // Mengganti pilihan daftar tetap boleh walau tidak ada harga yang berubah (mencatat daftar yang dipakai).
  const switching = (state.project?.priceList || BUILTIN_PRICE_LIST_ID) !== listId;
  const nothing = plan && plan.changes.length === 0 && plan.additions.length === 0 && ahspUpdates === 0 && !switching;

  const apply = () => {
    if (!list || !plan) return;
    if (applyPriceList(list, options) !== false) {
      showToast(
        `Daftar "${list.name}" diterapkan: ${plan.changes.length} harga diperbarui${plan.additions.length ? `, ${plan.additions.length} item ditambahkan` : ''}${ahspUpdates ? `, ${ahspUpdates} analisa AHSP` : ''}. Bisa dibatalkan dengan Undo.`,
        'success'
      );
      onClose();
    }
  };

  const toggle = (key) => setOptions((prev) => ({ ...prev, [key]: !prev[key] }));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-2xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[92vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="apply-pricelist-title"
      >
        <div className="bg-slate-900 p-4 sm:p-5 text-white relative shrink-0">
          <button type="button" onClick={onClose} className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="apply-pricelist-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <BookOpenCheck className="w-5 h-5 text-amber-400" />
            Daftar harga proyek
          </h3>
          <p className="text-xs text-slate-300 mt-1">
            Saat ini: <strong className="text-white">{state.project?.priceListName || BUILTIN_PRICE_LIST_NAME}</strong>
          </p>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
          <label className="block">
            <span className="text-[11px] text-paper-600">Pilih daftar harga</span>
            <select
              value={listId}
              onChange={(event) => setListId(event.target.value)}
              className="mt-0.5 w-full rounded-lg border border-paper-300 bg-white py-2 px-2 text-xs"
            >
              <option value={BUILTIN_PRICE_LIST_ID}>{BUILTIN_PRICE_LIST_NAME} (bawaan)</option>
              {index.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                  {entry.region || entry.year ? ` — ${[entry.region, entry.year].filter(Boolean).join(' ')}` : ''}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="space-y-1.5">
            <legend className="sr-only">Opsi penerapan</legend>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={options.overwriteEdited} onChange={() => toggle('overwriteEdited')} className="mt-0.5 accent-blueprint-600" />
              <span>Timpa juga harga standar yang sudah diubah manual di proyek ini</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={options.addMissing} onChange={() => toggle('addMissing')} className="mt-0.5 accent-blueprint-600" />
              <span>Tambahkan item daftar yang belum ada di RAB (ke kategori yang sama)</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={options.refreshAhsp} onChange={() => toggle('refreshAhsp')} className="mt-0.5 accent-blueprint-600" />
              <span>Perbarui harga dasar analisa AHSP (upah &amp; bahan dengan kode yang sama)</span>
            </label>
          </fieldset>

          {error && <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{error}</p>}

          {!plan && !error ? (
            <p className="flex items-center gap-1.5 text-paper-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Memuat daftar harga…
            </p>
          ) : plan ? (
            <div className="rounded-xl border border-paper-200 bg-paper-50 p-3 space-y-2" aria-live="polite">
              <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                <li>
                  Harga diperbarui: <strong>{plan.changes.length}</strong>
                </li>
                <li>
                  Sudah sama: <strong>{plan.unchanged}</strong>
                </li>
                <li>
                  Diubah manual (dilewati): <strong>{plan.skippedEdited}</strong>
                </li>
                <li>
                  Tidak ada di daftar: <strong>{plan.notFound}</strong>
                </li>
                {options.addMissing && (
                  <li>
                    Item ditambahkan: <strong>{plan.additions.length}</strong>
                  </li>
                )}
                {options.refreshAhsp && (
                  <li>
                    Analisa AHSP diperbarui: <strong>{ahspUpdates}</strong>
                  </li>
                )}
              </ul>
              {plan.delta !== 0 && (
                <p className="text-[11px]">
                  Perkiraan perubahan total (item bervolume, sebelum AHSP):{' '}
                  <strong className={plan.delta > 0 ? 'text-rose-700' : 'text-emerald-700'}>
                    {plan.delta > 0 ? '+' : '−'}
                    {formatRp(Math.abs(plan.delta))}
                  </strong>
                </p>
              )}
              {plan.changes.length > 0 && (
                <ul className="max-h-48 overflow-y-auto divide-y divide-paper-200 bg-white rounded-lg border border-paper-200">
                  {plan.changes.slice(0, 60).map((change) => (
                    <li key={`${change.catId}:${change.itemKey}`} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                      <span className="truncate">{change.uraian}</span>
                      <span className="font-mono whitespace-nowrap shrink-0">
                        {formatMoney(change.from)} <ArrowRight className="inline w-3 h-3" /> <strong>{formatMoney(change.to)}</strong>
                      </span>
                    </li>
                  ))}
                  {plan.changes.length > 60 && <li className="px-2.5 py-1.5 text-[11px] text-paper-500">…dan {plan.changes.length - 60} lainnya</li>}
                </ul>
              )}
            </div>
          ) : null}
          {!isMaster && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
              Hanya Master yang dapat menerapkan daftar harga ke harga standar RAB.
            </p>
          )}
        </div>

        <div className="p-3 sm:p-4 border-t border-paper-200 bg-paper-50 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <button type="button" onClick={onManage} className="font-semibold text-blueprint-700 hover:underline">
            {isMaster ? 'Kelola daftar harga…' : 'Lihat daftar harga…'}
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl bg-paper-200 hover:bg-paper-300 text-paper-800 font-semibold">
              Tutup
            </button>
            {isMaster && (
              <button
                type="button"
                onClick={apply}
                disabled={!plan || nothing}
                className="px-3.5 py-2 rounded-xl bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold disabled:opacity-40"
              >
                Terapkan ke RAB
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
