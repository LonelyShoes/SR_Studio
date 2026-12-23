import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookCopy, Download, FileSpreadsheet, Loader2, Percent, Search, Trash2, Upload, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { engine } from '../../context/cloudStore';
import { DecimalInput } from '../common/DecimalInput';
import { encodePriceListData } from '../../services/cloud/priceLists';
import {
  BUILTIN_PRICE_LIST_ID,
  adjustPrices,
  builtinPriceList,
  exportRows,
  itemKind,
  mergeImport,
  parseImportRows,
} from '../../utils/priceList';
import { KIND_LABELS, formatMoney } from '../../utils/ahsp';
import { confirmDialog } from '../../utils/confirm';

const PAGE = 150;
const ROUNDINGS = [1, 100, 500, 1000];

const loadXlsx = () => import('xlsx');

const BUILTIN_META = (() => {
  const list = builtinPriceList();
  return { id: list.id, name: list.name, region: list.region, year: list.year, itemCount: list.items.length, builtin: true, updatedAt: 0 };
})();

const sameMeta = (a, b) => a && b && a.name === b.name && a.region === b.region && (a.year || null) === (b.year || null) && a.source === b.source;

/**
 * Pengelola daftar harga satuan dasar (banyak daerah & tahun). Semua anggota bisa melihat;
 * Master membuat, menyunting, menyesuaikan massal, mengimpor/mengekspor Excel, dan menghapus.
 */
