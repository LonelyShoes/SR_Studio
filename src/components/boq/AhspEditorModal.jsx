import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BadgeCheck, Calculator, Lock, Plus, RefreshCw, RotateCcw, Search, Trash2, Unlink, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { DecimalInput } from '../common/DecimalInput';
import {
  AHSP_KINDS,
  KIND_LABELS,
  KIND_LETTERS,
  LIBRARY_STATUS,
  MAX_RECOMMENDED_OVERHEAD,
  SOURCE_LABELS,
  analysisLibraryStatus,
  componentFromCatalog,
  computeAnalysis,
  createAnalysis,
  encodeAnalysis,
  formatMoney,
  koefText,
  newComponentId,
  normalizeAnalysis,
  refreshAnalysisPrices,
  searchCatalog,
  upgradeAnalysis,
} from '../../utils/ahsp';
import { formatRp } from '../../utils/formatters';
import { useProjectCatalog } from '../../hooks/useProjectCatalog';
import { confirmDialog } from '../../utils/confirm';

const LIBRARY_TONES = {
  ok: 'text-emerald-900 bg-emerald-50 border-emerald-200',
  warn: 'text-amber-900 bg-amber-50 border-amber-200',
  info: 'text-paper-700 bg-paper-50 border-paper-200',
};

const findItem = (state, catId, itemKey) =>
  state.categories.find((cat) => cat.id === catId)?.items.find((item) => item.key === itemKey) || null;

/**
 * Editor Analisa Harga Satuan Pekerjaan untuk satu item RAB. Perubahan disusun di draf lokal dan
 * diterapkan sekaligus dengan "Simpan" (satu langkah undo, satu entri riwayat).
 */
