import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, PenLine, Plus, Search, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { DecimalInput } from '../common/DecimalInput';
import {
  KIND_LABELS,
  KIND_LETTERS,
  MAX_RECOMMENDED_OVERHEAD,
  SOURCE_LABELS,
  computeAnalysis,
  createAnalysis,
  findTemplate,
  formatMoney,
  koefText,
  searchTemplates,
  templateBadge,
  templateReference,
} from '../../utils/ahsp';
import { formatRp } from '../../utils/formatters';
import { ITEM_DATABASE } from '../../data/itemDatabase';
import { useProjectCatalog } from '../../hooks/useProjectCatalog';

const CUSTOM = '__custom__';
const BADGE_TONES = {
  official: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  legacy: 'bg-paper-100 text-paper-600 border-paper-300',
  estimate: 'bg-amber-50 text-amber-800 border-amber-200',
};

/**
 * Memilih analisa dari pustaka AHSP (atau membuat analisa kustom) lalu menambahkannya sebagai
 * item pekerjaan ke sebuah kategori RAB.
 */
/** Asal koefisien template: dokumen resmi, catatan konversi, atau padanan resmi untuk tabel lama. */
function TemplateProvenance({ template, reference, onSelect }) {
  const successor = template.successor ? findTemplate(template.successor) : null;
  if (template.legacy) {
    return (
      <div className="rounded-xl border border-paper-300 bg-paper-50 p-2.5 text-[11px] text-paper-700" data-provenance="legacy">
        <p>
          <span className="font-semibold">Koefisien {reference?.short || 'tabel lama'} sudah digantikan.</span> Dipertahankan untuk RAB lama yang
          memakai mutu seri K.
        </p>
        {successor && (
          <button type="button" onClick={() => onSelect(successor)} className="mt-1 font-semibold text-blueprint-700 hover:underline">
            Lihat padanan resmi: {successor.uraian} ({templateReference(successor)?.label})
          </button>
        )}
      </div>
    );
  }
  if (template.source === 'estimasi') {
    return (
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900" data-provenance="estimate">
        {template.note || 'Tidak tercakup tabel resmi — koefisien perkiraan.'} Cocokkan dengan analisa resmi daerah/instansi.
      </p>
    );
  }
  if (!reference) return null;
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] text-emerald-900" data-provenance="official">
      <p>
        Koefisien sesuai tabel <span className="font-semibold">{reference.code}</span> — {reference.title}.
      </p>
      {template.note && <p className="mt-0.5 text-emerald-800">{template.note}</p>}
    </div>
  );
}

