import React, { Suspense, lazy, useCallback, useMemo, useRef, useState } from 'react';
import { Box, Eraser, FileUp, Map as MapIcon, Maximize, Minus, MousePointer2, Square, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { useBoQ } from '../../../context/BoQContext';
import { formatNumber } from '../../../utils/formatters';
import { confirmDialog } from '../../../utils/confirm';
import { mergeImport } from '../../../utils/calc/dxfMep';
import { cm, newId, normalizeLayout } from '../../../utils/calc/mepLayout';
import {
  OPENING_TYPES,
  addOpening,
  moveOpening,
  openingGroups,
  removeOpening,
  removeRoom,
  removeWall,
  setWallLength,
  updateOpening,
  updateRoom,
  updateWall,
  wallHeight,
  wallLength,
  wallResult,
} from '../../../utils/calc/planWalls';
import { DecimalInput } from '../../common/DecimalInput';
import { WallCanvas } from './WallCanvas';
import { DxfImportDialog } from './DxfImportDialog';
import { Field, field, iconButton, metres, readMode, saveMode, toolButton } from './planUi';

const PlanView3D = lazy(() => import('./PlanView3D'));
const area = (value) => `${formatNumber(value, 2)} m²`;
const HINTS = {
  room: 'Seret dari satu sudut ruang ke sudut seberangnya. Dinding dihitung dari as ke as.',
  wall: 'Ketuk tiap ujung dinding. Ketuk titik terakhir sekali lagi atau tekan Selesai.',
};

/** Denah dinding 2D/3D; luas dinding, pintu, dan jendela diturunkan dari gambarnya. Denahnya sama dengan denah MEP. */
export function WallPlanEditor({ value, onChange, units = 1 }) {
  const { showToast } = useBoQ();
  const stored = useMemo(() => normalizeLayout(value), [value]);
  const [draft, setDraft] = useState(null);
  const [mode, setModeState] = useState(readMode);
  const [no3d, setNo3d] = useState(false);
  const [tool, setTool] = useState('select');
  const [selection, setSelection] = useState(null);
  const [importing, setImporting] = useState(false);
  const [past, setPast] = useState([]);
  const controls = useRef(null);
  const layout = draft || stored;
  const result = useMemo(() => wallResult(layout), [layout]);
  const groups = useMemo(() => openingGroups(layout), [layout]);
  const show3d = mode === '3d' && !no3d;
  const isEmpty = layout.wl.length === 0;

  const commit = useCallback((next, select) => {
    setDraft(null);
    if (next !== stored) {
      setPast((items) => [...items.slice(-39), stored]);
      onChange(next);
    }
    if (select !== undefined) setSelection(select);
  }, [stored, onChange]);
  const undo = () => {
    if (!past.length) return;
    onChange(past.at(-1));
    setPast(past.slice(0, -1));
    setSelection(null);
  };
  const setMode = (next) => {
    setModeState(next);
    if (tool === 'wall' || tool === 'room') setTool('select');
    saveMode(next);
  };

  const place = (x, y) => {
    const id = newId('o');
    const next = addOpening(stored, tool, x, y, id);
    if (next === stored) showToast(`Ketuk tepat di dinding untuk menaruh ${OPENING_TYPES[tool].name.toLowerCase()}.`, 'warning');
    else commit(next, { kind: 'opening', id });
  };
  const drag3d = (id, patch, done) => {
    if (!patch) {
      setDraft(null);
      return;
    }
    const opening = stored.op.find((o) => o.i === id);
    if (!opening) return;
    const next = patch.z !== undefined
      ? updateOpening(stored, id, { z: cm(Math.round(Math.max(0, Math.min(stored.wh - opening.h, patch.z - opening.h / 2)) * 20) / 20) })
      : moveOpening(stored, id, patch.x, patch.y);
    if (done) commit(next);
    else setDraft(next);
  };

  const opening = selection?.kind === 'opening' && layout.op.find((o) => o.i === selection.id);
  const wall = selection?.kind === 'wall' && layout.wl.find((w) => w.i === selection.id);
  const room = selection?.kind === 'room' && layout.rooms.find((r) => r.i === selection.id);
  const wallRow = wall && result.items.find((row) => row.id === wall.i);
  const remove = () => {
    if (opening) commit(removeOpening(stored, opening.i), null);
    else if (wall) commit(removeWall(stored, wall.i), null);
    else if (room) commit(removeRoom(stored, room.i), null);
  };
  const onKeyDown = (e) => {
    if (importing || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && (opening || wall || room)) remove();
    else if (e.key === 'Escape') {
      controls.current?.cancel?.();
      setTool('select');
    } else if (e.key === 'Enter' && tool === 'wall' && e.target.tagName !== 'BUTTON') controls.current?.finish?.();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const clear = async () => {
    if (!(await confirmDialog({ title: 'Hapus semua dinding dan bukaan?', message: 'Titik dan jalur MEP tetap ada. Bisa dikembalikan dengan tombol Urungkan.', confirmLabel: 'Hapus', danger: true }))) return;
    commit({ ...stored, wl: [], op: [], rooms: [], bg: { w: [], d: [] } }, null);
  };
  const importPlan = async ([plan]) => {
    if (stored.wl.length && !(await confirmDialog({ title: 'Ganti dinding di denah ini?', message: 'Dinding, pintu, dan jendela diganti dengan isi gambar. Bisa dikembalikan dengan tombol Urungkan.', confirmLabel: 'Ganti' }))) return;
    const merged = mergeImport(stored, plan.layout, ['dinding']);
    commit(merged.layout, null);
    setImporting(false);
    requestAnimationFrame(() => controls.current?.fit());
    const text = `${plan.layout.wl.length} dinding dan ${plan.layout.op.length} bukaan masuk ke denah.`;
    if (merged.aligned) showToast(`${text} Periksa tinggi dinding dan bukaannya.`, 'success');
    else showToast(`${text} Letaknya tidak cocok dengan denah MEP yang sudah ada; periksa posisi titik MEP.`, 'warning');
  };

  const heightInput = (input, onValue, label) => <DecimalInput aria-label={label} min={0.1} value={input} maxDigits={2} onValue={onValue} className={field} />;
  const patchGroup = (group, patch) => {
    const ids = new Set(group.ids);
    commit({ ...stored, op: stored.op.map((o) => (ids.has(o.i) ? { ...o, ...patch } : o)) });
  };
  const hint = tool === 'select'
    ? show3d ? 'Klik dinding atau penanda bukaan. Seret penanda untuk menggeser, ↕ untuk mengubah ambang bawah.' : 'Seret dinding untuk menggeser, seret bukaan sepanjang dindingnya. Seret area kosong untuk menggeser denah.'
    : HINTS[tool] || `Ketuk dinding untuk menaruh ${OPENING_TYPES[tool].name.toLowerCase()}.`;

  return (
    <section data-wall-plan data-mode={show3d ? '3d' : '2d'} onKeyDown={onKeyDown} className="overflow-hidden rounded-2xl border border-paper-300 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
        <p className="min-w-0 flex-1 basis-56 text-xs text-paper-700">Luas dihitung dari dinding di denah, dikurangi pintu dan jendelanya. Denah ini dipakai bersama Kalkulator MEP.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setImporting(true)} className={toolButton(false)}><FileUp className="h-4 w-4" aria-hidden="true" /> Impor DXF</button>
          <div role="group" aria-label="Tampilan denah" className="flex gap-1">
            <button type="button" aria-pressed={!show3d} onClick={() => setMode('2d')} className={toolButton(!show3d)}><MapIcon className="h-4 w-4" aria-hidden="true" /> 2D</button>
            <button type="button" aria-pressed={show3d} disabled={no3d} onClick={() => setMode('3d')} className={`${toolButton(show3d)} disabled:opacity-40`}><Box className="h-4 w-4" aria-hidden="true" /> 3D</button>
          </div>
        </div>
      </div>

      <div role="toolbar" aria-label="Alat denah" className="flex gap-1.5 overflow-x-auto px-4 py-3 sm:flex-wrap">
        <button type="button" aria-pressed={tool === 'select'} onClick={() => setTool('select')} className={`${toolButton(tool === 'select')} shrink-0`}><MousePointer2 className="h-4 w-4" aria-hidden="true" /> Geser</button>
        {!show3d && (
          <>
            <button type="button" aria-pressed={tool === 'room'} onClick={() => setTool('room')} className={`${toolButton(tool === 'room')} shrink-0`}><Square className="h-4 w-4" aria-hidden="true" /> Ruang</button>
            <button type="button" aria-pressed={tool === 'wall'} onClick={() => setTool('wall')} className={`${toolButton(tool === 'wall')} shrink-0`}><Minus className="h-4 w-4" aria-hidden="true" /> Dinding</button>
          </>
        )}
        <span className="mx-1 w-px shrink-0 bg-paper-300" aria-hidden="true" />
        {Object.entries(OPENING_TYPES).map(([id, type]) => (
          <button key={id} type="button" aria-pressed={tool === id} onClick={() => setTool(tool === id ? 'select' : id)} className={`${toolButton(tool === id)} shrink-0 whitespace-nowrap`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: type.color }} aria-hidden="true" /> {type.name}
          </button>
        ))}
      </div>

      <div className="border-t border-paper-300 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <div className="relative h-[56vh] min-h-[320px] max-h-[640px] bg-paper-200" tabIndex={0} aria-label="Bidang denah. Delete menghapus yang terpilih.">
            {show3d ? (
              <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-xs text-paper-700">Memuat tampilan 3D…</p>}>
                <PlanView3D controls={controls} layout={layout} result={result} group="dinding" tool={tool} selected={selection?.id || null} onSelect={(id, kind) => setSelection(id ? { kind: kind || 'opening', id } : null)} onDrag={drag3d} onPlace={place} onFail={() => setNo3d(true)} />
              </Suspense>
            ) : (
              <WallCanvas controls={controls} layout={layout} tool={tool} selection={selection} onSelect={setSelection} onDraft={setDraft} onCommit={commit} onPlace={place} />
            )}
            <div className="absolute right-2 top-2 flex flex-col gap-1.5">
              <button type="button" onClick={() => controls.current?.zoom(0.8)} aria-label="Perbesar" className={iconButton}><ZoomIn className="h-4 w-4" /></button>
              <button type="button" onClick={() => controls.current?.zoom(1.25)} aria-label="Perkecil" className={iconButton}><ZoomOut className="h-4 w-4" /></button>
              <button type="button" onClick={() => controls.current?.fit()} aria-label="Tampilkan seluruh denah" className={iconButton}><Maximize className="h-4 w-4" /></button>
              <button type="button" onClick={undo} disabled={!past.length} aria-label="Urungkan perubahan denah" className={iconButton}><Undo2 className="h-4 w-4" /></button>
            </div>
            {show3d && (
              <div className="absolute left-2 top-2 flex gap-1.5">
                {[['iso', 'Isometri'], ['top', 'Atas'], ['front', 'Depan'], ['side', 'Samping']].map(([id, name]) => (
                  <button key={id} type="button" onClick={() => controls.current?.view(id)} className="min-h-[44px] rounded-lg border border-paper-300 bg-white px-2 text-xs font-bold text-paper-800 hover:bg-paper-100 sm:min-h-[32px]">{name}</button>
                ))}
              </div>
            )}
            {isEmpty && tool === 'select' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                <div className="pointer-events-auto max-w-sm rounded-2xl border border-paper-300 bg-white p-5 text-center">
                  <p className="text-sm font-bold text-paper-900">{layout.bg.w.length ? 'Denah MEP ini belum berisi dinding terukur' : 'Belum ada dinding di denah'}</p>
                  <p className="mt-1 text-xs text-paper-700">{layout.bg.w.length ? 'Impor lagi berkas DXF-nya di sini untuk mengambil dinding, pintu, dan jendela. Titik MEP tetap ada.' : 'Ambil dinding, pintu, dan jendela dari DXF, atau gambar ruangnya sendiri.'}</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={() => setImporting(true)} className="min-h-[44px] rounded-xl bg-blueprint-600 px-4 text-xs font-bold text-white hover:bg-blueprint-700">Impor DXF</button>
                    <button type="button" onClick={() => { setMode('2d'); setTool('room'); }} className="min-h-[44px] rounded-xl border border-paper-300 px-4 text-xs font-bold text-paper-800 hover:bg-paper-100">Gambar ruang</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-paper-700">
            <span role="status">{hint}</span>
            {tool === 'wall' && !show3d && <button type="button" onClick={() => controls.current?.finish()} className={toolButton(true)}>Selesai</button>}
          </div>
        </div>

        <div className="space-y-5 border-t border-paper-300 p-4 text-xs lg:max-h-[700px] lg:overflow-y-auto lg:border-l lg:border-t-0">
          {wall && (
            <div data-wall-selection="wall" className="space-y-3">
              <h3 className="text-sm font-bold text-paper-900">Dinding terpilih</h3>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Panjang as (m)"><DecimalInput min={0.1} value={cm(wallLength(wall))} maxDigits={2} onValue={(length) => commit(setWallLength(stored, wall.i, length))} className={field} /></Field>
                <Field label="Tinggi (m)"><DecimalInput min={0.1} value={wallHeight(layout, wall)} maxDigits={2} onValue={(h) => commit(updateWall(stored, wall.i, { h: h === stored.wh ? undefined : h }))} className={field} /></Field>
                <Field label="Tebal (cm)"><DecimalInput min={3} value={cm(wall.t * 100)} maxDigits={1} onValue={(t) => commit(updateWall(stored, wall.i, { t: Math.min(100, t) / 100 }))} className={field} /></Field>
              </div>
              <label className="flex items-center gap-2 text-paper-800">
                <input type="checkbox" checked={!wall.n} onChange={(e) => commit(updateWall(stored, wall.i, { n: e.target.checked ? undefined : 1 }))} className="h-4 w-4 accent-blueprint-600" />
                Hitung dinding ini
              </label>
              {wallRow && <p className="text-paper-700">Terhitung {metres(wallRow.length)}, luas bersih <b className="text-paper-900">{area(wallRow.net)}</b>{wallRow.count > 0 && ` setelah ${wallRow.count} bukaan`}.</p>}
              <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus dinding</button>
            </div>
          )}
          {opening && (
            <div data-wall-selection="opening" className="space-y-3">
              <Field label="Jenis bukaan">
                <select value={opening.k} onChange={(e) => commit(updateOpening(stored, opening.i, { k: e.target.value }))} className={field}>
                  {Object.entries(OPENING_TYPES).map(([id, type]) => <option key={id} value={id}>{type.name}</option>)}
                </select>
              </Field>
              <div className="grid grid-cols-3 gap-2">
                <Field label="Lebar (m)"><DecimalInput min={0.1} value={opening.l} maxDigits={2} onValue={(l) => commit(updateOpening(stored, opening.i, { l }))} className={field} /></Field>
                <Field label="Tinggi (m)"><DecimalInput min={0.1} value={opening.h} maxDigits={2} onValue={(h) => commit(updateOpening(stored, opening.i, { h }))} className={field} /></Field>
                <Field label="Ambang (m)"><DecimalInput min={0} value={opening.z} maxDigits={2} onValue={(z) => commit(updateOpening(stored, opening.i, { z }))} className={field} /></Field>
              </div>
              <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus bukaan</button>
            </div>
          )}
          {room && (
            <div data-wall-selection="room" className="space-y-3">
              <Field label="Nama ruang"><input value={room.n} onChange={(e) => commit(updateRoom(stored, room.i, { n: e.target.value }))} className={field} /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Lebar (m)"><DecimalInput min={0.1} value={room.w} maxDigits={2} onValue={(w) => commit(updateRoom(stored, room.i, { w }))} className={field} /></Field>
                <Field label="Panjang (m)"><DecimalInput min={0.1} value={room.d} maxDigits={2} onValue={(d) => commit(updateRoom(stored, room.i, { d }))} className={field} /></Field>
              </div>
              <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus ruang</button>
            </div>
          )}

          {result.warnings.length > 0 && (
            <ul data-wall-warnings className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
              {result.warnings.map((w) => <li key={w.text}>{w.text} <button type="button" onClick={() => setSelection({ kind: w.kind, id: w.id })} className="font-bold underline">Tunjukkan</button></li>)}
            </ul>
          )}

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-paper-900">Luas dinding{units > 1 ? ' per unit' : ''}</h3>
            <dl data-wall-total className="space-y-1.5 rounded-xl border border-paper-300 p-3 text-paper-800">
              <div className="flex justify-between gap-3"><dt>Panjang dinding</dt><dd>{metres(result.length)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Luas kotor</dt><dd>{area(result.gross)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Pintu dan jendela</dt><dd>− {area(result.opening)}</dd></div>
              <div className="flex items-baseline justify-between gap-3 border-t border-paper-300 pt-1.5 font-bold text-paper-900"><dt>Luas bersih</dt><dd data-wall-net className="text-base">{area(result.net)}</dd></div>
            </dl>
            {units > 1 && <p className="text-paper-700">Denah dianggap satu unit, lalu dikalikan {units} unit. Bila gambarnya sudah memuat semua unit, matikan pengali di Cluster &amp; multi-unit.</p>}
            {result.skipped > 0 && <p className="text-paper-700">{result.skipped} dinding ditandai tidak dihitung.</p>}
            <div className="grid grid-cols-2 gap-2">
              <Field label="Tinggi dinding (m)">{heightInput(layout.wh, (wh) => commit({ ...stored, wh }))}</Field>
              <Field label="Tebal dinding baru (cm)"><DecimalInput min={5} value={cm(layout.wt * 100)} maxDigits={1} onValue={(t) => commit({ ...stored, wt: Math.min(100, t) / 100 })} className={field} /></Field>
            </div>
            {result.thickness.length > 1 && <p className="text-paper-700">Per tebal: {result.thickness.map((row) => `${formatNumber(row.t * 100, 0)} cm ${area(row.net)}`).join(', ')}.</p>}
          </div>

          {groups.length > 0 && (
            <div data-wall-openings>
              <h3 className="text-sm font-bold text-paper-900">Pintu dan jendela</h3>
              <p className="mb-2 mt-0.5 text-paper-700">Denah tidak memuat tinggi bukaan. Isi sesuai gambar tampak atau detail kusen.</p>
              <ul className="space-y-2">
                {groups.map((group) => {
                  const type = OPENING_TYPES[group.k];
                  const label = `${type.name} ${formatNumber(group.l, 2)} m`;
                  return (
                    <li key={group.ids[0]} className="rounded-xl border border-paper-300 p-3">
                      <button type="button" onClick={() => setSelection({ kind: 'opening', id: group.ids[0] })} className="flex min-h-[44px] w-full items-center gap-2 text-left font-bold text-paper-900 hover:underline sm:min-h-0">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: type.color }} aria-hidden="true" /> {label} × {group.ids.length}
                      </button>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Field label="Tinggi (m)">{heightInput(group.h, (h) => patchGroup(group, { h }), `Tinggi ${label}`)}</Field>
                        <Field label="Ambang bawah (m)"><DecimalInput aria-label={`Ambang ${label}`} min={0} value={group.z} maxDigits={2} onValue={(z) => patchGroup(group, { z })} className={field} /></Field>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {!isEmpty && <button type="button" onClick={clear} className={toolButton(false)}><Eraser className="h-4 w-4" aria-hidden="true" /> Kosongkan dinding</button>}
        </div>
      </div>
      <DxfImportDialog open={importing} group="dinding" onClose={() => setImporting(false)} onImport={importPlan} />
    </section>
  );
}