export function AhspEditorModal({ catId, itemKey, onClose }) {
  const { state, canEdit, updateItemAnalysis, showToast } = useBoQ();
  const item = findItem(state, catId, itemKey);
  const [draft, setDraft] = useState(() => normalizeAnalysis(item?.ahsp) || createAnalysis(null));
  const baseline = useRef(encodeAnalysis(item?.ahsp));
  const [search, setSearch] = useState('');
  const { catalog, name: priceListName } = useProjectCatalog();
  const editable = canEdit && Boolean(item?.custom);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const result = useMemo(() => computeAnalysis(draft), [draft]);
  // Kolom teks diikat ke draf MENTAH (belum dinormalisasi) agar spasi & isian kosong tidak hilang saat mengetik.
  const rawById = useMemo(() => new Map(draft.comps.map((c) => [c.id, c])), [draft]);
  const suggestions = useMemo(() => (search.trim() ? searchCatalog(search, catalog, 8) : []), [search, catalog]);
  const library = useMemo(() => analysisLibraryStatus(draft), [draft]);
  const live = encodeAnalysis(item?.ahsp);
  const priceDiffers = Boolean(item) && result.unitPrice !== Math.round(Number(item.harga) || 0);
  const dirty = encodeAnalysis(draft) !== baseline.current || priceDiffers;
  const remoteChanged = live !== baseline.current;

  if (!item) {
    return (
      <Shell onClose={onClose} title="Analisa harga satuan">
        <p className="p-5 text-xs text-paper-600">Item ini sudah tidak ada di RAB (mungkin dihapus pengguna lain).</p>
      </Shell>
    );
  }

  const volume = Number(item.volume) || 0;
  const update = (id, patch) => setDraft((prev) => ({ ...prev, comps: prev.comps.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const remove = (id) => setDraft((prev) => ({ ...prev, comps: prev.comps.filter((c) => c.id !== id) }));
  const addCatalog = (entry) => {
    setDraft((prev) => ({ ...prev, comps: [...prev.comps, componentFromCatalog(entry, 0)] }));
    setSearch('');
  };
  const addManual = (kind) =>
    setDraft((prev) => ({
      ...prev,
      comps: [...prev.comps, { id: newComponentId(), kind, code: '', uraian: `${KIND_LABELS[kind]} baru`, satuan: kind === 'upah' ? 'OH' : 'unit', koef: 0, harga: 0 }],
    }));

  const refreshPrices = () => {
    const { analysis, changed } = refreshAnalysisPrices(draft, catalog);
    if (!analysis || changed.length === 0) {
      showToast(`Semua harga dasar sudah sama dengan daftar "${priceListName}".`, 'info');
      return;
    }
    setDraft(analysis);
    showToast(`${changed.length} harga dasar diperbarui dari daftar "${priceListName}". Tekan Simpan untuk menerapkan.`, 'success');
  };

  const canRestore = editable && library && (library.status === 'previous' || library.status === 'edited');
  const restoreTemplate = () => {
    const next = upgradeAnalysis(draft, catalog);
    if (!next) return;
    setDraft(next);
    showToast(
      `Koefisien dikembalikan ke ${library.ref && library.template.source !== 'estimasi' ? `tabel ${library.ref.label}` : 'template'} (harga dasar tetap). Tekan Simpan untuk menerapkan.`,
      'success'
    );
  };

  const loadLatest = () => {
    setDraft(normalizeAnalysis(item.ahsp) || createAnalysis(null));
    baseline.current = live;
  };

  const save = () => {
    if (!dirty) {
      onClose();
      return;
    }
    if (updateItemAnalysis(catId, itemKey, draft)) {
      showToast(`Analisa "${item.uraian}" disimpan: ${formatRp(result.unitPrice)}/${item.satuan}.`, 'success');
      onClose();
    }
  };

  const detach = async () => {
    const ok = await confirmDialog({
      title: `Lepas analisa dari "${item.uraian}"?`,
      message: `Harga satuan ${formatRp(item.harga)} tetap, tetapi tidak lagi bisa ditelusuri koefisiennya.`,
      confirmLabel: 'Lepas analisa',
    });
    if (!ok) return;
    if (updateItemAnalysis(catId, itemKey, null)) {
      showToast(`Analisa "${item.uraian}" dilepas.`, 'info');
      onClose();
    }
  };

  const inputClass = 'w-full text-right font-mono px-1.5 py-1 rounded border border-paper-300 bg-white text-xs focus:outline-none focus:ring-1 focus:ring-blueprint-500';

  return (
    <Shell
      onClose={onClose}
      title="Analisa harga satuan"
      subtitle={`${item.uraian} · per 1 ${item.satuan} · ${SOURCE_LABELS[draft.src] || SOURCE_LABELS.custom}`}
    >
      <div className="p-4 sm:p-5 overflow-y-auto space-y-3 text-xs">
        {!editable && (
          <p className="flex items-center gap-1.5 text-xs text-paper-600 bg-paper-50 border border-paper-200 rounded-lg p-2">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            {canEdit ? 'Analisa item standar tidak dapat disunting.' : 'Hanya melihat — Anda Peninjau di proyek ini.'}
          </p>
        )}
        {priceDiffers && !remoteChanged && (
          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2">
            Harga item di RAB ({formatRp(item.harga)}) berbeda dari hasil analisa ini — mungkin diubah langsung dari perangkat
            versi lama. {editable ? 'Simpan untuk menyelaraskan.' : ''}
          </p>
        )}
        {library && library.status !== 'custom' && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 text-xs rounded-lg border p-2 ${LIBRARY_TONES[LIBRARY_STATUS[library.status].tone]}`}
            data-library-status={library.status}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
              <span>
                <span className="font-semibold">{LIBRARY_STATUS[library.status].label}</span>
                {library.ref && (
                  <span title={library.ref.title}>
                    {' '}
                    · dasar: {library.ref.label}
                  </span>
                )}
                {library.status === 'previous' && ' — tabel resmi terbaru memakai koefisien berbeda.'}
                {library.status === 'legacy' && ' — pertimbangkan padanan resmi terbaru lewat "Tambah dari AHSP".'}
              </span>
            </span>
            {canRestore && (
              <button type="button" onClick={restoreTemplate} className="flex items-center gap-1 font-semibold underline" data-restore-template>
                <RotateCcw className="w-3.5 h-3.5" />
                {library.ref && library.template.source !== 'estimasi' ? `Pakai koefisien ${library.ref.badge}` : 'Kembalikan koefisien template'}
              </button>
            )}
          </div>
        )}
        {remoteChanged && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2">
            <span>Analisa item ini baru saja diubah pengguna lain.</span>
            <button type="button" onClick={loadLatest} className="font-semibold underline">
              Muat versi terbaru
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-paper-200">
          <table className="w-full text-xs min-w-[640px]">
            <thead className="bg-paper-50 text-paper-600">
              <tr>
                <th className="text-left font-semibold px-2 py-1.5">Uraian</th>
                <th className="text-left font-semibold px-2 py-1.5 w-20">Satuan</th>
                <th className="text-right font-semibold px-2 py-1.5 w-24">Koefisien</th>
                <th className="text-right font-semibold px-2 py-1.5 w-28">Harga dasar</th>
                <th className="text-right font-semibold px-2 py-1.5 w-28">Jumlah</th>
                {volume > 0 && <th className="text-right font-semibold px-2 py-1.5 w-28">Kebutuhan ({koefText(volume)} {item.satuan})</th>}
                {editable && <th className="w-8" aria-label="Aksi" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-paper-100">
              {AHSP_KINDS.map((kind) => (
                <React.Fragment key={kind}>
                  <tr className="bg-paper-50/70">
                    <td colSpan={4} className="px-2 py-1 font-semibold text-paper-700">
                      {KIND_LETTERS[kind]}. {KIND_LABELS[kind]}
                    </td>
                    <td className="px-2 py-1 text-right font-mono font-semibold">{formatMoney(result.groups[kind].total)}</td>
                    {volume > 0 && <td />}
                    {editable && (
                      <td className="px-1 py-1 text-center">
                        <button
                          type="button"
                          onClick={() => addManual(kind)}
                          className="p-1 rounded text-paper-500 hover:text-blueprint-700 hover:bg-blueprint-50"
                          title={`Tambah komponen ${KIND_LABELS[kind].toLowerCase()} manual`}
                          aria-label={`Tambah komponen ${KIND_LABELS[kind].toLowerCase()} manual`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                  {result.groups[kind].items.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-2 py-1.5 text-paper-400 italic">
                        Belum ada komponen.
                      </td>
                    </tr>
                  )}
                  {result.groups[kind].items.map((component) => {
                    const manual = !component.code;
                    const raw = rawById.get(component.id) || component;
                    return (
                      <tr key={component.id}>
                        <td className="px-2 py-1">
                          {editable && manual ? (
                            <input
                              type="text"
                              value={raw.uraian}
                              onChange={(event) => update(component.id, { uraian: event.target.value })}
                              className="w-full px-1.5 py-1 rounded border border-paper-300 text-xs"
                              aria-label="Uraian komponen"
                            />
                          ) : (
                            <span>
                              {component.uraian}
                              {component.code && <span className="ml-1 font-mono text-xs text-paper-400">{component.code}</span>}
                            </span>
                          )}
                          {component.note && <span className="block text-xs text-paper-400">{component.note}</span>}
                          {component.est && <span className="text-xs text-amber-700 font-semibold">harga estimasi</span>}
                        </td>
                        <td className="px-2 py-1">
                          {editable && manual ? (
                            <input
                              type="text"
                              value={raw.satuan}
                              onChange={(event) => update(component.id, { satuan: event.target.value })}
                              className="w-full px-1.5 py-1 rounded border border-paper-300 text-xs"
                              aria-label="Satuan komponen"
                            />
                          ) : (
                            component.satuan
                          )}
                        </td>
                        <td className="px-2 py-1 text-right">
                          {editable ? (
                            <DecimalInput
                              value={component.koef}
                              onValue={(koef) => update(component.id, { koef })}
                              className={inputClass}
                              aria-label={`Koefisien ${component.uraian}`}
                            />
                          ) : (
                            <span className="font-mono">{koefText(component.koef)}</span>
                          )}
                        </td>
                        <td className="px-2 py-1 text-right">
                          {editable ? (
                            <DecimalInput
                              value={component.harga}
                              onValue={(harga) => update(component.id, { harga, est: undefined })}
                              maxDigits={2}
                              className={inputClass}
                              aria-label={`Harga dasar ${component.uraian}`}
                            />
                          ) : (
                            <span className="font-mono">{formatMoney(component.harga)}</span>
                          )}
                        </td>
                        <td className="px-2 py-1 text-right font-mono whitespace-nowrap">{formatMoney(component.jumlah)}</td>
                        {volume > 0 && (
                          <td className="px-2 py-1 text-right font-mono whitespace-nowrap text-paper-600">
                            {koefText(Math.round(component.koef * volume * 1000) / 1000)} {component.satuan}
                          </td>
                        )}
                        {editable && (
                          <td className="px-1 py-1 text-center">
                            <button
                              type="button"
                              onClick={() => remove(component.id)}
                              className="p-1 rounded text-paper-400 hover:text-red-600 hover:bg-red-50"
                              aria-label={`Hapus komponen ${component.uraian}`}
                              title="Hapus komponen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        {editable && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-paper-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tambah komponen dari daftar harga (ketik kode atau nama, mis. semen, tukang batu, M.47)…"
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-dashed border-paper-400 bg-white focus:border-solid focus:border-blueprint-600 focus:outline-none"
              aria-label="Cari komponen dari daftar harga"
            />
            {suggestions.length > 0 && (
              <ul className="mt-1 rounded-xl border border-paper-200 bg-white shadow-lg divide-y divide-paper-100 max-h-56 overflow-y-auto">
                {suggestions.map((entry) => (
                  <li key={`${entry.code}|${entry.uraian}`}>
                    <button
                      type="button"
                      onClick={() => addCatalog(entry)}
                      className="w-full text-left px-3 py-1.5 hover:bg-blueprint-50 flex items-center justify-between gap-2 text-xs"
                    >
                      <span>
                        <span className="font-mono text-paper-400 mr-1">{entry.code || '—'}</span>{' '}
                        {entry.uraian}
                        <span className="text-paper-400"> · {KIND_LABELS[entry.kind]}</span>
                      </span>
                      <span className="font-mono shrink-0">
                        {formatMoney(entry.harga)}/{entry.satuan}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
          <div className="text-xs text-paper-500 leading-relaxed space-y-1">
            <p>
              Koefisien bawaan mengacu pada SNI / AHSP PUPR yang umum. Sesuaikan dengan analisa resmi daerah Anda sebelum dipakai untuk
              penawaran.
            </p>
            {editable && (
              <button type="button" onClick={refreshPrices} className="inline-flex items-center gap-1 font-semibold text-blueprint-700 hover:underline">
                <RefreshCw className="w-3 h-3" />
                Perbarui harga dasar dari daftar harga
              </button>
            )}
            {editable && (
              <p className="text-xs text-paper-400">Daftar harga proyek: {priceListName}</p>
            )}
          </div>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-xs font-mono bg-paper-50 border border-paper-200 rounded-xl p-3">
            <dt className="font-sans text-paper-600">D. Jumlah (A + B + C)</dt>
            <dd className="text-right">{formatMoney(result.subtotal)}</dd>
            <dt className="font-sans text-paper-600 flex items-center gap-1.5">
              E. Biaya umum &amp; keuntungan
              {editable ? (
                <DecimalInput
                  value={draft.overhead}
                  onValue={(overhead) => setDraft((prev) => ({ ...prev, overhead: Math.min(100, overhead) }))}
                  maxDigits={2}
                  className="w-12 text-right font-mono px-1 py-0.5 rounded border border-paper-300 bg-white"
                  aria-label="Biaya umum dan keuntungan dalam persen"
                />
              ) : (
                <span>{koefText(draft.overhead)}</span>
              )}
              %
            </dt>
            <dd className="text-right">{formatMoney(result.overheadAmount)}</dd>
            <dt className="font-sans font-bold text-paper-900">F. Harga satuan pekerjaan</dt>
            <dd className="text-right font-bold text-paper-900">{formatRp(result.unitPrice)}</dd>
          </dl>
        </div>
        {draft.overhead > MAX_RECOMMENDED_OVERHEAD && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
            Permen PUPR No. 1/2022 membatasi biaya umum &amp; keuntungan maksimal {MAX_RECOMMENDED_OVERHEAD}%.
          </p>
        )}
      </div>

      <div className="p-3 sm:p-4 border-t border-paper-200 bg-paper-50 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
        {editable && item.ahsp ? (
          <button type="button" onClick={detach} className="inline-flex items-center gap-1 text-paper-600 hover:text-red-700 font-semibold">
            <Unlink className="w-3.5 h-3.5" />
            Lepas analisa
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl bg-paper-200 hover:bg-paper-300 text-paper-800 font-semibold">
            {editable ? 'Batal' : 'Tutup'}
          </button>
          {editable && (
            <button
              type="button"
              onClick={save}
              className="px-3.5 py-2 rounded-xl bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold"
            >
              {dirty ? `Simpan (${formatRp(result.unitPrice)})` : 'Simpan'}
            </button>
          )}
        </div>
      </div>
    </Shell>
  );
}

function Shell({ title, subtitle, onClose, children }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-4xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[92vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ahsp-editor-title"
      >
        <div className="bg-slate-900 p-4 sm:p-5 text-white relative shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
          <h3 id="ahsp-editor-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <Calculator className="w-5 h-5 text-amber-400" />
            {title}
          </h3>
          {subtitle && <p className="text-xs text-slate-300 truncate">{subtitle}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}