export function PriceListManagerModal({ onClose, initialListId }) {
  const { isMaster, showToast } = useBoQ();
  const [index, setIndex] = useState([]);
  const [selectedId, setSelectedId] = useState(initialListId || BUILTIN_PRICE_LIST_ID);
  const [base, setBase] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState('all');
  const [showAll, setShowAll] = useState(false);
  const [bulk, setBulk] = useState({ percent: 0, scope: 'filtered', rounding: 100 });
  const [creating, setCreating] = useState(null); // { name, region, year }
  const [importing, setImporting] = useState(null); // { fileName, items, errors, mode, name, region, year }
  const [busy, setBusy] = useState(null);
  const fileInput = useRef(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    let stop = () => {};
    try {
      stop = engine.watchPriceLists(setIndex, (err) => setError(err?.message || String(err)));
    } catch (err) {
      setError(err?.message || String(err));
    }
    const onKey = (event) => {
      if (event.key === 'Escape') closeRef.current(); // lewat pemeriksaan "belum disimpan"
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stop();
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const lists = [BUILTIN_META, ...index];
  const selectedMeta = lists.find((entry) => entry.id === selectedId);
  const editable = isMaster && Boolean(draft) && !draft.builtin;
  const dirty = useMemo(
    () => editable && base && (!sameMeta(draft, base) || JSON.stringify(encodePriceListData(draft)) !== JSON.stringify(encodePriceListData(base))),
    [editable, draft, base]
  );
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  // Muat isi daftar terpilih; muat ulang otomatis bila diubah perangkat lain & tidak ada suntingan lokal.
  useEffect(() => {
    if (!selectedMeta) return undefined;
    if (selectedMeta.builtin) {
      const list = builtinPriceList();
      setBase(list);
      setDraft(list);
      setLoadedAt(0);
      return undefined;
    }
    if (dirtyRef.current && loadedAt) return undefined;
    let cancelled = false;
    engine
      .loadPriceList(selectedMeta.id, { updatedAt: selectedMeta.updatedAt })
      .then((list) => {
        if (cancelled) return;
        setBase(list);
        setDraft(list);
        setLoadedAt(selectedMeta.updatedAt);
      })
      .catch((err) => !cancelled && setError(err?.message || String(err)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMeta?.id, selectedMeta?.updatedAt]);

  const select = async (id) => {
    if (id === selectedId) return;
    if (dirty && !(await confirmDialog({ title: 'Buang perubahan dan pindah daftar?', message: 'Perubahan daftar ini belum disimpan.', confirmLabel: 'Buang perubahan', danger: true }))) return;
    setBase(null);
    setDraft(null);
    setLoadedAt(0);
    setSelectedId(id);
    setShowAll(false);
  };

  const filtered = useMemo(() => {
    if (!draft) return [];
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return draft.items.filter((item) => {
      if (catFilter !== 'all' && item.cat !== catFilter) return false;
      if (kindFilter !== 'all' && itemKind(item) !== kindFilter) return false;
      const hay = `${item.code} ${item.uraian}`.toLowerCase();
      return words.every((word) => hay.includes(word));
    });
  }, [draft, query, catFilter, kindFilter]);
  const shown = showAll ? filtered : filtered.slice(0, PAGE);
  const catName = useMemo(() => new Map((draft?.cats || []).map((cat) => [cat.id, cat.name])), [draft]);

  const run = async (key, task) => {
    setBusy(key);
    try {
      return await task();
    } catch (err) {
      showToast(err?.message || String(err), 'error');
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const setPrice = (key, harga) => setDraft((prev) => ({ ...prev, items: prev.items.map((item) => (item.key === key ? { ...item, harga } : item)) }));
  const setMeta = (field, value) => setDraft((prev) => ({ ...prev, [field]: value }));

  const applyBulk = () => {
    const keys = bulk.scope === 'filtered' ? new Set(filtered.map((item) => item.key)) : null;
    const { list, changed } = adjustPrices(draft, { percent: bulk.percent, keys, rounding: bulk.rounding });
    setDraft(list);
    showToast(
      changed ? `${changed} harga disesuaikan ${bulk.percent > 0 ? '+' : ''}${bulk.percent}% (belum disimpan).` : 'Tidak ada harga yang berubah.',
      changed ? 'success' : 'info'
    );
  };

  const save = () =>
    run('save', async () => {
      await engine.savePriceList(selectedId, draft, base);
      setBase(draft);
      showToast(`Daftar "${draft.name}" disimpan.`, 'success');
    });

  const create = (event) => {
    event.preventDefault();
    const source = draft || builtinPriceList();
    run('create', async () => {
      const id = await engine.createPriceList({
        ...source,
        builtin: false,
        name: creating.name.trim() || `Salinan ${source.name}`,
        region: creating.region.trim(),
        year: Number(creating.year) || null,
        source: source.builtin ? `Disalin dari ${source.name}` : source.source,
      });
      setCreating(null);
      setBase(null);
      setDraft(null);
      setSelectedId(id);
      showToast('Daftar harga baru dibuat. Sesuaikan harganya lalu Simpan.', 'success');
    });
  };

  const remove = async () => {
    if (!(await confirmDialog({ title: `Hapus daftar harga "${draft.name}"?`, message: 'Proyek yang memakainya tetap menyimpan harga terakhirnya.', confirmLabel: 'Hapus daftar', danger: true }))) return;
    run('remove', async () => {
      await engine.deletePriceList(selectedId, draft.name);
      setBase(null);
      setDraft(null);
      setSelectedId(BUILTIN_PRICE_LIST_ID);
      showToast('Daftar harga dihapus.', 'info');
    });
  };

  const exportExcel = () =>
    run('export', async () => {
      const XLSX = await loadXlsx();
      const ws = XLSX.utils.aoa_to_sheet(exportRows(draft));
      ws['!cols'] = [{ wch: 28 }, { wch: 10 }, { wch: 46 }, { wch: 9 }, { wch: 14 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Daftar Harga');
      XLSX.writeFile(wb, `Daftar_Harga_${draft.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}.xlsx`);
    });

  const readImport = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    run('import', async () => {
      const XLSX = await loadXlsx();
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
      const result = parseImportRows(rows, { categories: (draft || builtinPriceList()).cats });
      setImporting({
        fileName: file.name,
        items: result.items,
        errors: result.errors,
        mode: editable ? 'merge' : 'new',
        name: file.name.replace(/\.[^.]+$/, ''),
        region: '',
        year: '',
      });
    });
  };

  const confirmImport = () => {
    if (importing.mode === 'merge') {
      const result = mergeImport(draft, importing.items);
      setDraft(result.list);
      setImporting(null);
      showToast(`Impor: ${result.updated} harga diperbarui, ${result.added} item baru, ${result.unchanged} sama (belum disimpan).`, 'success');
      return;
    }
    run('import', async () => {
      const builtin = builtinPriceList();
      const fresh = mergeImport({ name: importing.name, cats: builtin.cats, items: [] }, importing.items).list;
      const usedCats = new Set(fresh.items.map((item) => item.cat));
      const id = await engine.createPriceList({
        ...fresh,
        cats: fresh.cats.filter((cat) => usedCats.has(cat.id)),
        name: importing.name.trim() || 'Daftar impor',
        region: importing.region.trim(),
        year: Number(importing.year) || null,
        source: `Impor dari ${importing.fileName}`,
      });
      setImporting(null);
      setBase(null);
      setDraft(null);
      setSelectedId(id);
      showToast(`Daftar harga "${importing.name}" dibuat dari ${importing.items.length} baris.`, 'success');
    });
  };

  const close = async () => {
    if (dirty && !(await confirmDialog({ title: 'Tutup dan buang perubahan?', message: 'Perubahan daftar harga belum disimpan.', confirmLabel: 'Buang perubahan', danger: true }))) return;
    onClose();
  };
  closeRef.current = close;

  const input = 'w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blueprint-600';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-6xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[94vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pricelist-title"
      >
        <div className="bg-slate-900 p-4 sm:p-5 text-white relative shrink-0">
          <button type="button" onClick={close} className="absolute top-3.5 right-3.5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="pricelist-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <FileSpreadsheet className="w-5 h-5 text-amber-400" />
            Daftar harga satuan dasar
          </h3>
          <p className="text-xs text-slate-300 mt-1">
            Harga upah, bahan &amp; alat per daerah dan tahun anggaran. {isMaster ? 'Daftar bawaan hanya-baca — duplikat untuk menyesuaikan.' : 'Hanya Master yang dapat mengubah daftar harga.'}
          </p>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-4 overflow-y-auto md:overflow-hidden">
          {/* Daftar */}
          <div className="md:col-span-1 border-b md:border-b-0 md:border-r border-paper-200 flex flex-col min-h-0 text-xs">
            {isMaster && (
              <div className="p-3 border-b border-paper-200 space-y-2 shrink-0">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCreating(creating ? null : { name: `Salinan ${draft?.name || ''}`.trim(), region: draft?.region || '', year: String(draft?.year || new Date().getFullYear()) })}
                    disabled={!draft || busy !== null}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold disabled:opacity-40"
                    title="Buat daftar baru dari daftar yang sedang dipilih"
                  >
                    <BookCopy className="w-3.5 h-3.5" /> Duplikat
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInput.current?.click()}
                    disabled={busy !== null}
                    className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-white border border-paper-300 hover:bg-paper-50 font-semibold disabled:opacity-40"
                    title="Impor daftar harga dari Excel (.xlsx) atau CSV"
                  >
                    <Upload className="w-3.5 h-3.5" /> Impor
                  </button>
                  <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={readImport} aria-label="Berkas daftar harga" />
                </div>
                {creating && (
                  <form onSubmit={create} className="space-y-1.5 bg-paper-50 border border-paper-200 rounded-lg p-2">
                    <input value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} placeholder="Nama daftar" className={input} aria-label="Nama daftar baru" />
                    <div className="flex gap-1.5">
                      <input value={creating.region} onChange={(e) => setCreating({ ...creating, region: e.target.value })} placeholder="Daerah" className={input} aria-label="Daerah" />
                      <input value={creating.year} onChange={(e) => setCreating({ ...creating, year: e.target.value })} placeholder="Tahun" inputMode="numeric" className={`${input} w-20`} aria-label="Tahun" />
                    </div>
                    <button type="submit" disabled={busy !== null} className="w-full px-2 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold disabled:opacity-40">
                      {busy === 'create' ? 'Membuat…' : `Buat dari "${draft?.name}"`}
                    </button>
                  </form>
                )}
              </div>
            )}
            <ul className="p-2 space-y-1 md:overflow-y-auto md:flex-1 max-h-60 md:max-h-none overflow-y-auto" aria-label="Daftar harga">
              {lists.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => select(entry.id)}
                    aria-pressed={entry.id === selectedId}
                    className={`w-full text-left p-2 rounded-xl border ${entry.id === selectedId ? 'border-blueprint-600 bg-blueprint-50' : 'border-paper-200 hover:bg-paper-50'}`}
                  >
                    <span className="font-semibold block leading-snug">{entry.name}</span>
                    <span className="text-xs text-paper-500">
                      {[entry.region, entry.year].filter(Boolean).join(' · ') || '—'} · {entry.itemCount} item
                      {entry.builtin ? ' · bawaan' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Isi daftar */}
          <div className="md:col-span-3 flex flex-col min-h-0 text-xs">
            {importing ? (
              <div className="p-4 space-y-3 md:overflow-y-auto">
                <p className="font-semibold text-sm">Impor &quot;{importing.fileName}&quot;</p>
                <p className="text-paper-600">
                  {importing.items.length} baris harga terbaca. Kolom wajib: <strong>Uraian</strong> &amp; <strong>Harga</strong>; opsional: Kode, Satuan,
                  Kategori (baris judul dideteksi otomatis).
                </p>
                {importing.errors.length > 0 && (
                  <ul className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2 max-h-28 overflow-y-auto">
                    {importing.errors.slice(0, 20).map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                )}
                {importing.items.length > 0 && (
                  <>
                    <fieldset className="space-y-1.5">
                      <legend className="sr-only">Cara impor</legend>
                      {editable && (
                        <label className="flex items-start gap-2">
                          <input type="radio" checked={importing.mode === 'merge'} onChange={() => setImporting({ ...importing, mode: 'merge' })} className="mt-0.5" />
                          <span>
                            Gabungkan ke <strong>{draft.name}</strong>: perbarui harga yang cocok (kode + uraian), tambah yang baru
                          </span>
                        </label>
                      )}
                      <label className="flex items-start gap-2">
                        <input type="radio" checked={importing.mode === 'new'} onChange={() => setImporting({ ...importing, mode: 'new' })} className="mt-0.5" />
                        <span>Buat daftar harga baru dari berkas ini</span>
                      </label>
                    </fieldset>
                    {importing.mode === 'new' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input value={importing.name} onChange={(e) => setImporting({ ...importing, name: e.target.value })} placeholder="Nama daftar" className={input} aria-label="Nama daftar hasil impor" />
                        <input value={importing.region} onChange={(e) => setImporting({ ...importing, region: e.target.value })} placeholder="Daerah" className={input} aria-label="Daerah daftar hasil impor" />
                        <input value={importing.year} onChange={(e) => setImporting({ ...importing, year: e.target.value })} placeholder="Tahun" inputMode="numeric" className={input} aria-label="Tahun daftar hasil impor" />
                      </div>
                    )}
                    <div className="overflow-x-auto rounded-lg border border-paper-200 max-h-56 overflow-y-auto">
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-paper-100">
                          {importing.items.slice(0, 40).map((item, i) => (
                            <tr key={`${item.code}-${item.uraian}-${i}`}>
                              <td className="px-2 py-1 font-mono text-paper-400">{item.code || '—'}</td>
                              <td className="px-2 py-1">{item.uraian}</td>
                              <td className="px-2 py-1">{item.satuan}</td>
                              <td className="px-2 py-1 text-right font-mono">{formatMoney(item.harga)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setImporting(null)} className="px-3 py-1.5 rounded-lg bg-paper-200 hover:bg-paper-300 font-semibold">
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={confirmImport}
                    disabled={importing.items.length === 0 || busy !== null}
                    className="px-3 py-1.5 rounded-lg bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold disabled:opacity-40"
                  >
                    {importing.mode === 'merge' ? 'Gabungkan' : 'Buat daftar'}
                  </button>
                </div>
              </div>
            ) : !draft ? (
              <p className="p-4 flex items-center gap-1.5 text-paper-500">
                {error ? <span className="text-rose-700">{error}</span> : <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Memuat daftar…</>}
              </p>
            ) : (
              <>
                <div className="p-3 border-b border-paper-200 space-y-2 shrink-0">
                  {editable ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <input value={draft.name} onChange={(e) => setMeta('name', e.target.value)} className={`${input} col-span-2`} aria-label="Nama daftar" />
                      <input value={draft.region} onChange={(e) => setMeta('region', e.target.value)} placeholder="Daerah" className={input} aria-label="Daerah daftar" />
                      <input
                        value={draft.year || ''}
                        onChange={(e) => setMeta('year', Number(e.target.value.replace(/\D/g, '')) || null)}
                        placeholder="Tahun"
                        inputMode="numeric"
                        className={input}
                        aria-label="Tahun daftar"
                      />
                      <input value={draft.source} onChange={(e) => setMeta('source', e.target.value)} placeholder="Sumber / dasar hukum" className={`${input} col-span-2 sm:col-span-4`} aria-label="Sumber daftar" />
                    </div>
                  ) : (
                    <div>
                      <p className="font-semibold text-sm">{draft.name}</p>
                      {draft.source && <p className="text-xs text-paper-500">{draft.source}</p>}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 items-center">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 text-paper-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari kode atau uraian…" className={`${input} pl-8`} aria-label="Cari di daftar harga" />
                    </div>
                    <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs max-w-[200px]" aria-label="Saring kategori">
                      <option value="all">Semua kategori</option>
                      {draft.cats.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                    <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} className="rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs" aria-label="Saring jenis">
                      <option value="all">Semua jenis</option>
                      {Object.entries(KIND_LABELS).map(([kind, label]) => (
                        <option key={kind} value={kind}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {editable && (
                    <div className="flex flex-wrap items-center gap-1.5 bg-paper-50 border border-paper-200 rounded-lg p-2">
                      <Percent className="w-3.5 h-3.5 text-paper-500" />
                      <span>Ubah harga</span>
                      <DecimalInput value={bulk.percent} onValue={(percent) => setBulk({ ...bulk, percent })} min={-100} maxDigits={2} className="w-16 text-right font-mono rounded border border-paper-300 py-1 px-1.5" aria-label="Persen perubahan harga" />
                      <span>% untuk</span>
                      <select value={bulk.scope} onChange={(e) => setBulk({ ...bulk, scope: e.target.value })} className="rounded border border-paper-300 bg-white py-1 px-1.5" aria-label="Cakupan perubahan">
                        <option value="filtered">{filtered.length} item hasil saringan</option>
                        <option value="all">semua {draft.items.length} item</option>
                      </select>
                      <span>dibulatkan ke</span>
                      <select value={bulk.rounding} onChange={(e) => setBulk({ ...bulk, rounding: Number(e.target.value) })} className="rounded border border-paper-300 bg-white py-1 px-1.5" aria-label="Pembulatan">
                        {ROUNDINGS.map((value) => (
                          <option key={value} value={value}>
                            Rp {value.toLocaleString('id-ID')}
                          </option>
                        ))}
                      </select>
                      <button type="button" onClick={applyBulk} disabled={!bulk.percent} className="px-2.5 py-1 rounded bg-blueprint-700 text-white font-semibold disabled:opacity-40">
                        Terapkan
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex-1 min-h-0 overflow-auto">
                  <table className="w-full text-xs sm:min-w-[520px]">
                    <thead className="bg-paper-50 text-paper-600 sticky top-0">
                      <tr>
                        <th className="hidden sm:table-cell text-left font-semibold px-2.5 py-1.5 w-20">Kode</th>
                        <th className="text-left font-semibold px-2.5 py-1.5">Uraian</th>
                        <th className="text-left font-semibold px-2 sm:px-2.5 py-1.5 w-12 sm:w-16">Satuan</th>
                        <th className="text-right font-semibold px-2 sm:px-2.5 py-1.5 w-28 sm:w-32">Harga (Rp)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-paper-100">
                      {shown.map((item) => (
                        <tr key={item.key}>
                          <td className="hidden sm:table-cell px-2.5 py-1 font-mono text-paper-500">{item.code || '—'}</td>
                          <td className="px-2 sm:px-2.5 py-1">
                            {item.uraian}
                            {item.code && <span className="sm:hidden ml-1 font-mono text-xs text-paper-400">{item.code}</span>}
                            {catFilter === 'all' && <span className="block text-xs text-paper-400">{catName.get(item.cat)}</span>}
                          </td>
                          <td className="px-2 sm:px-2.5 py-1">{item.satuan}</td>
                          <td className="px-2 sm:px-2.5 py-1 text-right">
                            {editable ? (
                              <DecimalInput
                                value={item.harga}
                                onValue={(harga) => setPrice(item.key, harga)}
                                maxDigits={2}
                                className="w-24 sm:w-28 text-right font-mono rounded border border-paper-300 py-1 px-1.5"
                                aria-label={`Harga ${item.uraian}`}
                              />
                            ) : (
                              <span className="font-mono">{formatMoney(item.harga)}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {filtered.length > shown.length && (
                    <button type="button" onClick={() => setShowAll(true)} className="w-full py-2 text-xs font-semibold text-blueprint-700 hover:bg-paper-50">
                      Tampilkan semua {filtered.length} item
                    </button>
                  )}
                  {filtered.length === 0 && <p className="p-3 text-paper-500">Tidak ada item yang cocok.</p>}
                </div>
                <div className="p-3 border-t border-paper-200 bg-paper-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex gap-2">
                    <button type="button" onClick={exportExcel} disabled={busy !== null} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-paper-300 hover:bg-paper-100 font-semibold disabled:opacity-40">
                      <Download className="w-3.5 h-3.5" /> Ekspor Excel
                    </button>
                    {editable && (
                      <button type="button" onClick={remove} disabled={busy !== null} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-paper-600 hover:text-red-700 font-semibold disabled:opacity-40">
                        <Trash2 className="w-3.5 h-3.5" /> Hapus daftar
                      </button>
                    )}
                  </div>
                  {editable && (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setDraft(base)} disabled={!dirty || busy !== null} className="px-3 py-1.5 rounded-lg bg-paper-200 hover:bg-paper-300 font-semibold disabled:opacity-40">
                        Batalkan perubahan
                      </button>
                      <button type="button" onClick={save} disabled={!dirty || busy !== null} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold disabled:opacity-40">
                        {busy === 'save' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Simpan
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

