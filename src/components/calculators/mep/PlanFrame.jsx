import React, { Suspense, lazy } from 'react';
import { Box, FileUp, Map as MapIcon } from 'lucide-react';
import { WallCanvas } from './WallCanvas';
import { DxfImportDialog } from './DxfImportDialog';
import { useFloor } from './PlanFloors';
import { CameraButtons, ViewButtons, toolButton } from './planUi';

const PlanView3D = lazy(() => import('./PlanView3D'));

/**
 * Kerangka editor denah: impor, 2D/3D, alat, bidang gambar, dan panel samping (`children`).
 * `doc` dari usePlanDoc; `tools` = [id, nama, ikon, hanya2D]; `view` diteruskan ke kanvas 2D dan 3D. `stacked`: panel di bawah denah, untuk kolom sempit.
 */
export function PlanFrame({ doc, tools, intro, hint, label, empty, view, onSelect, onPlace = () => {}, onDelete, stacked = false, children, ...rest }) {
  const { layout, commit, show3d, no3d, setMode, tool, setTool, selection, controls } = doc;
  const drawing = tool === 'wall' || tool === 'bound';
  const { below, stack } = useFloor();
  const onKey = doc.keyHandler(onDelete);
  const onKeyDown = (e) => {
    // Editor ini sering berada di dalam formulir: Enter di isiannya tidak boleh mengirim formulir.
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault();
    onKey(e);
  };
  return (
    <section {...rest} data-mode={show3d ? '3d' : '2d'} onKeyDown={onKeyDown} className="overflow-hidden rounded-2xl border border-paper-300 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <p className="min-w-0 flex-1 basis-56 text-xs text-paper-700">{intro}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => doc.setImporting(true)} className={toolButton(false)}><FileUp className="h-4 w-4" aria-hidden="true" /> Impor DXF</button>
          <div role="group" aria-label="Tampilan denah" className="flex gap-1">
            <button type="button" aria-pressed={!show3d} onClick={() => setMode('2d')} className={toolButton(!show3d)}><MapIcon className="h-4 w-4" aria-hidden="true" /> 2D</button>
            <button type="button" aria-pressed={show3d} disabled={no3d} onClick={() => setMode('3d')} className={`${toolButton(show3d)} disabled:opacity-40`}><Box className="h-4 w-4" aria-hidden="true" /> 3D</button>
          </div>
        </div>
      </div>
      <div role="toolbar" aria-label="Alat denah" className="flex gap-1.5 overflow-x-auto px-4 py-3 sm:flex-wrap">
        {tools.filter(([, , , flat]) => !flat || !show3d).map(([id, name, Icon]) => (
          <button key={id} type="button" aria-pressed={tool === id} onClick={() => setTool(id)} className={`${toolButton(tool === id)} shrink-0 whitespace-nowrap`}><Icon className="h-4 w-4" strokeDasharray={id === 'bound' ? '3 4' : undefined} aria-hidden="true" /> {name}</button>
        ))}
      </div>

      <div className={`border-t border-paper-300 ${stacked ? '' : 'lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]'}`}>
        <div>
          <div className="relative h-[56vh] max-h-[640px] min-h-[320px] bg-paper-200" tabIndex={0} aria-label={label}>
            {show3d ? (
              <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-xs text-paper-700">Memuat tampilan 3D…</p>}>
                <PlanView3D controls={controls} layout={layout} stack={stack} {...view} group="dinding" tool="select" selected={selection?.id || null} onSelect={(id, kind) => onSelect(id ? { kind: kind || 'opening', id } : null)} onDrag={() => {}} onPlace={() => {}} onFail={() => doc.setNo3d(true)} />
              </Suspense>
            ) : (
              <WallCanvas controls={controls} layout={layout} below={below?.layout} {...view} tool={tool} selection={selection} onSelect={onSelect} onDraft={doc.setDraft} onCommit={commit} onPlace={onPlace} />
            )}
            <ViewButtons controls={controls} onUndo={doc.undo} canUndo={doc.canUndo} />
            {show3d && <CameraButtons controls={controls} />}
            {layout.wl.length === 0 && tool === 'select' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                <div className="pointer-events-auto max-w-sm rounded-2xl border border-paper-300 bg-white p-5 text-center">
                  <p className="text-sm font-bold text-paper-900">{empty[0]}</p>
                  <p className="mt-1 text-xs text-paper-700">{empty[1]}</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={() => doc.setImporting(true)} className="min-h-[44px] rounded-xl bg-blueprint-600 px-4 text-xs font-bold text-white hover:bg-blueprint-700">Impor DXF</button>
                    <button type="button" onClick={() => { setMode('2d'); setTool('room'); }} className="min-h-[44px] rounded-xl border border-paper-300 px-4 text-xs font-bold text-paper-800 hover:bg-paper-100">Gambar ruang</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-paper-700">
            <span role="status">{hint}</span>
            {drawing && !show3d && <button type="button" onClick={() => controls.current?.finish()} className={toolButton(true)}>Selesai</button>}
          </div>
        </div>
        <div className={`space-y-5 border-t border-paper-300 p-4 text-xs ${stacked ? '' : 'lg:max-h-[700px] lg:overflow-y-auto lg:border-l lg:border-t-0'}`}>{children}</div>
      </div>
      <DxfImportDialog open={doc.importing} group="dinding" onClose={() => doc.setImporting(false)} onImport={doc.importPlan} />
    </section>
  );
}

/** Keterangan pengali cluster di panel samping. */
export const UnitsNote = ({ units }) => units > 1 && <p className="text-paper-700">Denah dianggap satu unit, lalu dikalikan {units} unit. Bila gambarnya sudah memuat semua unit, matikan pengali di Cluster &amp; multi-unit.</p>;
