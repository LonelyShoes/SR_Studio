import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Eraser, FileUp, Map as MapIcon, Maximize, MousePointer2, Plus, Spline, Square, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { useBoQ } from '../../../context/BoQContext';
import { confirmDialog } from '../../../utils/confirm';
import { mergeImport } from '../../../utils/calc/dxfMep';
import {
  CABLES,
  PIPES,
  PIPE_IDS,
  POINT_TYPES,
  WASTE,
  addCircuit,
  addPoint,
  cm,
  layoutResult,
  lineColor,
  movePoint,
  newId,
  normalizeLayout,
  pointHeight,
  removeCircuit,
  removePoint,
  removeRun,
  setManual,
  snapPosition,
  updatePoint,
  updateRun,
} from '../../../utils/calc/mepLayout';
import { AC_AMP, MAX_DROP, mepChecks } from '../../../utils/calc/mepChecks';
import { removeRoom, updateRoom } from '../../../utils/calc/planWalls';
import { formatNumber } from '../../../utils/formatters';
import { DecimalInput } from '../../common/DecimalInput';
import { PlanCanvas } from './PlanCanvas';
import { DxfImportDialog } from './DxfImportDialog';
import { useFloor } from './PlanFloors';
import { Field, field, iconButton, metres, readMode, saveMode, toolButton } from './planUi';

const PlanView3D = lazy(() => import('./PlanView3D'));

