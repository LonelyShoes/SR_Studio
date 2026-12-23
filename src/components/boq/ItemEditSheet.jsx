import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, History, Lock, RotateCcw, Trash2, X } from 'lucide-react';
import { computeAnalysis } from '../../utils/ahsp';
import { formatNumber, formatRp } from '../../utils/formatters';

const textOf = (value) => (typeof value === 'string' ? value : value?.uraian || value?.satuan || String(value ?? ''));
const field = 'w-full rounded-xl border border-paper-300 bg-white py-2.5 px-3 text-base focus:outline-none focus:ring-2 focus:ring-blueprint-500/40';

/**
 * Lembar sunting satu item RAB (HP): hanya input item ini yang dirender. Nilai dibaca langsung dari state,
 * jadi perubahan (termasuk dari orang lain) langsung terlihat.
 */
export function ItemEditSheet({ cat, item, canEditPrice, hasHistory, onVolume, onPrice, onCustom, onAhsp, onHistory, onTrace, traceLabel, onReset, onClose }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const uraian = textOf(item.uraian);
  const satuan = textOf(item.satuan);
  const volume = Number(item.volume) || 0;
  const price = Number(item.harga) || 0;
  const analyzed = item.ahsp ? computeAnalysis(item.ahsp).unitPrice : null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white rounded-t-3xl shadow-2xl text-paper-900 max-h-[88vh] overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="item-sheet-title" data-row-key={`${cat.id}/${item.key}`}>
        <div className="sticky top-0 bg-white px-4 pt-3 pb-2 border-b border-paper-200 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] text-paper-500 truncate">{cat.name}</p>
            <h3 id="item-sheet-title" className="font-heading font-bold text-sm leading-snug">
              {uraian || 'Item'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl text-paper-500 hover:bg-paper-100" aria-label="Tutup item">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 text-xs">
          {item.custom && (
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <label className="space-y-1">
                <span className="font-semibold text-paper-700">Uraian</span>
                <input value={uraian} onChange={(event) => onCustom(event.target.value, satuan)} className={field} aria-label="Uraian item" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-paper-700">Satuan</span>
                <input value={satuan} onChange={(event) => onCustom(uraian, event.target.value)} className={field} aria-label="Satuan item" />
              </label>
            </div>
          )}

          <label className="block space-y-1">
            <span className="font-semibold text-paper-700">Volume{satuan ? ` (${satuan})` : ''}</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              autoFocus
              value={item.volume || ''}
              placeholder="0"
              onChange={(event) => onVolume(event.target.value)}
              className={`${field} text-right font-mono text-lg`}
              aria-label="Volume item"
            />
          </label>

          <div className="space-y-1">
            <span className="font-semibold text-paper-700 block">Harga satuan</span>
            {item.ahsp ? (
              <button type="button" onClick={onAhsp} className="w-full flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-indigo-900 font-mono">
                <span className="inline-flex items-center gap-1.5 font-sans font-semibold text-xs">
                  <Calculator className="w-4 h-4" /> Analisa AHSP
                </span>
                <span>
                  {formatRp(price)}
                  {analyzed !== null && analyzed !== Math.round(price) && <span className="block text-[10px] text-amber-700 font-sans">analisa: {formatRp(analyzed)}</span>}
                </span>
              </button>
            ) : canEditPrice ? (
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={item.harga || ''}
                placeholder="0"
                onChange={(event) => onPrice(event.target.value)}
                className={`${field} text-right font-mono`}
                aria-label="Harga satuan item"
              />
            ) : (
              <p className="flex items-center justify-between rounded-xl bg-paper-100 px-3 py-2.5 font-mono text-paper-700" title="Harga standar hanya diubah Master">
                <Lock className="w-3.5 h-3.5 text-paper-400" />
                {formatNumber(price)}
              </p>
            )}
          </div>

          <div className="rounded-xl bg-paper-50 border border-paper-200 px-3 py-2.5 flex items-center justify-between">
            <span className="text-paper-600">Jumlah</span>
            <span className="font-mono font-bold text-sm">{formatRp(price * volume)}</span>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {hasHistory && (
              <button type="button" onClick={onHistory} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-paper-300 font-semibold">
                <History className="w-4 h-4" /> Riwayat
              </button>
            )}
            {onTrace && (
              <button type="button" onClick={onTrace} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 font-semibold">
                🧮 Asal angka{traceLabel ? ` (${traceLabel})` : ''}
              </button>
            )}
            <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-700 font-semibold">
              {item.custom ? <Trash2 className="w-4 h-4" /> : <RotateCcw className="w-4 h-4" />}
              {item.custom ? 'Hapus item' : 'Kosongkan'}
            </button>
            <button type="button" onClick={onClose} className="ml-auto px-5 py-2 rounded-xl bg-blueprint-700 text-white font-bold">
              Selesai
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
