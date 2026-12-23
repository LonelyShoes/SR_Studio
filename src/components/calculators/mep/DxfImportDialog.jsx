import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileUp, X } from 'lucide-react';
import { formatNumber } from '../../../utils/formatters';
import { readDxfFile } from '../../../utils/calc/dxf';
import { defaultMapping, findArchitecture, findPlans, guessScale, importPlan, inventory } from '../../../utils/calc/dxfMep';
import { hostOf, wallResult } from '../../../utils/calc/planWalls';
import { POINT_TYPES, lineColor, resolveLine, wallSegments } from '../../../utils/calc/mepLayout';

const LAYER_ROLES = [['', 'Abaikan'], ['listrik', 'Jalur kabel'], ['ab', 'Pipa air bersih'], ['ak', 'Pipa air kotor'], ['abk', 'Pipa air bekas'], ['dinding', 'Dinding'], ['pintu', 'Pintu'], ['jendela', 'Jendela, roster'], ['kolom', 'Kolom'], ['latar', 'Latar saja']];
const UNITS = [[0.001, 'milimeter'], [0.01, 'sentimeter'], [1, 'meter'], [0.0254, 'inci']];
const GROUP_NAMES = { listrik: 'Listrik', air: 'Plumbing' };
const REASONS = {
  dwg: 'Berkas DWG belum bisa dibaca di browser. Di AutoCAD pilih Save As, jenis berkas AutoCAD DXF (*.dxf), lalu impor berkas DXF itu.',
  binary: 'DXF biner belum didukung. Simpan ulang sebagai DXF ASCII (Save As, Tools, Options, DXF Options, ASCII).',
};
const select = 'min-h-[44px] sm:min-h-0 min-w-0 rounded-lg border border-paper-300 bg-white px-2 py-1.5 text-xs text-paper-900';

/** Gambar kecil denah dinding: dinding setebal aslinya, bukaan berwarna. */
function WallThumb({ plan: { layout, box } }) {
  const [w, h] = [box[2] - box[0], box[3] - box[1]];
  const unit = Math.max(w / 220, h / 110, 0.004);
  const line = (p, stroke, strokeWidth, key) => <line key={key} x1={p[0]} y1={-p[1]} x2={p[2]} y2={-p[3]} stroke={stroke} strokeWidth={strokeWidth} />;
  return (
    <svg viewBox={`${-unit * 8} ${-h - unit * 8} ${w + unit * 16} ${h + unit * 16}`} className="h-28 w-full rounded-lg bg-paper-100" aria-hidden="true">
      {layout.wl.map((wall) => line(wall.p, '#5b6663', Math.max(wall.t, unit * 1.6), wall.i))}
      {layout.op.map((o) => {
        const { ux = 1, uy = 0 } = hostOf(layout, o) || {};
        return line([o.x - (ux * o.l) / 2, o.y - (uy * o.l) / 2, o.x + (ux * o.l) / 2, o.y + (uy * o.l) / 2], o.k === 'pintu' ? '#f59e0b' : '#38bdf8', Math.max(0.15, unit * 2.6), o.i);
      })}
    </svg>
  );
}

/** Gambar kecil satu denah supaya mudah dikenali sebelum diimpor. */
function PlanThumb({ layout }) {
  const walls = wallSegments(layout);
  const xs = [...walls.flatMap((s) => [s[0], s[2]]), ...layout.pts.map((p) => p.x), ...layout.runs.flatMap((r) => r.p.map((p) => p[0]))];
  const ys = [...walls.flatMap((s) => [s[1], s[3]]), ...layout.pts.map((p) => p.y), ...layout.runs.flatMap((r) => r.p.map((p) => p[1]))];
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const unit = Math.max((x2 - x1) / 220, (y2 - y1) / 110, 0.004);
  const lines = [...layout.circuits.map((c) => c.i), 'ab', 'ak', 'abk'].map((id) => resolveLine(layout, id));
  return (
    <svg viewBox={`${x1 - unit * 8} ${-y2 - unit * 8} ${x2 - x1 + unit * 16} ${y2 - y1 + unit * 16}`} className="h-28 w-full rounded-lg bg-paper-100" aria-hidden="true">
      <path d={walls.map(([a, b, c, d]) => `M${a} ${-b}L${c} ${-d}`).join('')} stroke="#5b6663" strokeWidth={unit * 1.4} fill="none" />
      {lines.flatMap((l) => l.runs.map((run, i) => <polyline key={`${l.id}${i}`} points={run.p.map(([x, y]) => `${x},${-y}`).join(' ')} stroke={lineColor(layout, l.id)} strokeWidth={unit * 1.8} fill="none" />))}
      {layout.pts.map((p) => <circle key={p.i} cx={p.x} cy={-p.y} r={unit * 3.4} fill={POINT_TYPES[p.t].color} />)}
    </svg>
  );
}

