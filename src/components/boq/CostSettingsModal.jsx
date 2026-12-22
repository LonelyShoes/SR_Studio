import React, { useEffect, useMemo, useState } from 'react';
import { Percent, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { DecimalInput } from '../common/DecimalInput';
import { DEFAULT_COSTS, ROUNDING_OPTIONS, computeCostTotals, costLines, normalizeCosts } from '../../utils/costs';
import { formatRp } from '../../utils/formatters';

const roundingLabel = (value) => (value ? `Rp ${value.toLocaleString('id-ID')}` : 'Tanpa pembulatan');

/**
 * Komponen biaya di atas biaya langsung RAB: biaya umum & keuntungan, kontingensi, diskon,
 * PPN (disertakan & tarifnya), dan pembulatan total. Pratinjau rincian langsung dihitung.
 */
export function CostSettingsModal({ onClose }) {
  const { state, totals, canEdit, updateCosts, showToast } = useBoQ();
  const [draft, setDraft] = useState(() => normalizeCosts(state.costs));
  const [ppn, setPpn] = useState(Boolean(state.ppn));

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const preview = useMemo(() => computeCostTotals(totals.subtotal, ppn, draft), [totals.subtotal, ppn, draft]);
  const lines = costLines(preview, { includeZeroPpn: ppn });
  const set = (field, value) => setDraft((prev) => normalizeCosts({ ...prev, [field]: value }));
  const hasAhsp = useMemo(() => state.categories.some((cat) => cat.items.some((item) => item.ahsp && item.volume > 0)), [state.categories]);
  const changed = JSON.stringify(normalizeCosts(state.costs)) !== JSON.stringify(draft) || Boolean(state.ppn) !== ppn;

  const save = () => {
    if (!changed) {
      onClose();
      return;
    }
    if (updateCosts(draft, ppn) !== false) {
      showToast(`Komponen biaya disimpan. Total RAB: ${formatRp(preview.grandTotal)}.`, 'success');
      onClose();
    }
  };

  const field = 'w-full text-right font-mono rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blueprint-600 disabled:bg-paper-100';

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
        aria-labelledby="cost-settings-title"
      >
        <div className="bg-slate-900 p-4 sm:p-5 text-white relative shrink-0">
          <button type="button" onClick={onClose} className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="cost-settings-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <Percent className="w-5 h-5 text-amber-400" />
            Komponen biaya
          </h3>
          <p className="text-xs text-slate-300 mt-1">Dihitung di atas jumlah biaya langsung RAB, berurutan seperti rincian di bawah.</p>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <fieldset className="space-y-2.5" disabled={!canEdit}>
            <legend className="sr-only">Pengaturan</legend>
            <label className="block">
              <span className="text-[11px] text-paper-600">Biaya umum &amp; keuntungan (%)</span>
              <DecimalInput value={draft.overhead} onValue={(value) => set('overhead', value)} maxDigits={2} className={field} aria-label="Biaya umum dan keuntungan dalam persen" />
            </label>
            {hasAhsp && draft.overhead > 0 && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                Item beranalisa (AHSP) sudah memuat biaya umum &amp; keuntungan di harga satuannya — hindari menghitungnya dua kali.
              </p>
            )}
            <label className="block">
              <span className="text-[11px] text-paper-600">Kontingensi / biaya tak terduga (%)</span>
              <DecimalInput value={draft.contingency} onValue={(value) => set('contingency', value)} maxDigits={2} className={field} aria-label="Kontingensi dalam persen" />
            </label>
            <div>
              <span className="text-[11px] text-paper-600">Diskon</span>
              <div className="mt-0.5 flex gap-1.5">
                <DecimalInput
                  value={draft.discount}
                  onValue={(value) => set('discount', value)}
                  maxDigits={2}
                  className={field}
                  aria-label={draft.discountType === 'percent' ? 'Diskon dalam persen' : 'Diskon dalam rupiah'}
                />
                <select
                  value={draft.discountType}
                  onChange={(event) => set('discountType', event.target.value)}
                  className="rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs"
                  aria-label="Jenis diskon"
                >
                  <option value="percent">%</option>
                  <option value="amount">Rp</option>
                </select>
              </div>
            </div>
            <div className="rounded-xl border border-paper-200 p-2.5 space-y-2">
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={ppn} onChange={() => setPpn(!ppn)} className="accent-blueprint-600" />
                Sertakan PPN
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-paper-600 shrink-0">Tarif (%)</span>
                <DecimalInput value={draft.ppnRate} onValue={(value) => set('ppnRate', value)} maxDigits={2} className={field} aria-label="Tarif PPN dalam persen" />
                {[11, 12].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => set('ppnRate', rate)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-semibold ${draft.ppnRate === rate ? 'bg-blueprint-700 text-white border-blueprint-700' : 'bg-white border-paper-300'}`}
                  >
                    {rate}%
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-paper-500">Jasa konstruksi umumnya 11% efektif (DPP nilai lain 11/12 × 12%).</p>
            </div>
            <label className="block">
              <span className="text-[11px] text-paper-600">Pembulatan total</span>
              <select
                value={draft.rounding}
                onChange={(event) => set('rounding', Number(event.target.value))}
                className="mt-0.5 w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs"
                aria-label="Pembulatan total"
              >
                {ROUNDING_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {roundingLabel(value)}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>

          <div className="rounded-xl border border-paper-200 bg-paper-50 p-3 self-start" aria-live="polite">
            <p className="font-semibold text-paper-800 mb-2">Rincian total</p>
            <dl className="space-y-1 text-[11px]">
              {lines.map((line) => (
                <div key={line.key} className={`flex justify-between gap-3 ${line.subtotal ? 'border-t border-paper-300 pt-1 font-semibold' : ''}`}>
                  <dt className="text-paper-600">{line.label}</dt>
                  <dd className={`font-mono ${line.amount < 0 ? 'text-emerald-700' : ''}`}>
                    {line.amount < 0 ? '−' : ''}
                    {formatRp(Math.abs(line.amount))}
                  </dd>
                </div>
              ))}
              <div className="flex justify-between gap-3 border-t-2 border-paper-800 pt-1.5 mt-1.5 font-bold text-sm">
                <dt>Total RAB</dt>
                <dd className="font-mono">{formatRp(preview.grandTotal)}</dd>
              </div>
            </dl>
            {totals.grandTotal !== preview.grandTotal && (
              <p className="mt-2 text-[11px] text-paper-500">Sebelumnya {formatRp(totals.grandTotal)}</p>
            )}
          </div>
        </div>

        <div className="p-3 sm:p-4 border-t border-paper-200 bg-paper-50 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <button
            type="button"
            onClick={() => {
              setDraft({ ...DEFAULT_COSTS });
            }}
            disabled={!canEdit}
            className="font-semibold text-paper-600 hover:text-paper-900 disabled:opacity-40"
          >
            Kembalikan ke bawaan
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl bg-paper-200 hover:bg-paper-300 text-paper-800 font-semibold">
              {canEdit ? 'Batal' : 'Tutup'}
            </button>
            {canEdit && (
              <button type="button" onClick={save} className="px-3.5 py-2 rounded-xl bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold">
                Simpan
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
