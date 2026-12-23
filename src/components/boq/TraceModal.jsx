import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, ExternalLink, History, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { CALCULATORS, describeInputs, traceTotal } from '../../utils/calcTrace';
import { formatNumber } from '../../utils/formatters';
import { confirmDialog } from '../../utils/confirm';

const when = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
};
const qty = (value, unit) => `${formatNumber(value, Number.isInteger(value) ? 0 : 3)} ${unit || ''}`.trim();

/**
 * Asal angka sebuah item RAB: kiriman kalkulator yang membentuk volumenya (kalkulator, waktu, pengirim, kontribusi),
 * selisih bila diubah manual sesudahnya, isian yang tersimpan, dan tombol buka/pulihkan kalkulator.
 */
export function TraceModal({ catId, itemKey, onClose }) {
  const { state, canEdit, setActiveTab, restoreTraceInputs } = useBoQ();
  const item = state.categories.find((cat) => cat.id === catId)?.items.find((it) => it.key === itemKey);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!item?.trace) onClose();
  }, [item, onClose]);
  if (!item?.trace) return null;

  const volume = Number(item.volume) || 0;
  const fromCalc = traceTotal(item);
  const difference = volume - fromCalc;
  const changed = Math.abs(difference) > Math.max(1e-6, fromCalc * 1e-6);
  const entries = Object.entries(item.trace)
    .map(([id, amount]) => ({ id, amount, trace: state.traces?.[id] }))
    .sort((a, b) => String(b.trace?.at || '').localeCompare(String(a.trace?.at || '')));

  const restore = async (entry) => {
    const ok = await confirmDialog({
      title: `Pulihkan isian kalkulator ${entry.trace.name}?`,
      message: `Isian saat ini akan diganti dengan isian kiriman ${when(entry.trace.at)}.`,
      confirmLabel: 'Pulihkan isian',
    });
    if (ok && restoreTraceInputs(entry.id)) onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="trace-title" className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[92vh]">
        <div className="bg-slate-900 p-4 sm:p-5 text-white relative shrink-0">
          <button type="button" onClick={onClose} className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="trace-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <Calculator className="w-5 h-5 text-amber-400" />
            Asal angka
          </h3>
          <p className="text-xs text-slate-300 mt-1 truncate">{item.uraian}</p>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
          <div data-trace-status={changed ? 'changed' : 'match'} className={`rounded-2xl border p-3 ${changed ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900'}`}>
            <p className="font-bold">
              Volume sekarang {qty(volume, item.satuan)} · dari kalkulator {qty(fromCalc, item.satuan)}
            </p>
            <p className="mt-0.5">
              {changed
                ? `Diubah manual setelah dikirim (${difference > 0 ? '+' : '−'}${qty(Math.abs(difference), item.satuan)}).`
                : 'Sesuai dengan hasil kalkulator.'}
            </p>
          </div>

          <ul className="space-y-2" aria-label="Kiriman kalkulator">
            {entries.map((entry) => (
              <li key={entry.id} className="rounded-2xl border border-paper-300 p-3">
                {entry.trace ? (
                  <>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-bold text-[13px]">Kalkulator {entry.trace.name}</p>
                      <p className="font-mono font-bold text-blueprint-700">+{qty(entry.amount, item.satuan)}</p>
                    </div>
                    <p className="text-paper-600 mt-0.5">
                      {when(entry.trace.at)}
                      {entry.trace.by ? ` · oleh ${entry.trace.by}` : ''}
                    </p>
                    {Object.keys(entry.trace.inputs).length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer font-semibold text-paper-700">{Object.keys(entry.trace.inputs).length} isian tersimpan</summary>
                        <dl className="mt-1.5 max-h-40 overflow-y-auto grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 font-mono text-xs">
                          {describeInputs(entry.trace).map((row) => (
                            <React.Fragment key={row.key}>
                              <dt className="truncate text-paper-600">{row.label}</dt>
                              <dd className="text-right">{row.value}</dd>
                            </React.Fragment>
                          ))}
                        </dl>
                      </details>
                    )}
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {CALCULATORS[entry.trace.calc] && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab(entry.trace.calc);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-paper-300 px-2.5 py-1.5 font-semibold hover:bg-paper-50"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Buka kalkulator
                        </button>
                      )}
                      {canEdit && CALCULATORS[entry.trace.calc] && Object.keys(entry.trace.inputs).length > 0 && (
                        <button type="button" onClick={() => restore(entry)} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-700">
                          <History className="w-3.5 h-3.5" /> Pulihkan isian ini
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-paper-600">+{qty(entry.amount, item.satuan)} dari kiriman yang rinciannya tidak tersedia.</p>
                )}
              </li>
            ))}
          </ul>

          <p className="text-xs text-paper-600 leading-relaxed">
            Pulihkan isian, ubah di kalkulator, lalu kirim lagi: item ini akan <b>diperbarui</b> (volume diganti), bukan digandakan.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