function WallSummary({ plan: { layout, box, copies } }) {
  const { openings, length } = wallResult(layout);
  return (
    <span>
      <b className="block">{formatNumber(length, 1)} m dinding</b>
      <span className="block text-paper-700">{openings.pintu} pintu, {openings.jendela} jendela{layout.co.length > 0 && `, ${layout.co.length} kolom`}</span>
      <span className="block text-paper-700">{formatNumber(box[2] - box[0], 1)} × {formatNumber(box[3] - box[1], 1)} m{copies > 1 && `, ada ${copies} yang sama`}</span>
    </span>
  );
}

/** Impor DXF: baca berkas → kenali blok & layer → pilih denah → jadi titik dan jalur terukur. */
export function DxfImportDialog({ open, group, onClose, onImport }) {
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const [blockMap, setBlockMap] = useState({});
  const [layerMap, setLayerMap] = useState({});
  const [scale, setScale] = useState(0.001);
  const [heights, setHeights] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [picked, setPicked] = useState(null);
  const walls = group === 'dinding';
  const abort = useRef(null);
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  useEffect(() => () => abort.current?.abort(), []);

  const load = async (source) => {
    if (!source) return;
    abort.current?.abort();
    abort.current = new AbortController();
    setError('');
    setFile(null);
    setPicked(null);
    setProgress(0);
    try {
      const dxf = await readDxfFile(source, { onProgress: setProgress, signal: abort.current.signal });
      const inv = inventory(dxf);
      setBlockMap(defaultMapping(inv.blocks));
      setLayerMap(defaultMapping(inv.layers));
      setScale(inv.scale || guessScale((inv.symbols.length > 1 ? inv.symbols : inv.texts).map((s) => [s.x, s.y])));
      setFile({ name: source.name, dxf, inv });
    } catch (problem) {
      if (problem.reason !== 'aborted') setError(REASONS[problem.reason] || 'Berkas tidak bisa dibaca sebagai DXF. Simpan ulang gambarnya sebagai DXF ASCII lalu coba lagi.');
    }
    setProgress(null);
  };

  const plans = useMemo(() => {
    if (!file) return [];
    const architecture = findArchitecture(file.dxf, layerMap, scale);
    if (walls) return architecture.plans.map((plan, index) => ({ index, ...importPlan(plan, architecture.backdrop, file.inv, { scale }), box: plan.box, copies: plan.copies }));
    const found = findPlans(file.inv, file.dxf, blockMap, layerMap, scale);
    const main = found.plans.filter((plan) => plan.symbols.length >= 3);
    return (main.length ? main : found.plans).slice(0, 12).map((plan, index) => ({ index, ...importPlan(plan, found.backdrop, file.inv, { scale, heights, wallPlans: architecture.plans }), box: plan.box }));
  }, [file, blockMap, layerMap, scale, heights, walls]);

  // Awal: denah pertama untuk instalasi yang sedang dibuka.
  const chosen = picked ?? plans.filter((plan) => plan.groups.includes(group)).slice(0, 1).map((plan) => plan.index);
  const toggle = (plan) => setPicked(chosen.includes(plan.index)
    ? chosen.filter((index) => index !== plan.index)
    : [...chosen.filter((index) => !plans[index]?.groups.some((g) => plan.groups.includes(g))), plan.index]);


  if (!open) return null;
  const wanted = (item) => (walls ? ['dinding', 'pintu', 'jendela', 'kolom'].includes(item.guess) : item.guess);
  const rows = (items) => (showAll ? items : items.filter(wanted));

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="dxf-title" className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-paper-300 bg-white text-paper-900 shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-paper-300 px-4 py-3 sm:px-5">
          <div>
            <h3 id="dxf-title" className="font-heading text-lg font-bold">Impor gambar CAD</h3>
            <p className="text-xs text-paper-700">{walls ? 'Dinding, pintu, jendela, dan kolom' : 'Titik, jalur, dan tinggi pasang'} diambil dari berkas DXF. Berkasnya dibaca di perangkat ini, tidak diunggah.</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Tutup impor" className="rounded-lg p-2 text-paper-700 hover:bg-paper-100"><X className="h-5 w-5" /></button>
        </div>

        <div className="space-y-5 overflow-y-auto p-4 text-xs sm:p-5">
          <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-dashed border-paper-500 bg-paper-50 p-4 hover:bg-paper-100 focus-within:ring-2 focus-within:ring-blueprint-500">
            <FileUp className="h-5 w-5 shrink-0 text-blueprint-600" aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words text-sm font-bold">{file ? file.name : 'Pilih berkas DXF'}</span>
            <input type="file" accept=".dxf,.dwg" className="sr-only" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ''; }} />
            <span className="rounded-lg bg-blueprint-600 px-3 py-2 font-bold text-white">{file ? 'Ganti berkas' : 'Pilih berkas'}</span>
          </label>
          {progress !== null && (
            <div role="progressbar" aria-label="Membaca gambar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-paper-300">
              <div className="h-full bg-blueprint-600" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
          {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>}

          {file && (
            <>
              <section>
                <h4 className="text-sm font-bold">Pilih denah</h4>
                <p className="mb-2 text-paper-700">{walls ? 'Pilih denah satu lantai. Kuning adalah pintu, biru adalah jendela atau roster.' : 'Satu denah listrik dan satu denah plumbing bisa dimasukkan sekaligus. Keduanya ditumpuk memakai dinding yang sama.'}</p>
                {plans.length === 0 && <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">{walls ? 'Belum ada dinding yang dikenali. Tandai layer dinding, pintu, jendela, dan kolom gambar ini di bawah, dan pastikan satuannya benar.' : 'Belum ada simbol yang dikenali. Cocokkan nama blok gambar ini dengan jenis titiknya di bawah.'}</p>}
                <ul className="grid grid-cols-1 gap-3 xs:grid-cols-2 sm:grid-cols-3">
                  {plans.map((plan) => (
                    <li key={plan.index}>
                      <label data-plan={plan.index} className={`block cursor-pointer rounded-xl border-2 p-2 focus-within:ring-2 focus-within:ring-blueprint-500 ${chosen.includes(plan.index) ? 'border-blueprint-600 bg-blueprint-50' : 'border-paper-300 hover:border-paper-500'}`}>
                        {walls ? <WallThumb plan={plan} /> : <PlanThumb layout={plan.layout} />}
                        <span className="mt-2 flex items-start gap-2">
                          <input type="checkbox" checked={chosen.includes(plan.index)} onChange={() => toggle(plan)} className="mt-0.5 h-4 w-4 accent-blueprint-600" />
                          {walls ? <WallSummary plan={plan} /> : <span>
                            <b className="block">{plan.groups.map((g) => GROUP_NAMES[g]).join(' + ')}, {plan.layout.pts.length} titik</b>
                            <span className="text-paper-700">{plan.layout.runs.length} garis, {formatNumber(plan.box[2] - plan.box[0], 1)} × {formatNumber(plan.box[3] - plan.box[1], 1)} m</span>
                            {plan.heights > 0 && <span className="block text-paper-700">{plan.heights} tinggi pasang terbaca</span>}
                          </span>}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <label className="flex items-center gap-2">Satuan gambar
                  <select value={UNITS.some(([u]) => u === scale) ? scale : 0.001} onChange={(e) => { setScale(Number(e.target.value)); setPicked(null); }} className={select}>
                    {UNITS.map(([u, name]) => <option key={u} value={u}>{name}</option>)}
                  </select>
                </label>
                {!walls && <label className="flex items-center gap-2">
                  <input type="checkbox" checked={heights} onChange={(e) => setHeights(e.target.checked)} className="h-4 w-4 accent-blueprint-600" />
                  Pakai tinggi pasang dari teks di dekat simbol
                </label>}
              </section>

              <section>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-sm font-bold">{walls ? 'Arti layer' : 'Arti blok dan layer'}</h4>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="h-4 w-4 accent-blueprint-600" />
                    Tampilkan yang tidak dikenali
                  </label>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {[['Blok simbol', file.inv.blocks, blockMap, setBlockMap, [['', 'Abaikan'], ['auto', 'Titik buangan (menurut pipanya)'], ...Object.entries(POINT_TYPES).filter(([, type]) => !type.upper).map(([id, type]) => [id, type.name])]], ['Layer garis', file.inv.layers, layerMap, setLayerMap, walls ? LAYER_ROLES.filter(([id]) => !['listrik', 'ab', 'ak', 'abk'].includes(id)) : LAYER_ROLES]].slice(walls ? 1 : 0).map(([title, items, map, setMap, options]) => (
                    <div key={title} className="min-w-0">
                      <p className="mb-1 font-bold text-paper-700">{title}</p>
                      <ul className="max-h-56 divide-y divide-paper-300 overflow-y-auto rounded-xl border border-paper-300">
                        {rows(items).slice(0, 150).map((item) => (
                          <li key={item.key} className="flex items-center gap-2 px-2 py-1.5">
                            <span className="min-w-0 flex-1 break-words">{item.name} <span className="text-paper-700">({item.n})</span></span>
                            <select aria-label={`Arti ${item.name}`} value={map[item.key] || ''} onChange={(e) => { setMap({ ...map, [item.key]: e.target.value }); setPicked(null); }} className={`${select} w-36 shrink-0`}>
                              {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                            </select>
                          </li>
                        ))}
                        {rows(items).length === 0 && <li className="p-3 text-paper-700">Tidak ada yang dikenali.</li>}
                      </ul>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-paper-300 px-4 py-3 sm:px-5">
          <button type="button" onClick={onClose} className="rounded-xl border border-paper-300 px-4 py-2.5 text-xs font-bold text-paper-800 hover:bg-paper-100">Batal</button>
          <button type="button" disabled={!chosen.some((index) => plans[index])} onClick={() => onImport(chosen.map((index) => plans[index]).filter(Boolean))} className="rounded-xl bg-blueprint-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blueprint-700 disabled:opacity-40">
            Masukkan ke denah
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
