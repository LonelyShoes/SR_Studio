import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertOctagon, AlertTriangle, CheckCircle2, Crosshair, Info, ShieldCheck, Wand2, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { SEVERITY_LABELS, SEVERITY_ORDER } from '../../utils/audit';
import { formatRp } from '../../utils/formatters';

const TONES = {
  error: { Icon: AlertOctagon, chip: 'bg-red-50 text-red-800 border-red-300', icon: 'text-red-600', active: 'bg-red-600 text-white border-red-600' },
  warning: { Icon: AlertTriangle, chip: 'bg-amber-50 text-amber-900 border-amber-300', icon: 'text-amber-600', active: 'bg-amber-500 text-slate-950 border-amber-500' },
  info: { Icon: Info, chip: 'bg-sky-50 text-sky-900 border-sky-300', icon: 'text-sky-600', active: 'bg-sky-600 text-white border-sky-600' },
};
/** Perbaikan yang aman diterapkan massal (tidak saling bergantung). */
const BULK_TYPES = new Set(['price', 'analysis']);

/**
 * Pemeriksa RAB: daftar temuan dari utils/audit.js (dihitung di BoQView agar lencana tombol selalu terkini),
 * dengan tombol Lihat (lompat ke baris), Perbaiki, dan Perbaiki semua per jenis temuan.
 */
export function AuditModal({ audit, priceListName, onClose }) {
  const { activeLibraryId, canEdit, applyAuditFix, goToItem, showToast } = useBoQ();
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const visible = filter === 'all' ? audit.findings : audit.findings.filter((finding) => finding.severity === filter);
  const bulk = useMemo(() => {
    const byRule = new Map();
    for (const finding of audit.findings) {
      if (!finding.fix || !BULK_TYPES.has(finding.fix.type)) continue;
      if (!byRule.has(finding.rule)) byRule.set(finding.rule, []);
      byRule.get(finding.rule).push(finding);
    }
    return [...byRule.values()].filter((list) => list.length > 1);
  }, [audit.findings]);

  const fixOne = (finding) => {
    if (applyAuditFix(finding)) showToast(`Diperbaiki: ${finding.uraian || finding.title}`, 'success');
  };
  const fixAll = (list) => {
    let done = 0;
    for (const finding of list) if (applyAuditFix(finding)) done += 1;
    if (done) showToast(`${done} temuan diperbaiki — bisa dibatalkan dengan Ctrl+Z.`, 'success');
  };
  const look = (finding) => {
    goToItem({ projectId: activeLibraryId, catId: finding.catId, itemKey: finding.itemKey, label: finding.uraian });
    onClose();
  };
  const total = audit.findings.length;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="audit-title" className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-3xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[92vh]">
        <div className="bg-slate-900 p-4 sm:p-5 text-white relative shrink-0">
          <button type="button" onClick={onClose} className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="audit-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            Pemeriksa RAB
          </h3>
          <p className="text-xs text-slate-300 mt-1">
            {audit.checkedItems} item bervolume diperiksa terhadap daftar harga <b className="text-white">{priceListName}</b> dan analisa AHSP-nya. Perbaikan tercatat di riwayat
            dan bisa dibatalkan (Ctrl+Z).
          </p>
          <div role="group" aria-label="Saring temuan" className="mt-3 flex flex-wrap gap-1.5 text-xs">
            <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')} className={`rounded-lg border px-2.5 py-1 font-semibold ${filter === 'all' ? 'bg-white text-slate-900 border-white' : 'border-slate-600 text-slate-200 hover:bg-white/10'}`}>
              Semua · {total}
            </button>
            {SEVERITY_ORDER.map((severity) => (
              <button
                key={severity}
                type="button"
                aria-pressed={filter === severity}
                onClick={() => setFilter(severity)}
                className={`rounded-lg border px-2.5 py-1 font-semibold ${filter === severity ? TONES[severity].active : 'border-slate-600 text-slate-200 hover:bg-white/10'}`}
              >
                {SEVERITY_LABELS[severity]} · {audit.counts[severity]}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 sm:p-4 overflow-y-auto space-y-2 text-xs">
          {canEdit && bulk.length > 0 && filter !== 'info' && (
            <div className="flex flex-wrap gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-2.5">
              {bulk.map((list) => (
                <button key={list[0].rule} type="button" onClick={() => fixAll(list)} className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700">
                  <Wand2 className="w-3.5 h-3.5" />
                  {list[0].fix.label} untuk {list.length} item
                </button>
              ))}
            </div>
          )}

          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-paper-600">
              <CheckCircle2 className="w-10 h-10 text-emerald-500" />
              <p className="text-sm font-semibold text-paper-900">{total === 0 ? 'Tidak ada temuan — RAB konsisten.' : 'Tidak ada temuan pada saringan ini.'}</p>
            </div>
          ) : (
            <ul className="space-y-2" aria-label="Temuan">
              {visible.map((finding) => {
                const tone = TONES[finding.severity];
                return (
                  <li key={finding.id} data-rule={finding.rule} className={`rounded-2xl border p-3 ${tone.chip}`}>
                    <div className="flex items-start gap-2.5">
                      <tone.Icon className={`w-4 h-4 mt-0.5 shrink-0 ${tone.icon}`} aria-label={SEVERITY_LABELS[finding.severity]} />
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-[12.5px] leading-snug">{finding.title}</p>
                        {(finding.uraian || finding.catName) && (
                          <p className="mt-0.5 text-[11px] opacity-80 truncate">
                            {finding.catName}
                            {finding.uraian ? ` › ${finding.uraian}` : ''}
                          </p>
                        )}
                        {finding.detail && <p className="mt-1 text-[11.5px] leading-snug">{finding.detail}</p>}
                        {Math.abs(finding.impact) >= 1 && (
                          <p className="mt-1 text-[11px] font-semibold">
                            Dampak perbaikan ke total: {finding.impact > 0 ? '+' : '−'}
                            {formatRp(Math.abs(finding.impact))}
                          </p>
                        )}
                        {finding.exposure >= 1 && <p className="mt-1 text-[11px] font-semibold">Nilai yang mungkin terhitung ganda: {formatRp(finding.exposure)}</p>}
                      </div>
                      <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                        {finding.itemKey && (
                          <button type="button" onClick={() => look(finding)} className="flex items-center gap-1 rounded-lg border border-black/10 bg-white/70 px-2 py-1 font-semibold hover:bg-white">
                            <Crosshair className="w-3.5 h-3.5" /> Lihat
                          </button>
                        )}
                        {canEdit && finding.fix && (
                          <button type="button" onClick={() => fixOne(finding)} className="flex items-center gap-1 rounded-lg bg-slate-900 px-2 py-1 font-semibold text-white hover:bg-slate-700">
                            <Wand2 className="w-3.5 h-3.5" /> {finding.fix.label}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