export function AhspPickerModal({ initialCategory, onClose, onAdded }) {
  const { state, addAhspItem, showToast } = useBoQ();
  const categories = state.categories;
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(initialCategory || 'all');
  const [selectedId, setSelectedId] = useState(null);
  const [targetCat, setTargetCat] = useState(initialCategory || categories[0]?.id || '');
  const [overhead, setOverhead] = useState(10);
  const [volume, setVolume] = useState(0);
  const [customName, setCustomName] = useState('');
  const [customUnit, setCustomUnit] = useState('m2');
  const { catalog, name: priceListName, loading: catalogLoading } = useProjectCatalog();

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const categoryName = (id) =>
    categories.find((cat) => cat.id === id)?.name || ITEM_DATABASE.categories.find((cat) => cat.id === id)?.name || id;
  const templateCategories = useMemo(() => [...new Set(searchTemplates('').map((template) => template.category))], []);
  const results = useMemo(() => searchTemplates(query, { category: filter === 'all' ? undefined : filter }), [query, filter]);
  const template = results.find((item) => item.id === selectedId) || searchTemplates('').find((item) => item.id === selectedId) || null;
  const isCustom = selectedId === CUSTOM;
  const reference = template ? templateReference(template) : null;

  const analysis = useMemo(
    () => (template ? createAnalysis(template, { overhead, catalog }) : createAnalysis(null, { overhead, catalog })),
    [template, overhead, catalog]
  );
  const result = useMemo(() => computeAnalysis(analysis), [analysis]);

  const select = (next) => {
    setSelectedId(next.id);
    // Kategori tujuan mengikuti kategori analisa bila ada di RAB ini.
    if (categories.some((cat) => cat.id === next.category)) setTargetCat(next.category);
  };

  const add = () => {
    if (!targetCat) {
      showToast('Pilih kategori tujuan lebih dulu.', 'info');
      return;
    }
    if (isCustom && !customName.trim()) {
      showToast('Isi nama pekerjaan untuk analisa kustom.', 'info');
      return;
    }
    const key = addAhspItem(targetCat, {
      uraian: isCustom ? customName.trim() : template.uraian,
      satuan: isCustom ? customUnit.trim() || 'ls' : template.satuan,
      code: 'AHSP',
      source: isCustom ? SOURCE_LABELS.custom : `AHSP ${SOURCE_LABELS[template.source]}`,
      analysis,
      volume,
    });
    if (!key) return;
    showToast(
      isCustom
        ? `Item "${customName.trim()}" ditambahkan. Susun komponen analisanya sekarang.`
        : `"${template.uraian}" ditambahkan ke ${categoryName(targetCat)} (${formatRp(result.unitPrice)}/${template.satuan}).`,
      'success'
    );
    onAdded?.({ catId: targetCat, itemKey: key, openEditor: isCustom });
  };

  const canAdd = isCustom || Boolean(template);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-5xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[92vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ahsp-picker-title"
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
          <h3 id="ahsp-picker-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <Calculator className="w-5 h-5 text-amber-400" />
            Tambah pekerjaan dari analisa (AHSP)
          </h3>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Harga satuan dihitung dari koefisien × harga satuan dasar, lalu ditambah biaya umum &amp; keuntungan. Koefisien bawaan
            mengacu pada SNI / AHSP PUPR yang umum — periksa dan sesuaikan dengan analisa resmi daerah Anda.
          </p>
          <p className="text-[11px] text-amber-300 mt-1">
            Harga dasar: {priceListName}
            {catalogLoading ? ' (memuat…)' : ''}
          </p>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-5 overflow-y-auto md:overflow-hidden">
          {/* Daftar analisa */}
          <div className="md:col-span-2 border-b md:border-b-0 md:border-r border-paper-200 flex flex-col min-h-0">
            <div className="p-3 space-y-2 border-b border-paper-200 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-paper-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cari pekerjaan (mis. beton k-250, plester, keramik)…"
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-paper-300 bg-paper-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blueprint-600"
                  aria-label="Cari analisa"
                />
              </div>
              <label className="flex items-center gap-2 text-[11px] text-paper-600">
                <span className="shrink-0">Kelompok</span>
                <select
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  className="flex-1 min-w-0 rounded-lg border border-paper-300 bg-white py-1 px-1.5 text-[11px] text-paper-800"
                >
                  <option value="all">Semua kelompok</option>
                  {templateCategories.map((id) => (
                    <option key={id} value={id}>
                      {categoryName(id)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <ul className="md:overflow-y-auto md:flex-1 p-2 space-y-1 max-h-72 md:max-h-none overflow-y-auto" aria-label="Daftar analisa">
              <li>
                <button
                  type="button"
                  onClick={() => setSelectedId(CUSTOM)}
                  aria-pressed={isCustom}
                  className={`w-full text-left p-2.5 rounded-xl border text-xs flex items-center gap-2 ${
                    isCustom ? 'border-indigo-500 bg-indigo-50' : 'border-dashed border-paper-300 hover:bg-paper-50'
                  }`}
                >
                  <PenLine className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>
                    <span className="font-semibold block">Analisa kustom</span>
                    <span className="text-[10px] text-paper-500">Susun sendiri komponen upah, bahan &amp; alat</span>
                  </span>
                </button>
              </li>
              {results.length === 0 && <li className="p-3 text-[11px] text-paper-500">Tidak ada analisa yang cocok.</li>}
              {results.map((item) => {
                const price = computeAnalysis(createAnalysis(item, { overhead, catalog })).unitPrice;
                const active = item.id === selectedId;
                const badge = templateBadge(item);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => select(item)}
                      aria-pressed={active}
                      className={`w-full text-left p-2.5 rounded-xl border text-xs ${
                        active ? 'border-blueprint-600 bg-blueprint-50' : 'border-paper-200 hover:bg-paper-50'
                      }`}
                    >
                      <span className="font-semibold text-paper-900 block leading-snug">{item.uraian}</span>
                      <span className="flex items-center justify-between gap-2 mt-1">
                        <span
                          className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded-full border ${BADGE_TONES[badge.tone]}`}
                          title={badge.title}
                          data-template-badge={badge.tone}
                        >
                          {badge.label}
                        </span>
                        <span className="font-mono text-[11px] text-paper-700">
                          {formatRp(price)}/{item.satuan}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Pratinjau & tujuan */}
          <div className="md:col-span-3 flex flex-col min-h-0">
            <div className="p-4 md:overflow-y-auto md:flex-1 space-y-3 text-xs">
              {!canAdd ? (
                <p className="text-paper-500 bg-paper-50 border border-paper-200 rounded-xl p-3">
                  Pilih salah satu analisa di daftar untuk melihat rincian koefisien dan harga satuannya.
                </p>
              ) : isCustom ? (
                <div className="space-y-2">
                  <p className="font-semibold text-paper-900">Analisa kustom</p>
                  <label className="block">
                    <span className="text-[11px] text-paper-600">Nama pekerjaan</span>
                    <input
                      type="text"
                      value={customName}
                      onChange={(event) => setCustomName(event.target.value)}
                      placeholder="mis. Pasang batu alam dinding"
                      className="mt-0.5 w-full px-3 py-2 rounded-xl border border-paper-300 focus:outline-none focus:ring-2 focus:ring-blueprint-600"
                    />
                  </label>
                  <label className="block w-40">
                    <span className="text-[11px] text-paper-600">Satuan</span>
                    <input
                      type="text"
                      value={customUnit}
                      onChange={(event) => setCustomUnit(event.target.value)}
                      className="mt-0.5 w-full px-3 py-2 rounded-xl border border-paper-300 focus:outline-none focus:ring-2 focus:ring-blueprint-600"
                    />
                  </label>
                  <p className="text-[11px] text-paper-500">Setelah ditambahkan, editor analisa terbuka untuk mengisi komponennya.</p>
                </div>
              ) : (
                <>
                  <div>
                    <p className="font-semibold text-paper-900 text-sm leading-snug">{template.uraian}</p>
                    <p className="text-[11px] text-paper-500">
                      Per 1 {template.satuan} · {reference ? <span title={reference.title}>{reference.label}</span> : SOURCE_LABELS[template.source]}
                    </p>
                  </div>
                  <TemplateProvenance template={template} reference={reference} onSelect={select} />
                  <div className="overflow-x-auto rounded-xl border border-paper-200">
                    <table className="w-full text-[11px] min-w-[420px]">
                      <thead className="bg-paper-50 text-paper-600">
                        <tr>
                          <th className="text-left font-semibold px-2.5 py-1.5">Komponen</th>
                          <th className="text-right font-semibold px-2.5 py-1.5">Koef.</th>
                          <th className="text-right font-semibold px-2.5 py-1.5">Harga dasar</th>
                          <th className="text-right font-semibold px-2.5 py-1.5">Jumlah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-paper-100">
                        {['upah', 'bahan', 'alat'].map((kind) =>
                          result.groups[kind].items.length === 0 ? null : (
                            <React.Fragment key={kind}>
                              <tr className="bg-paper-50/60">
                                <td colSpan={3} className="px-2.5 py-1 font-semibold text-paper-700">
                                  {KIND_LETTERS[kind]}. {KIND_LABELS[kind]}
                                </td>
                                <td className="px-2.5 py-1 text-right font-mono font-semibold">{formatMoney(result.groups[kind].total)}</td>
                              </tr>
                              {result.groups[kind].items.map((component) => (
                                <tr key={component.id}>
                                  <td className="px-2.5 py-1">
                                    {component.uraian}
                                    {component.note && <span className="text-paper-400"> ({component.note})</span>}
                                    {component.est && <span className="ml-1 text-[9px] text-amber-700 font-semibold">estimasi</span>}
                                  </td>
                                  <td className="px-2.5 py-1 text-right font-mono whitespace-nowrap">
                                    {koefText(component.koef)} {component.satuan}
                                  </td>
                                  <td className="px-2.5 py-1 text-right font-mono whitespace-nowrap">{formatMoney(component.harga)}</td>
                                  <td className="px-2.5 py-1 text-right font-mono whitespace-nowrap">{formatMoney(component.jumlah)}</td>
                                </tr>
                              ))}
                            </React.Fragment>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                  <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-[11px] font-mono">
                    <dt className="font-sans text-paper-600">D. Jumlah (A + B + C)</dt>
                    <dd className="text-right">{formatMoney(result.subtotal)}</dd>
                    <dt className="font-sans text-paper-600">E. Biaya umum &amp; keuntungan {koefText(overhead)}%</dt>
                    <dd className="text-right">{formatMoney(result.overheadAmount)}</dd>
                    <dt className="font-sans font-bold text-paper-900">F. Harga satuan pekerjaan</dt>
                    <dd className="text-right font-bold text-paper-900">{formatRp(result.unitPrice)}</dd>
                  </dl>
                </>
              )}
            </div>

            <div className="p-4 border-t border-paper-200 bg-paper-50 shrink-0 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="block sm:col-span-1">
                  <span className="text-[11px] text-paper-600">Masukkan ke kategori</span>
                  <select
                    value={targetCat}
                    onChange={(event) => setTargetCat(event.target.value)}
                    className="mt-0.5 w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-[11px]"
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] text-paper-600">Biaya umum &amp; keuntungan (%)</span>
                  <DecimalInput
                    value={overhead}
                    onValue={setOverhead}
                    maxDigits={2}
                    className="mt-0.5 w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-[11px] font-mono"
                    aria-label="Biaya umum dan keuntungan dalam persen"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-paper-600">Volume awal (opsional)</span>
                  <DecimalInput
                    value={volume}
                    onValue={setVolume}
                    maxDigits={3}
                    className="mt-0.5 w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-[11px] font-mono"
                    aria-label="Volume awal"
                  />
                </label>
              </div>
              {overhead > MAX_RECOMMENDED_OVERHEAD && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                  Permen PUPR No. 1/2022 membatasi biaya umum &amp; keuntungan maksimal {MAX_RECOMMENDED_OVERHEAD}%.
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl bg-paper-200 hover:bg-paper-300 text-paper-800 font-semibold">
                  Batal
                </button>
                <button
                  type="button"
                  onClick={add}
                  disabled={!canAdd}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blueprint-700 hover:bg-blueprint-800 text-white font-semibold disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambahkan ke RAB
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
