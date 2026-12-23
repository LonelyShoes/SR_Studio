import React, { Suspense, lazy, useMemo } from 'react';
import { Box, FileUp, Map as MapIcon, Minus, MousePointer2, Square, Trash2 } from 'lucide-react';
import { formatNumber } from '../../../utils/formatters';
import { findRooms, removeBoundary, roomTotals, updateRoomTag } from '../../../utils/calc/planRooms';
import { removeOpening, removeWall } from '../../../utils/calc/planWalls';
import { WallCanvas } from './WallCanvas';
import { DxfImportDialog } from './DxfImportDialog';
import { CameraButtons, Field, ViewButtons, field, metres, toolButton } from './planUi';
import { usePlanDoc } from './usePlanDoc';

const PlanView3D = lazy(() => import('./PlanView3D'));
const area = (value) => `${formatNumber(value, 2)} m²`;
const USES = {
  floor: { name: 'lantai', skip: 'nf', edge: 'Plint', edgeKey: 'plint', intro: 'Luas lantai diukur di antara muka dinding. Plint mengikuti keliling ruang, dikurangi lebar pintu.' },
  ceiling: { name: 'plafon', skip: 'nc', edge: 'Lis', edgeKey: 'perimeter', intro: 'Luas plafon diukur di antara muka dinding. Lis mengikuti keliling ruang.' },
};
const HINTS = {
  select: 'Ketuk ruang untuk mengubah nama atau mengecualikannya. Seret area kosong untuk menggeser denah.',
  room: 'Seret dari satu sudut ruang ke sudut seberangnya.',
  wall: 'Ketuk tiap ujung dinding, lalu tekan Selesai.',
  bound: 'Ketuk dari dinding ke dinding untuk menutup teras atau memisahkan ruang tanpa sekat, lalu tekan Selesai.',
};

