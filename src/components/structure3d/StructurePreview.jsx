import React, { Component, Suspense, lazy, useDeferredValue, useMemo, useRef, useState } from 'react';
import { Box, Ruler, RotateCcw, Scissors, ZoomIn, ZoomOut } from 'lucide-react';
import { buildStructureModel, LAYERS, MATERIALS } from '../../utils/structure3d/model';
import { useCalcReplay } from '../../hooks/calcReplay';
import { StructuralCrossSectionVisualizer } from '../common/StructuralCrossSectionVisualizer';

const Viewer3D = lazy(() => import('./Viewer3D'));

/** Preferensi tampilan (3D/2D) — hanya di perangkat ini, tidak ikut sinkron data kalkulator. */
const MODE_KEY = 'sr_studio_preview_mode_v1';
const readMode = () => {
  try {
    return localStorage.getItem(MODE_KEY) === '2d' ? '2d' : '3d';
  } catch {
    return '3d';
  }
};

const VIEW_BUTTONS = [
  ['iso', 'Isometri'],
  ['front', 'Depan'],
  ['side', 'Samping'],
  ['top', 'Atas'],
];
const SHELL_MODES = [
  ['solid', 'Padat'],
  ['transparent', 'Tembus'],
  ['hidden', 'Sembunyi'],
];

const layerDefaults = (model) => {
  const display = model?.display || {};
  return Object.fromEntries(Object.keys(LAYERS).map((key) => [key, display[key] !== false]));
};