/** Denah interaktif 2D/3D untuk kelompok 'listrik' atau 'air'; seluruh panjang diturunkan dari posisi titik dan jalur. */
export function MepPlanEditor({ value, onChange, group }) {
  const { showToast } = useBoQ();
  const { no: floorNo, below, stack, riser, dia, spread } = useFloor();
  const stored = useMemo(() => normalizeLayout(value), [value]);
  const [draft, setDraft] = useState(null);
  const [mode, setModeState] = useState(readMode);
  const [no3d, setNo3d] = useState(false);
  const [tool, setTool] = useState('select');
  const [line, setLine] = useState(null);
  const [selection, setSelection] = useState(null);
  const [importing, setImporting] = useState(false);
  const [past, setPast] = useState([]);
  const controls = useRef(null);
  const layout = draft || stored;
  const result = useMemo(() => layoutResult(layout), [layout]);
  const checks = useMemo(() => mepChecks(layout, result, { riser, dia, spread }), [layout, result, riser, dia, spread]);
  const show3d = mode === '3d' && !no3d;
  const electric = group === 'listrik';
  const lineIds = electric ? layout.circuits.map((c) => c.i) : PIPE_IDS;
  const activeLine = lineIds.includes(line) ? line : lineIds[0];
  const types = Object.entries(POINT_TYPES).filter(([, type]) => type.group === group && (!type.upper || floorNo > 1));
  const own = layout.pts.filter((p) => POINT_TYPES[p.t].group === group);
  const warnings = [...result.warnings, ...checks.warnings].filter((w) => w.group === group);
  if (floorNo > 1 && lineIds.some((id) => result.lines[id].missingRoot)) warnings.push({ text: 'Di lantai atas, taruh titik Naik dari lantai bawah supaya jalur tegak antar lantai ikut terhitung.' });
  if (lineIds.some((id) => riser?.[id]?.open)) warnings.push({ text: electric ? 'Belum ada panel di lantai bawah. Kabel ke bawah baru dihitung setinggi lantainya.' : 'Belum ada pipa sejenis di lantai bawah. Pipa ke bawah baru dihitung setinggi lantainya.' });

  useEffect(() => {
    setSelection(null);
    setTool('select');
  }, [group]);

  const commit = useCallback((next, select) => {
    setDraft(null);
    setPast((items) => [...items.slice(-39), stored]);
    onChange(next);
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
    if (tool === 'line' || tool === 'room') setTool('select');
    saveMode(next);
  };

  const place = (x, y) => {
    const [px, py] = snapPosition(stored, tool, x, y);
    const id = newId('p');
    const next = addPoint(stored, tool, px, py, { id, circuit: line && lineIds.includes(line) ? line : undefined });
    if (next === stored) {
      showToast('Denah ini sudah penuh (400 titik).', 'warning');
      return;
    }
    commit(next, { kind: 'point', id });
  };
  const drag3d = (id, patch, done) => {
    if (!patch) {
      setDraft(null);
      return;
    }
    const point = stored.pts.find((p) => p.i === id);
    if (!point) return;
    const next = patch.z !== undefined
      ? updatePoint(stored, id, { z: cm(Math.round(Math.min(layout.h, Math.max(-2, patch.z)) * 20) / 20) })
      : movePoint(stored, id, ...snapPosition(stored, point.t, patch.x, patch.y));
    if (done) commit(next);
    else setDraft(next);
  };

  const remove = () => {
    if (!selection) return;
    const { kind, id } = selection;
    if (kind === 'point') commit(removePoint(stored, id), null);
    else if (kind === 'run') commit(removeRun(stored, id), null);
    else if (kind === 'room') commit(removeRoom(stored, id), null);
  };
  const onKeyDown = (e) => {
    if (importing || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const nudge = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
    const point = selection?.kind === 'point' && stored.pts.find((p) => p.i === selection.id);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo();
    else if (e.key === 'Delete' || e.key === 'Backspace') remove();
    else if (e.key === 'Escape') {
      controls.current?.cancel?.();
      setTool('select');
    } else if (e.key === 'Enter' && tool === 'line' && !show3d) controls.current?.finish?.();
    else if (nudge && point) commit(movePoint(stored, point.i, point.x + nudge[0], point.y + nudge[1]));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const clear = async () => {
    const name = electric ? 'listrik' : 'plumbing';
    if (!(await confirmDialog({ title: `Hapus semua titik dan jalur ${name}?`, message: 'Ruang dan dinding tetap ada. Bisa dikembalikan dengan tombol Urungkan.', confirmLabel: 'Hapus', danger: true }))) return;
    const lines = new Set(lineIds);
    commit({
      ...stored,
      pts: stored.pts.filter((p) => POINT_TYPES[p.t].group !== group),
      runs: stored.runs.filter((run) => !lines.has(run.s)),
      man: Object.fromEntries(Object.entries(stored.man).filter(([id]) => !lines.has(id))),
    }, null);
  };

  const importPlans = (plans) => {
    let next = stored;
    let aligned = true;
    for (const plan of plans) {
      const merged = mergeImport(next, plan.layout, plan.groups);
      next = merged.layout;
      aligned = aligned && merged.aligned;
    }
    commit(next, null);
    setImporting(false);
    requestAnimationFrame(() => controls.current?.fit());
    const total = plans.reduce((sum, plan) => sum + plan.layout.pts.length, 0);
    if (aligned) showToast(`${total} titik dari gambar CAD sudah masuk ke denah.`, 'success');
    else showToast(`${total} titik masuk, tetapi dinding kedua gambar tidak cocok. Periksa posisi titik listrik terhadap plumbing.`, 'warning');
  };

  const update = (patch) => commit({ ...stored, ...patch });
  const updateCircuit = (id, patch) => update({ circuits: stored.circuits.map((c) => (c.i === id ? { ...c, ...patch } : c)) });
  const isEmpty = layout.pts.length === 0 && layout.rooms.length === 0 && layout.wl.length === 0 && layout.bg.w.length === 0;

  const selectedPoint = selection?.kind === 'point' && layout.pts.find((p) => p.i === selection.id);
  const selectedRun = selection?.kind === 'run' && layout.runs.find((r) => r.i === selection.id);
  const selectedRoom = selection?.kind === 'room' && layout.rooms.find((r) => r.i === selection.id);
  const hint = tool === 'select'
    ? show3d ? 'Seret titik untuk menggeser, seret ↕ untuk mengubah tinggi. Seret area kosong untuk memutar.' : 'Seret titik atau garis untuk menggeser. Seret area kosong untuk menggeser denah.'
    : tool === 'room' ? 'Seret dari satu sudut ruang ke sudut seberangnya.'
      : tool === 'line' ? 'Ketuk tiap belokan. Jalur selesai saat mengenai titik, atau tekan Selesai.'
        : `Ketuk denah untuk menaruh ${POINT_TYPES[tool].name.toLowerCase()}.${POINT_TYPES[tool].wall ? ' Titik menempel ke dinding terdekat.' : ''}`;

  return (
    <section data-mep-plan={group} data-mode={show3d ? '3d' : '2d'} onKeyDown={onKeyDown} className="overflow-hidden rounded-3xl border border-paper-300 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-heading text-base font-bold text-paper-900">Denah instalasi {electric ? 'listrik' : 'plumbing'}</h2>
          <p className="text-xs text-paper-700">Panjang {electric ? 'kabel' : 'pipa'} dihitung dari posisi titik, jalur, dan tinggi pasangnya.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setImporting(true)} className={toolButton(false)}><FileUp className="h-4 w-4" aria-hidden="true" /> Impor DXF</button>
          <div role="group" aria-label="Tampilan denah" className="flex gap-1">
            <button type="button" aria-pressed={!show3d} onClick={() => setMode('2d')} className={toolButton(!show3d)}><MapIcon className="h-4 w-4" aria-hidden="true" /> 2D</button>
            <button type="button" aria-pressed={show3d} disabled={no3d} onClick={() => setMode('3d')} className={`${toolButton(show3d)} disabled:opacity-40`}><Box className="h-4 w-4" aria-hidden="true" /> 3D</button>
          </div>
        </div>
      </div>

      <div role="toolbar" aria-label="Alat denah" className="flex gap-1.5 overflow-x-auto px-4 py-3 sm:flex-wrap sm:px-5">
        <button type="button" aria-pressed={tool === 'select'} onClick={() => setTool('select')} className={`${toolButton(tool === 'select')} shrink-0`}><MousePointer2 className="h-4 w-4" aria-hidden="true" /> Geser</button>
        {!show3d && (
          <>
            <button type="button" aria-pressed={tool === 'room'} onClick={() => setTool('room')} className={`${toolButton(tool === 'room')} shrink-0`}><Square className="h-4 w-4" aria-hidden="true" /> Ruang</button>
            <button type="button" aria-pressed={tool === 'line'} onClick={() => setTool('line')} className={`${toolButton(tool === 'line')} shrink-0`}><Spline className="h-4 w-4" aria-hidden="true" /> Jalur</button>
          </>
        )}
        <span className="mx-1 w-px shrink-0 bg-paper-300" aria-hidden="true" />
        {types.map(([id, type]) => (
          <button key={id} type="button" aria-pressed={tool === id} onClick={() => setTool(tool === id ? 'select' : id)} className={`${toolButton(tool === id)} shrink-0 whitespace-nowrap`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: type.color }} aria-hidden="true" /> {type.name}
          </button>
        ))}
      </div>

      <div className="border-y border-paper-300 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <div className="relative h-[56vh] min-h-[320px] max-h-[640px] bg-paper-200" tabIndex={0} aria-label="Bidang denah. Tombol panah menggeser titik terpilih, Delete menghapus.">
            {show3d ? (
              <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-xs text-paper-700">Memuat tampilan 3D…</p>}>
                <PlanView3D controls={controls} layout={layout} stack={stack} result={result} group={group} tool={tool} selected={selection?.kind === 'point' ? selection.id : null} onSelect={(id) => setSelection(id ? { kind: 'point', id } : null)} onDrag={drag3d} onPlace={place} onFail={() => setNo3d(true)} />
              </Suspense>
            ) : (
              <PlanCanvas controls={controls} layout={layout} below={below?.layout} result={result} group={group} tool={tool} line={activeLine} selection={selection} onSelect={setSelection} onDraft={setDraft} onCommit={commit} onPlace={place} />
            )}
            <div className="absolute right-2 top-2 flex flex-col gap-1.5">
              <button type="button" onClick={() => controls.current?.zoom(0.8)} aria-label="Perbesar" className={iconButton}><ZoomIn className="h-4 w-4" /></button>
              <button type="button" onClick={() => controls.current?.zoom(1.25)} aria-label="Perkecil" className={iconButton}><ZoomOut className="h-4 w-4" /></button>
              <button type="button" onClick={() => controls.current?.fit()} aria-label="Tampilkan seluruh denah" className={iconButton}><Maximize className="h-4 w-4" /></button>
              <button type="button" onClick={undo} disabled={!past.length} aria-label="Urungkan" className={iconButton}><Undo2 className="h-4 w-4" /></button>
            </div>
            {show3d && (
              <div className="absolute left-2 top-2 flex gap-1.5">
                {[['iso', 'Isometri'], ['top', 'Atas'], ['front', 'Depan'], ['side', 'Samping']].map(([id, name]) => (
                  <button key={id} type="button" onClick={() => controls.current?.view(id)} className="min-h-[44px] sm:min-h-[32px] rounded-lg border border-paper-300 bg-white px-2 text-xs font-bold text-paper-800 hover:bg-paper-100">{name}</button>
                ))}
              </div>
            )}
            {isEmpty && tool === 'select' && (
              <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
                <div className="pointer-events-auto max-w-sm rounded-2xl border border-paper-300 bg-white p-5 text-center">
                  <p className="text-sm font-bold text-paper-900">Mulai dari gambar atau dari ruang kosong</p>
                  <p className="mt-1 text-xs text-paper-700">DXF dari AutoCAD langsung menjadi titik dan jalur terukur. Tanpa gambar, buat ruangnya lalu taruh titiknya.</p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button type="button" onClick={() => setImporting(true)} className="rounded-xl bg-blueprint-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blueprint-700">Impor DXF</button>
                    <button type="button" onClick={() => { setMode('2d'); setTool('room'); }} className="rounded-xl border border-paper-300 px-4 py-2.5 text-xs font-bold text-paper-800 hover:bg-paper-100">Gambar ruang</button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-paper-700">
            <span role="status">{hint}</span>
            {tool === 'line' && !show3d && (
              <span className="flex flex-wrap items-center gap-2">
                <select aria-label="Jalur yang digambar" value={activeLine} onChange={(e) => setLine(e.target.value)} className={`${field} w-auto`}>
                  {lineIds.map((id) => <option key={id} value={id}>{electric ? layout.circuits.find((c) => c.i === id).n : PIPES[id].name}</option>)}
                </select>
                <button type="button" onClick={() => controls.current?.finish()} className={toolButton(true)}>Selesai</button>
              </span>
            )}
          </div>
        </div>

        <div className="space-y-5 border-t border-paper-300 p-4 text-xs lg:max-h-[700px] lg:overflow-y-auto lg:border-l lg:border-t-0">
          {selectedPoint && (
            <div data-plan-selection="point" className="space-y-3">
              <h3 className="text-sm font-bold text-paper-900">{POINT_TYPES[selectedPoint.t].name}</h3>
              <Field label="Jenis titik">
                <select value={selectedPoint.t} onChange={(e) => {
                  const { z: _z, c, ...rest } = selectedPoint;
                  const circuit = POINT_TYPES[e.target.value].sys === 'listrik' ? { c: c || stored.circuits[0].i } : {};
                  update({ pts: stored.pts.map((p) => (p.i === selectedPoint.i ? { ...rest, ...circuit, t: e.target.value } : p)) });
                }} className={field}>
                  {types.map(([id, type]) => <option key={id} value={id}>{type.name}</option>)}
                </select>
              </Field>
              {selectedPoint.c && (
                <Field label="Sirkuit">
                  <select value={selectedPoint.c} onChange={(e) => commit(updatePoint(stored, selectedPoint.i, { c: e.target.value }))} className={field}>
                    {layout.circuits.map((c) => <option key={c.i} value={c.i}>{c.n}</option>)}
                  </select>
                </Field>
              )}
              <div className="grid grid-cols-3 gap-2">
                <Field label="X (m)"><DecimalInput min={-1000} value={selectedPoint.x} maxDigits={2} onValue={(x) => commit(movePoint(stored, selectedPoint.i, x, selectedPoint.y))} className={field} /></Field>
                <Field label="Y (m)"><DecimalInput min={-1000} value={selectedPoint.y} maxDigits={2} onValue={(y) => commit(movePoint(stored, selectedPoint.i, selectedPoint.x, y))} className={field} /></Field>
                <Field label="Tinggi (m)"><DecimalInput min={-5} value={pointHeight(layout, selectedPoint)} maxDigits={2} onValue={(z) => commit(updatePoint(stored, selectedPoint.i, { z }))} className={field} /></Field>
              </div>
              <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus titik</button>
            </div>
          )}
          {selectedRun && (
            <div data-plan-selection="run" className="space-y-3">
              <h3 className="text-sm font-bold text-paper-900">Garis {PIPES[selectedRun.s]?.name.toLowerCase() || layout.circuits.find((c) => c.i === selectedRun.s)?.n}</h3>
              {selectedRun.s === 'ab' && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={Boolean(selectedRun.u)} onChange={(e) => commit(updateRun(stored, selectedRun.i, { u: e.target.checked ? 1 : undefined }))} className="h-4 w-4 accent-blueprint-600" />
                  Pipa utama ({layout.dia.main}&quot;)
                </label>
              )}
              <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus garis</button>
            </div>
          )}
          {selectedRoom && (
            <div data-plan-selection="room" className="space-y-3">
              <Field label="Nama ruang"><input value={selectedRoom.n} onChange={(e) => update({ rooms: stored.rooms.map((r) => (r.i === selectedRoom.i ? { ...r, n: e.target.value } : r)) })} className={field} /></Field>
              <div className="grid grid-cols-4 gap-2">
                {[['x', 'X (m)', -1000], ['y', 'Y (m)', -1000], ['w', 'Lebar (m)', 0.1], ['d', 'Panjang (m)', 0.1]].map(([key, label, min]) => (
                  <Field key={key} label={label}><DecimalInput min={min} value={selectedRoom[key]} maxDigits={2} onValue={(v) => commit(updateRoom(stored, selectedRoom.i, { [key]: v }))} className={field} /></Field>
                ))}
              </div>
              <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus ruang</button>
            </div>
          )}

          {warnings.length > 0 && own.length > 0 && (
            <ul data-plan-warnings className="space-y-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
              {warnings.map((w) => (
                <li key={w.text}>
                  {w.text}
                  {w.points?.length > 0 && <button type="button" onClick={() => setSelection({ kind: 'point', id: w.points.find((id) => own.some((p) => p.i === id)) })} className="ml-1 font-bold underline">Tunjukkan</button>}
                </li>
              ))}
            </ul>
          )}

          <div>
            <h3 className="mb-2 text-sm font-bold text-paper-900">{electric ? 'Sirkuit' : 'Jaringan pipa'}</h3>
            <ul className="space-y-3">
              {lineIds.map((id) => {
                const item = result.lines[id];
                const circuit = electric && layout.circuits.find((c) => c.i === id);
                const reach = checks.lines[id];
                return (
                  <li key={id} data-plan-line={electric ? 'sirkuit' : id} className="rounded-xl border border-paper-300 p-3">
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: lineColor(layout, id) }} aria-hidden="true" />
                      {circuit ? <input aria-label="Nama sirkuit" value={circuit.n} onChange={(e) => updateCircuit(id, { n: e.target.value })} className={`${field} font-bold`} /> : <b className="flex-1 text-paper-900">{PIPES[id].name}</b>}
                      {circuit && layout.circuits.length > 1 && <button type="button" aria-label={`Hapus sirkuit ${circuit.n}`} onClick={() => commit(removeCircuit(stored, id), null)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-paper-700 hover:text-red-700 sm:h-8 sm:w-8"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                    <p className="mt-2 flex items-baseline justify-between gap-2">
                      <b data-line-length className="shrink-0 whitespace-nowrap text-base text-paper-900">{metres(item.length)}</b>
                      <span className="text-right text-paper-700">{metres(item.flat)} mendatar + {metres(item.vertical)} tegak</span>
                    </p>
                    {riser?.[id] && <p data-line-riser className="mt-1 text-paper-700">+ {metres(riser[id].length)} ke lantai bawah</p>}
                    {reach && (
                      <p data-line-check className="mt-1 text-paper-700">
                        {circuit
                          ? `Titik terjauh ${metres(reach.length)} dari panel, susut tegangan ${formatNumber(reach.drop, 1)}%`
                          : `Titik terjauh ${metres(reach.length)}, perlu turun ${metres(reach.fall)} (miring ${reach.slope}%)`}
                      </p>
                    )}
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {circuit && (
                        <>
                          <Field label="Kabel"><select value={circuit.k} onChange={(e) => updateCircuit(id, { k: e.target.value })} className={field}>{Object.entries(CABLES).map(([k, name]) => <option key={k} value={k}>{name}</option>)}</select></Field>
                          <Field label="MCB"><select value={circuit.mcb} onChange={(e) => updateCircuit(id, { mcb: Number(e.target.value) })} className={field}>{[2, 4, 6, 10, 16, 20, 25].map((a) => <option key={a} value={a}>{a} A</option>)}</select></Field>
                        </>
                      )}
                      {!electric && (
                        <>
                          <Field label="Tinggi jalur (m)"><DecimalInput min={-5} value={layout.lv[id]} maxDigits={2} onValue={(z) => update({ lv: { ...stored.lv, [id]: z } })} className={field} /></Field>
                          <Field label={id === 'ab' ? 'Diameter utama' : 'Diameter'}>
                            <select disabled={floorNo > 1} title={floorNo > 1 ? 'Mengikuti Lantai 1' : undefined} value={(dia || layout.dia)[id === 'ab' ? 'main' : id]} onChange={(e) => update({ dia: { ...stored.dia, [id === 'ab' ? 'main' : id]: e.target.value } })} className={field}>
                              {{ ab: ['3/4', '1'], ak: ['4', '3'], abk: ['2', '3'] }[id].map((d) => <option key={d} value={d}>{d} inci</option>)}
                            </select>
                          </Field>
                        </>
                      )}
                    </div>
                    {id === 'ab' && item.length > 0 && <p className="mt-2 text-paper-700">{metres(item.main)} pipa utama, {metres(item.length - item.main)} cabang ½ inci.</p>}
                    <label className="mt-2 flex items-center gap-2 text-paper-800">
                      <input type="checkbox" checked={item.auto} onChange={(e) => commit(setManual(stored, id, !e.target.checked), null)} className="h-4 w-4 accent-blueprint-600" />
                      Rute otomatis
                    </label>
                  </li>
                );
              })}
            </ul>
            {electric && <button type="button" onClick={() => commit(addCircuit(stored))} className={`${toolButton(false)} mt-3`}><Plus className="h-4 w-4" aria-hidden="true" /> Tambah sirkuit</button>}
          </div>

          <details className="border-t border-paper-300 pt-3 text-paper-800">
            <summary className="cursor-pointer py-3 font-bold sm:py-0">Dasar pemeriksaan teknis</summary>
            <p className="mt-2">
              {electric
                ? `Batas titik per MCB, kabel, dan susut tegangan ${MAX_DROP}% mengikuti PUIL 2011 untuk rumah tinggal. Stop kontak di bawah 16 A tidak ada di tabelnya, jadi batasnya diturunkan sebanding. Satu titik AC dihitung ${AC_AMP} A. Kabel dari meteran ke panel tidak ikut dihitung.`
                : 'Kemiringan mengikuti SNI 8153:2015: pipa 3 inci ke atas 1%, pipa 2 inci 2%. Pipa dianggap berangkat tepat di bawah lantai.'}
            </p>
            <p className="mt-1">Hasilnya hanya peringatan. Volume RAB tidak berubah, dan rancangan akhir tetap perlu diperiksa tenaga ahli.</p>
          </details>

          <div className="space-y-3 border-t border-paper-300 pt-4">
            <Field label="Tinggi plafon, jalur kabel (m)"><DecimalInput min={1.5} value={layout.h} maxDigits={2} onValue={(h) => update({ h: Math.min(12, h) })} className={`${field} max-w-28`} /></Field>
            <p className="text-paper-700">Rekap di bawah menambah cadangan {Math.round((WASTE - 1) * 100)}%.{electric && ' Analisa AHSP titik lampu dan stop kontak memakai panjang kabel ini, bukan rata-rata tabel.'}</p>
            {own.length > 0 && <button type="button" onClick={clear} className={toolButton(false)}><Eraser className="h-4 w-4" aria-hidden="true" /> Kosongkan {electric ? 'listrik' : 'plumbing'}</button>}
          </div>
        </div>
      </div>
      <DxfImportDialog open={importing} group={group} onClose={() => setImporting(false)} onImport={importPlans} />
    </section>
  );
}
