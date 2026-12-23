import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, ChevronUp, History, Redo2, SlidersHorizontal, Undo2 } from 'lucide-react';
import { formatRp } from '../../utils/formatters';

const TOOL = 'inline-flex items-center justify-center w-10 h-10 rounded-lg text-blueprint-100 hover:bg-white/10 disabled:opacity-40 disabled:hover:bg-transparent transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300';
const signed = (value) => `${value > 0 ? '+' : '−'}${formatRp(Math.abs(value))}`;

/**
 * Bilah bawah halaman RAB: batalkan/ulangi dan ringkasan biaya. Cetak, simpan, dan rekap bahan ada di header & baris alat;
 * tombol simpan hanya diulang di HP karena header HP menyembunyikannya.
 */
export function RabSummaryBar({ canEdit, undoState, onUndo, onRedo, onHistory, onSave, onCosts, filledCount, subtotal, adjustment, ppnText, ppnAmount, grandTotal }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const totalRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      totalRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const closeThen = (action) => () => {
    setOpen(false);
    action();
  };
  const hasAdjustment = Math.round(adjustment) !== 0;
  const parts = [
    { label: 'Biaya langsung', value: formatRp(subtotal) },
    ...(hasAdjustment ? [{ label: 'Penyesuaian', value: signed(adjustment) }] : []),
    ...(ppnText ? [{ label: ppnText, value: `+${formatRp(ppnAmount || 0)}` }] : []),
  ];

  return (
    <div ref={rootRef} data-rab-bar role="region" aria-label="Ringkasan RAB" className="fixed inset-x-0 bottom-0 z-30 bg-blueprint-950 border-t border-blueprint-800 text-white no-print">
      <div className="relative max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center shrink-0 -ml-2">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canEdit || !undoState.canUndo}
            className={TOOL}
            title={undoState.canUndo ? `Batalkan: ${undoState.undoLabel} (Ctrl+Z)` : 'Tidak ada yang bisa dibatalkan'}
            aria-label={undoState.canUndo ? `Batalkan: ${undoState.undoLabel}` : 'Batalkan'}
          >
            <Undo2 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canEdit || !undoState.canRedo}
            className={TOOL}
            title={undoState.canRedo ? `Ulangi: ${undoState.redoLabel} (Ctrl+Y)` : 'Tidak ada yang bisa diulang'}
            aria-label={undoState.canRedo ? `Ulangi: ${undoState.redoLabel}` : 'Ulangi'}
          >
            <Redo2 className="w-4 h-4" aria-hidden="true" />
          </button>
          {onHistory && (
            <button type="button" onClick={onHistory} className={`${TOOL} max-sm:hidden`} title="Riwayat perubahan proyek ini (siapa mengubah apa)" aria-label="Riwayat perubahan proyek">
              <History className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <span className="hidden sm:inline ml-3 text-xs text-blueprint-200 whitespace-nowrap">
            <b className="text-white">{filledCount}</b> item terisi
          </span>
        </div>

        <div className="flex items-center gap-2 xl:gap-5 min-w-0">
          <button type="button" onClick={onSave} aria-label="Simpan ke Library" className="sm:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-amber-400/60 text-amber-300 hover:bg-white/10 shrink-0">
            <BookmarkPlus className="w-4 h-4" aria-hidden="true" />
          </button>
          {parts.map((part) => (
            <div key={part.label} className="hidden xl:block text-right whitespace-nowrap">
              <span className="block text-xs text-blueprint-200">{part.label}</span>
              <span className="block text-sm font-mono font-semibold tabular-nums">{part.value}</span>
            </div>
          ))}
          <button
            ref={totalRef}
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="rab-rincian"
            title="Rincian total"
            className="flex items-center gap-2 sm:gap-3 min-w-0 min-h-[48px] -mr-1 sm:-mr-2 pl-2 pr-2 xl:pl-5 xl:border-l border-blueprint-700 hover:bg-white/5 rounded-lg xl:rounded-l-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <span className="block text-right whitespace-nowrap">
              <span className="block text-xs font-semibold text-amber-300">Total RAB</span>
              <span className="block text-sm min-[360px]:text-base sm:text-xl leading-tight font-mono font-extrabold tabular-nums tracking-tight">{formatRp(grandTotal)}</span>
            </span>
            <ChevronUp className={`w-4 h-4 shrink-0 text-blueprint-200 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </div>

        {open && (
          <div id="rab-rincian" role="group" aria-label="Rincian total RAB" className="absolute bottom-full right-3 left-3 sm:left-auto sm:right-6 lg:right-8 sm:w-80 mb-2 rounded-xl bg-white text-paper-900 border border-paper-300 shadow-xl p-4">
            <dl className="space-y-2 text-sm">
              {parts.map((part) => (
                <div key={part.label} className="flex justify-between gap-4">
                  <dt className="text-paper-700">{part.label}</dt>
                  <dd className="font-mono tabular-nums whitespace-nowrap">{part.value}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-t border-paper-300 pt-2 font-bold">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums whitespace-nowrap">{formatRp(grandTotal)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-paper-700">
              {filledCount} item terisi{ppnText ? '' : ' · tanpa PPN'}
            </p>
            <div className="mt-3 grid gap-2">
              <button type="button" onClick={closeThen(onCosts)} className="inline-flex items-center justify-center gap-2 min-h-[40px] px-3 rounded-lg border border-paper-300 text-xs font-bold text-paper-900 hover:bg-paper-100">
                <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                Atur komponen biaya
              </button>
              {onHistory && (
                <button type="button" onClick={closeThen(onHistory)} className="sm:hidden inline-flex items-center justify-center gap-2 min-h-[40px] px-3 rounded-lg border border-paper-300 text-xs font-bold text-paper-900 hover:bg-paper-100">
                  <History className="w-4 h-4" aria-hidden="true" />
                  Riwayat perubahan
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