/** Jika pustaka 3D gagal dimuat/dibuat, jatuh ke gambar 2D tanpa merusak halaman. */
class ViewerBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    this.props.onFail?.(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const chip = (active) =>
  `rounded-md px-2 py-1 font-semibold transition-colors ${active ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'}`;
const iconButton = 'rounded-md bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700 hover:text-white';

/**
 * Pratinjau struktur interaktif: model 3D (putar, zoom, geser, potong, info bagian) + gambar kerja 2D lama sebagai tab kedua.
 * `type`/`params` → utils/structure3d/model.js; `twoD` = props StructuralCrossSectionVisualizer (opsional).
 */
export function StructurePreview(props) {
  return useCalcReplay() ? null : <Preview {...props} />;
}

function Preview({ type, params, twoD, className = '' }) {
  const paramsKey = JSON.stringify(params ?? {});
  const model = useMemo(() => buildStructureModel(type, JSON.parse(paramsKey)), [type, paramsKey]);
  const shownModel = useDeferredValue(model);
  const [mode, setModeState] = useState(readMode);
  const [failed, setFailed] = useState(false);
  const [shellMode, setShellMode] = useState(model?.display.shell || 'solid');
  const [layers, setLayers] = useState(() => layerDefaults(model));
  const [cut, setCut] = useState(0);
  const [dims, setDims] = useState(true);
  const [modelType, setModelType] = useState(model?.type);
  const viewerRef = useRef(null);

  // Jenis elemen berganti (mis. sloof → kolom): kembali ke tampilan bawaan jenis itu.
  if (model?.type !== modelType) {
    setModelType(model?.type);
    setShellMode(model?.display.shell || 'solid');
    setLayers(layerDefaults(model));
    setCut(0);
  }

  const display = useMemo(() => ({ shellMode, layers, cut, dims }), [shellMode, layers, cut, dims]);
  if (!model) return null;

  const setMode = (next) => {
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // penyimpanan lokal tidak tersedia — tetap berfungsi tanpa mengingat pilihan
    }
  };
  const show3d = mode === '3d' && !failed;
  // "Kulit" yang bisa padat/tembus/sembunyi: beton (bawaan), pasangan batu, atau penutup atap.
  const shellLayer = model.shell?.layer || 'concrete';
  const hasShell = model.layers.includes(shellLayer);
  const otherLayers = model.layers.filter((layer) => layer !== shellLayer && LAYERS[layer]);
  const shellLabel = model.shell?.label || (model.type === 'batukali' ? 'Pasangan' : 'Beton');

  return (
    <div
      data-sr3d-preview={model.type}
      data-mode={show3d ? '3d' : '2d'}
      data-stats={JSON.stringify(model.stats)}
      className={`overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900 text-white shadow-xl ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-amber-300">Pratinjau struktur</p>
          <h3 className="text-sm font-bold text-white" title={model.title}>
            {model.title}
          </h3>
        </div>
        <div role="group" aria-label="Jenis pratinjau" className="flex rounded-lg bg-slate-950 p-0.5 text-xs">
          <button type="button" aria-pressed={show3d} onClick={() => setMode('3d')} disabled={failed} className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-bold ${show3d ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white disabled:opacity-40'}`}>
            <Box className="h-3.5 w-3.5" /> 3D
          </button>
          {twoD && (
            <button type="button" aria-pressed={!show3d} onClick={() => setMode('2d')} className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-bold ${!show3d ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'}`}>
              <Ruler className="h-3.5 w-3.5" /> Gambar 2D
            </button>
          )}
        </div>
      </div>

      {show3d ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800 px-3 py-2 text-xs">
            <div role="group" aria-label="Sudut pandang" className="flex gap-1">
              {VIEW_BUTTONS.map(([key, label]) => (
                <button key={key} type="button" onClick={() => viewerRef.current?.view(key)} className={chip(false)}>
                  {label}
                </button>
              ))}
            </div>
            {hasShell && (
              <div role="group" aria-label={`Tampilan ${shellLabel.toLowerCase()}`} className="flex items-center gap-1 sm:ml-1">
                <span className="text-slate-400">{shellLabel}:</span>
                {SHELL_MODES.map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={shellMode === key} onClick={() => setShellMode(key)} className={chip(shellMode === key)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            <div role="group" aria-label="Lapisan" className="flex flex-wrap gap-1 sm:ml-1">
              {otherLayers.map((layer) => (
                <button key={layer} type="button" aria-pressed={layers[layer] !== false} onClick={() => setLayers((current) => ({ ...current, [layer]: current[layer] === false }))} className={chip(layers[layer] !== false)}>
                  {LAYERS[layer]}
                </button>
              ))}
              <button type="button" aria-pressed={dims} onClick={() => setDims((value) => !value)} className={chip(dims)}>
                Dimensi
              </button>
            </div>
            {model.cut && (
              <label className="flex items-center gap-1.5 text-slate-300 sm:ml-1">
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                Potong
                <input type="range" min="0" max="95" value={Math.round(cut * 100)} onChange={(e) => setCut(Number(e.target.value) / 100)} aria-label="Potong penampang" className="h-1 w-24 accent-amber-400" />
              </label>
            )}
            <div className="ml-auto flex gap-1">
              <button type="button" aria-label="Perbesar" title="Perbesar" onClick={() => viewerRef.current?.zoom(0.8)} className={iconButton}>
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button type="button" aria-label="Perkecil" title="Perkecil" onClick={() => viewerRef.current?.zoom(1.25)} className={iconButton}>
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button type="button" aria-label="Kembalikan tampilan" title="Kembalikan tampilan" onClick={() => viewerRef.current?.view('reset')} className={iconButton}>
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="relative h-[300px] bg-[#0b1324] sm:h-[380px] lg:h-[420px]">
            <ViewerBoundary onFail={() => setFailed(true)}>
              <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-slate-400">Memuat pratinjau 3D…</div>}>
                <Viewer3D ref={viewerRef} model={shownModel} display={display} onFail={() => setFailed(true)} ariaLabel={`${model.title}. Seret untuk memutar, gulir atau cubit untuk zoom.`} />
              </Suspense>
            </ViewerBoundary>
            <p className="pointer-events-none absolute bottom-2 left-3 right-3 text-xs text-slate-400">
              <span className="sm:hidden">Geser: putar · Cubit: zoom · Ketuk bagian: info</span>
              <span className="hidden sm:inline">Seret: putar · Scroll/cubit: zoom · Klik kanan/Shift+seret: geser · Klik bagian: info · Klik ganda: reset</span>
            </p>
          </div>
        </>
      ) : (
        <div className="p-3">
          {failed && <p className="mb-2 rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-200">Perangkat/peramban ini tidak mendukung pratinjau 3D (WebGL); menampilkan gambar 2D.</p>}
          {twoD ? <StructuralCrossSectionVisualizer {...twoD} hideIso /> : <p className="text-xs text-slate-400">Gambar 2D belum tersedia untuk elemen ini.</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-x-3 gap-y-1.5 border-t border-slate-800 px-3 py-2 text-xs">
        {model.legend.map((item) => (
          <span key={`${item.mat}-${item.label}`} className="flex items-center gap-1.5 text-slate-300">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm ring-1 ring-white/20" style={{ background: MATERIALS[item.mat]?.color }} />
            {item.label}
            {item.value && <b className="font-semibold text-white">{item.value}</b>}
          </span>
        ))}
      </div>
      {model.note && <p className="border-t border-slate-800 px-3 py-2 text-xs text-amber-200/90">{model.note}</p>}
    </div>
  );
}
