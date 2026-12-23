import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Loader2, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { detectRabColumns, mergeRabImport, parseRabRows } from '../../utils/importRab';
import { blankState, ensureOrder } from '../../utils/normalize';
import { formatNumber, formatRp } from '../../utils/formatters';
import { confirmDialog } from '../../utils/confirm';

const loadXlsx = () => import('xlsx');

/** Lembar yang paling mungkin berisi RAB: bernama RAB/Detail/Rincian dan punya baris judul yang dikenali. */
function pickSheet(XLSX, workbook) {
  const candidates = [...workbook.SheetNames].sort((a, b) => Number(/rab|detail|rincian/i.test(b)) - Number(/rab|detail|rincian/i.test(a)));
  for (const name of candidates) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: '' });
    if (detectRabColumns(rows)) return { name, rows };
  }
  const name = workbook.SheetNames[0];
  return { name, rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: '' }) };
}

/**
 * Impor RAB dari Excel/CSV: pratinjau kategori & item, laporan pemetaan ke RAB, lalu gabungkan ke RAB
 * yang sedang dibuka atau jadikan proyek baru.
 */
export function ImportRabModal({ onClose, defaultMode = 'merge', onImported }) {
  const { state, activeLibraryId, canCreate, canEdit, isMaster, importRab, showToast } = useBoQ();
  const [file, setFile] = useState(null); // { name, sheet, parsed }
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(defaultMode === 'new' || !canEdit ? 'new' : 'merge');
  const [resetVolumes, setResetVolumes] = useState(false);
  const [usePrices, setUsePrices] = useState(true);
  const input = useRef(null);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const read = async (event) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (!chosen) return;
    setBusy(true);
    try {
      const XLSX = await loadXlsx();
      const workbook = XLSX.read(await chosen.arrayBuffer(), { type: 'array' });
      const sheet = pickSheet(XLSX, workbook);
      setFile({ name: chosen.name, sheet: sheet.name, parsed: parseRabRows(sheet.rows) });
    } catch (error) {
      showToast(`Berkas tidak dapat dibaca: ${error?.message || error}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const parsed = file?.parsed;
  const report = useMemo(() => {
    if (!parsed || parsed.itemCount === 0) return null;
    const target = mode === 'new' ? ensureOrder(blankState()) : state;
    return mergeRabImport(target, parsed, { resetVolumes: mode === 'merge' && resetVolumes, usePrices, canEditStandardPrices: isMaster }).report;
  }, [parsed, mode, resetVolumes, usePrices, isMaster, state]);

  const apply = async () => {
    if (!parsed) return;
    if (mode === 'merge') {
      const ok = await confirmDialog({
        title: `Gabungkan ${parsed.itemCount} item ke RAB "${state.project?.name || 'yang sedang dibuka'}"?`,
        message: `Dari berkas "${file.name}". Bisa dibatalkan dengan Undo.`,
        confirmLabel: 'Gabungkan',
      });
      if (!ok) return;
    }
    if (importRab(parsed, { mode, resetVolumes, usePrices }) !== false) {
      showToast(
        `Impor selesai: ${report.matched} item cocok, ${report.added} item baru${report.newCategories ? `, ${report.newCategories} kategori baru` : ''}${mode === 'new' ? ' — disimpan sebagai draf baru.' : '.'}`,
        'success'
      );
      onImported?.(mode);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-3xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[92vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-rab-title"
      >
        <div className="bg-slate-900 p-4 sm:p-5 text-white relative shrink-0">
          <button type="button" onClick={onClose} className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="import-rab-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <FileUp className="w-5 h-5 text-amber-400" />
            Impor RAB dari Excel
          </h3>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Kolom yang dikenali: <strong>No</strong>, <strong>Uraian</strong>, Kode, Satuan, <strong>Volume</strong>, <strong>Harga Satuan</strong>,
            Jumlah. Baris berjudul nomor romawi/huruf tanpa volume menjadi kategori; baris subtotal, PPN &amp; total dilewati.
            Berkas ekspor aplikasi ini (lembar &quot;RAB Detail&quot;) bisa diimpor kembali.
          </p>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => input.current?.click()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
              {file ? 'Pilih berkas lain' : 'Pilih berkas Excel / CSV'}
            </button>
            <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={read} aria-label="Berkas RAB" />
            {file && (
              <span className="text-paper-600 truncate">
                {file.name} · lembar &quot;{file.sheet}&quot;
              </span>
            )}
          </div>

          {parsed && parsed.warnings.length > 0 && (
            <ul className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2 max-h-24 overflow-y-auto">
              {parsed.warnings.slice(0, 15).map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          )}

          {parsed && parsed.itemCount > 0 && (
            <>
              <div className="rounded-xl border border-paper-200 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-paper-50 text-paper-600">
                    <tr>
                      <th className="text-left font-semibold px-2.5 py-1.5">Kategori</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Item</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-paper-100">
                    {parsed.categories.map((cat) => (
                      <tr key={cat.name}>
                        <td className="px-2.5 py-1.5">{cat.name}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{cat.items.length}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{formatRp(cat.items.reduce((sum, item) => sum + item.volume * item.harga, 0))}</td>
                      </tr>
                    ))}
                    <tr className="bg-paper-50 font-semibold">
                      <td className="px-2.5 py-1.5">Total berkas</td>
                      <td className="px-2.5 py-1.5 text-right font-mono">{formatNumber(parsed.itemCount)}</td>
                      <td className="px-2.5 py-1.5 text-right font-mono">{formatRp(parsed.total)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {parsed.project?.name && (
                <p className="text-xs text-paper-600">
                  Kop proyek: <strong>{parsed.project.name}</strong>
                  {parsed.project.location ? ` · ${parsed.project.location}` : ''}
                  {parsed.project.client ? ` · ${parsed.project.client}` : ''}
                </p>
              )}

              <fieldset className="space-y-1.5">
                <legend className="text-xs font-semibold text-paper-700 mb-1">Tujuan impor</legend>
                {canEdit && (
                  <label className="flex items-start gap-2">
                    <input type="radio" checked={mode === 'merge'} onChange={() => setMode('merge')} className="mt-0.5" />
                    <span>
                      Gabungkan ke RAB yang sedang dibuka{' '}
                      <strong>{state.project?.name || (activeLibraryId ? 'proyek aktif' : 'area kerja')}</strong> — item yang cocok diisi volumenya
                    </span>
                  </label>
                )}
                {canCreate && (
                  <label className="flex items-start gap-2">
                    <input type="radio" checked={mode === 'new'} onChange={() => setMode('new')} className="mt-0.5" />
                    <span>Buat proyek baru dari berkas ini (menjadi draf di Library)</span>
                  </label>
                )}
              </fieldset>
              {mode === 'merge' && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={resetVolumes} onChange={() => setResetVolumes(!resetVolumes)} className="mt-0.5 accent-blueprint-600" />
                  <span>Nolkan volume item lain yang tidak ada di berkas</span>
                </label>
              )}
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={usePrices} onChange={() => setUsePrices(!usePrices)} className="mt-0.5 accent-blueprint-600" />
                <span>Pakai harga satuan dari berkas{isMaster ? '' : ' (harga item standar tetap mengikuti daftar harga — hak Master)'}</span>
              </label>

              {report && (
                <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs bg-paper-50 border border-paper-200 rounded-xl p-3" aria-live="polite">
                  <li>
                    Item cocok (volume diisi): <strong>{report.matched}</strong>
                  </li>
                  <li>
                    Item baru (kustom): <strong>{report.added}</strong>
                  </li>
                  <li>
                    Kategori baru: <strong>{report.newCategories}</strong>
                  </li>
                  <li>
                    Harga diperbarui: <strong>{report.priceUpdates}</strong>
                  </li>
                  {report.priceKept > 0 && (
                    <li>
                      Harga standar dipertahankan: <strong>{report.priceKept}</strong>
                    </li>
                  )}
                  {mode === 'merge' && resetVolumes && (
                    <li>
                      Volume dinolkan: <strong>{report.cleared}</strong>
                    </li>
                  )}
                </ul>
              )}
            </>
          )}
          {parsed && parsed.itemCount === 0 && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">Tidak ada item RAB yang terbaca dari berkas ini.</p>
          )}
        </div>

        <div className="p-3 sm:p-4 border-t border-paper-200 bg-paper-50 flex justify-end gap-2 shrink-0 text-xs">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl bg-paper-200 hover:bg-paper-300 text-paper-800 font-semibold">
            Batal
          </button>
          <button
            type="button"
            onClick={apply}
            disabled={!report || (mode === 'merge' ? !canEdit : !canCreate)}
            className="px-3.5 py-2 rounded-xl bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold disabled:opacity-40"
          >
            {mode === 'new' ? 'Buat proyek' : 'Gabungkan ke RAB'}
          </button>
        </div>
      </div>
    </div>
  );
}