/** Denah ruang untuk lantai (`use="floor"`) dan plafon (`use="ceiling"`): ruang dicari dari dinding di denah bersama. */
export function RoomPlanEditor({ value, onChange, use, units = 1 }) {
  const doc = usePlanDoc({ value, onChange });
  const { stored, layout, commit, show3d, no3d, setMode, tool, setTool, selection, setSelection, controls } = doc;
  const info = USES[use];
  const rooms = useMemo(() => findRooms(layout), [layout]);
  const totals = roomTotals(rooms, use);
  const isEmpty = layout.wl.length === 0;

  const room = selection?.kind === 'face' && rooms.find((r) => r.id === selection.id);
  const bound = selection?.kind === 'bound' && layout.bl.find((b) => b.i === selection.id);
  const wall = selection?.kind === 'wall' && layout.wl.find((w) => w.i === selection.id);
  const opening = selection?.kind === 'opening' && layout.op.find((o) => o.i === selection.id);
  const tag = (target, patch) => {
    const next = updateRoomTag(stored, target, patch);
    commit(next, selection?.kind === 'face' && selection.id === target.id ? { kind: 'face', id: next.rm.at(-1).i } : undefined);
  };
  const remove = () => {
    if (bound) commit(removeBoundary(stored, bound.i), null);
    else if (wall) commit(removeWall(stored, wall.i), null);
    else if (opening) commit(removeOpening(stored, opening.i), null);
  };
  const removable = bound ? 'garis batas' : wall ? 'dinding' : opening ? 'bukaan' : null;
  const tools = [['select', 'Pilih', MousePointer2], ...(show3d ? [] : [['room', 'Ruang', Square], ['wall', 'Dinding', Minus], ['bound', 'Garis batas', Minus]])];

  return (
    <section data-room-plan={use} data-mode={show3d ? '3d' : '2d'} onKeyDown={doc.keyHandler(removable ? remove : null)} className="overflow-hidden rounded-2xl border border-paper-300 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <p className="min-w-0 flex-1 basis-56 text-xs text-paper-700">{info.intro} Denahnya sama dengan Kalkulator Dinding dan MEP.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => doc.setImporting(true)} className={toolButton(false)}><FileUp className="h-4 w-4" aria-hidden="true" /> Impor DXF</button>
          <div role="group" aria-label="Tampilan denah" className="flex gap-1">
            <button type="button" aria-pressed={!show3d} onClick={() => setMode('2d')} className={toolButton(!show3d)}><MapIcon className="h-4 w-4" aria-hidden="true" /> 2D</button>
            <button type="button" aria-pressed={show3d} disabled={no3d} onClick={() => setMode('3d')} className={`${toolButton(show3d)} disabled:opacity-40`}><Box className="h-4 w-4" aria-hidden="true" /> 3D</button>
          </div>
        </div>
      </div>
      <div role="toolbar" aria-label="Alat denah" className="flex gap-1.5 overflow-x-auto px-4 py-3 sm:flex-wrap">
        {tools.map(([id, name, Icon]) => (
          <button key={id} type="button" aria-pressed={tool === id} onClick={() => setTool(id)} className={`${toolButton(tool === id)} shrink-0 whitespace-nowrap`}><Icon className="h-4 w-4" strokeDasharray={id === 'bound' ? '3 4' : undefined} aria-hidden="true" /> {name}</button>
        ))}
      </div>

      <div className="border-t border-paper-300 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <div className="relative h-[56vh] max-h-[640px] min-h-[320px] bg-paper-200" tabIndex={0} aria-label="Bidang denah ruang">
            {show3d ? (
              <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-xs text-paper-700">Memuat tampilan 3D…</p>}>
                <PlanView3D controls={controls} layout={layout} rooms={rooms} use={use} group="dinding" tool="select" selected={selection?.id || null} onSelect={(id, kind) => setSelection(id ? { kind: kind || 'opening', id } : null)} onDrag={() => {}} onPlace={() => {}} onFail={() => doc.setNo3d(true)} />
              </Suspense>
            ) : (
              <WallCanvas controls={controls} layout={layout} rooms={rooms} use={use} tool={tool} selection={selection} onSelect={setSelection} onDraft={doc.setDraft} onCommit={commit} onPlace={() => {}} />
            )}
            <ViewButtons controls={controls} onUndo={doc.undo} canUndo={doc.canUndo} />
            {show3d && <CameraButtons controls={controls} />}
            {isEmpty && tool === 'select' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                <div className="pointer-events-auto max-w-sm rounded-2xl border border-paper-300 bg-white p-5 text-center">
                  <p className="text-sm font-bold text-paper-900">Belum ada ruang di denah</p>
                  <p className="mt-1 text-xs text-paper-700">Ambil dinding dan nama ruang dari DXF, atau gambar ruangnya sendiri.</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={() => doc.setImporting(true)} className="min-h-[44px] rounded-xl bg-blueprint-600 px-4 text-xs font-bold text-white hover:bg-blueprint-700">Impor DXF</button>
                    <button type="button" onClick={() => { setMode('2d'); setTool('room'); }} className="min-h-[44px] rounded-xl border border-paper-300 px-4 text-xs font-bold text-paper-800 hover:bg-paper-100">Gambar ruang</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-paper-700">
            <span role="status">{HINTS[tool] || HINTS.select}</span>
            {(tool === 'wall' || tool === 'bound') && !show3d && <button type="button" onClick={() => controls.current?.finish()} className={toolButton(true)}>Selesai</button>}
          </div>
        </div>

        <div className="space-y-5 border-t border-paper-300 p-4 text-xs lg:max-h-[700px] lg:overflow-y-auto lg:border-l lg:border-t-0">
          {room && (
            <div data-room-selection className="space-y-3">
              <Field label="Nama ruang"><input value={room.tag?.n ?? room.n} onChange={(e) => tag(room, { n: e.target.value })} className={field} /></Field>
              <label className="flex min-h-[44px] items-center gap-2 text-paper-800 sm:min-h-0">
                <input type="checkbox" checked={room.wet} onChange={(e) => tag(room, { b: e.target.checked ? 1 : undefined })} className="h-4 w-4 accent-blueprint-600" />
                Area basah (tanpa plint)
              </label>
              <p className="text-paper-700">{area(room.area)}, keliling dinding {metres(room.perimeter)}{room.doors > 0 && `, pintu ${metres(room.doors)}`}.</p>
            </div>
          )}
          {removable && <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus {removable}</button>}

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-paper-900">Luas {info.name}{units > 1 ? ' per unit' : ''}</h3>
            <dl className="space-y-1.5 rounded-xl border border-paper-300 p-3 text-paper-800">
              <div className="flex justify-between gap-3"><dt>{info.edge}</dt><dd data-room-edge>{metres(totals[info.edgeKey])}</dd></div>
              {totals.wet > 0 && <div className="flex justify-between gap-3"><dt>Termasuk area basah</dt><dd>{area(totals.wet)}</dd></div>}
              <div className="flex items-baseline justify-between gap-3 border-t border-paper-300 pt-1.5 font-bold text-paper-900"><dt>{totals.count} ruang</dt><dd data-room-total className="text-base">{area(totals.area)}</dd></div>
            </dl>
            {units > 1 && <p className="text-paper-700">Denah dianggap satu unit, lalu dikalikan {units} unit. Bila gambarnya sudah memuat semua unit, matikan pengali di Cluster &amp; multi-unit.</p>}
          </div>

          {rooms.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-paper-900">Ruang yang dihitung</h3>
              <ul data-room-list className="mt-2 divide-y divide-paper-200 rounded-xl border border-paper-300">
                {rooms.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 px-3">
                    <label className="flex h-11 items-center pr-1 sm:h-9"><input type="checkbox" aria-label={`Hitung ${r.n}`} checked={r[use]} onChange={(e) => tag(r, { [info.skip]: e.target.checked ? undefined : 1 })} className="h-4 w-4 accent-blueprint-600" /></label>
                    <button type="button" onClick={() => setSelection({ kind: 'face', id: r.id })} className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left text-paper-900 hover:underline sm:min-h-[36px]">
                      <span className="truncate font-bold">{r.n}</span>
                      <span className={`shrink-0 ${r[use] ? '' : 'text-paper-600 line-through'}`}>{area(r.area)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!isEmpty && <p className="text-paper-700">{rooms.length === 0 ? 'Belum ada ruang tertutup. ' : ''}Teras dan ruang tanpa sekat baru terbaca setelah sisi terbukanya ditutup dengan Garis batas.</p>}
        </div>
      </div>
      <DxfImportDialog open={doc.importing} group="dinding" onClose={() => doc.setImporting(false)} onImport={doc.importPlan} />
    </section>
  );
}
