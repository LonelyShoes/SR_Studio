import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { formatNumber } from '../../../utils/formatters';
import { cm, layoutBounds, movePoint, newId } from '../../../utils/calc/mepLayout';
import { OPENING_TYPES, addRoom, addWallPath, hostOf, moveOpening, moveWall, moveWallEnd, snapWallPoint, wallLength } from '../../../utils/calc/planWalls';
import { addLine } from '../../../utils/calc/planLines';
import { updateColumns } from '../../../utils/calc/planColumns';
import { addBoundary, findRooms } from '../../../utils/calc/planRooms';
import { SLAB } from '../../../utils/calc/planFloors';
import { addStair, stairTreads, updateStair } from '../../../utils/calc/planStairs';
import { planGrid, usePlanView } from './usePlanView';

const TAP = 5;
const roundTo = (value, step = 0.05) => cm(Math.round(value / step) * step);
const segPath = (values, X, Y) => {
  let d = '';
  for (let i = 0; i + 3 < values.length; i += 4) d += `M${X(values[i] / 100)} ${Y(values[i + 1] / 100)}L${X(values[i + 2] / 100)} ${Y(values[i + 3] / 100)}`;
  return d;
};

/** Simbol bukaan di badan dinding, sepanjang sumbu x lokal (px). `plain`: ayunan daunnya sudah tampak di garis CAD. */
function OpeningMark({ kind, half, thick, color, plain }) {
  return (
    <>
      <rect x={-half} y={-thick / 2 - 1} width={half * 2} height={thick + 2} fill="#fff" />
      {kind === 'jendela' && <path d={`M${-half} ${-thick / 2}H${half}M${-half} 0H${half}M${-half} ${thick / 2}H${half}`} stroke={color} strokeWidth="1.5" fill="none" />}
      {kind === 'pintu' && !plain && <path d={`M${-half} 0V${-half * 2}A${half * 2} ${half * 2} 0 0 1 ${half} 0`} stroke={color} strokeWidth="1.5" fill="none" />}
      {(kind === 'lubang' || (kind === 'pintu' && plain)) && <path d={`M${-half} 0H${half}`} stroke={color} strokeWidth="1.5" strokeDasharray="5 4" fill="none" />}
      <path d={`M${-half} ${-thick / 2 - 1}V${thick / 2 + 1}M${half} ${-thick / 2 - 1}V${thick / 2 + 1}`} stroke={color} strokeWidth="2" />
    </>
  );
}

/** `columns` (dari columnResult) + `band` { p, l }: kolom bisa dipilih & digeser, footplat digambar seukuran pelatnya.
 * `lines` (dari lineResult) + `band` { bottom }: jalur pondasi/sloof digambar selebar aslinya; yang dilewati putus-putus.
 * `rooms` (dari findRooms) + `use` ('floor' | 'ceiling' | 'slab' | 'dak'): bidang ruang diwarnai dan bisa dipilih, untuk lantai & plafon.
 * `roof` { poly, overhang, ridges }: garis luar bangunan, tritisan, dan nok di kalkulator atap.
 * `stairs`: tangga bisa dipilih dan digeser. `voids`: lubang tangga di bidang ruang.
 * Denah dinding 2D: gambar ruang & dinding, geser dinding, tarik ujungnya, taruh dan geser pintu/jendela. */
export function WallCanvas({ layout, below, rooms, lines, columns, roof, stairs, voids, band, use, tool, selection, onSelect, onDraft, onCommit, onPlace, controls }) {
  const bounds = layoutBounds(layout) || (below && layoutBounds(below));
  const margin = roof?.overhang || 0;
  const plan = usePlanView(bounds && margin ? [bounds[0] - margin, bounds[1] - margin, bounds[2] + margin, bounds[3] + margin] : bounds);
  const { hostRef, svgRef, width, height, v, setView, fit, zoomAt, pointers, X, Y, world } = plan;
  const [rect, setRect] = useState(null);
  const [path, setPath] = useState([]);
  const [cursor, setCursor] = useState(null);
  const action = useRef(null);
  const reach = Math.max(0.12, 14 / v.s);

  const finish = (points = path) => {
    setPath([]);
    if (points.length > 1) onCommit(tool === 'bound' ? lines ? addLine(layout, points, use) : addBoundary(layout, points) : addWallPath(layout, points), null);
  };
  useEffect(() => {
    setPath([]);
    setRect(null);
    setCursor(null);
  }, [tool]);
  useImperativeHandle(controls, () => ({
    fit,
    zoom: (factor) => zoomAt(1 / factor, width / 2, height / 2),
    finish: () => finish(),
    cancel: () => setPath([]),
  }));

  const drawing = tool === 'wall' || tool === 'bound';
  const vertex = ([x, y]) => snapWallPoint(layout, x, y, path.at(-1), reach);

  const onPointerDown = (e) => {
    svgRef.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (pointers.current.size === 2) {
      action.current = null;
      setRect(null);
      onDraft(null);
      plan.startPinch();
      return;
    }
    const at = world(e);
    action.current = { kind: 'pan', at, view: v };
    if (e.button !== 0) return;
    if (tool === 'room' || tool === 'stair') action.current = { kind: 'room', at: at.map((value) => roundTo(value)) };
    else if (tool === 'toggle') {
      const data = e.target.closest?.('[data-column],[data-wall],[data-bound]')?.dataset || {};
      if (data.column) action.current.pick = { kind: 'column', id: data.column };
      else if (data.wall || data.bound) action.current.pick = { kind: data.wall ? 'wall' : 'bound', id: data.wall || data.bound };
    } else if (tool === 'select') {
      const data = e.target.closest?.('[data-end],[data-column],[data-stair],[data-opening],[data-wall],[data-bound],[data-room],[data-face]')?.dataset || {};
      const base = layout;
      if (data.end) action.current = { kind: 'end', id: selection.id, end: Number(data.end), base };
      else if (data.column) {
        const c = layout.co.find((item) => item.i === data.column);
        action.current = { kind: 'column', id: c.i, offset: [c.x - at[0], c.y - at[1]], base };
        onSelect({ kind: 'column', id: c.i });
      } else if (data.stair) {
        const s = layout.tg.find((item) => item.i === data.stair);
        action.current = { kind: 'stair', id: s.i, offset: [s.x - at[0], s.y - at[1]], base };
        onSelect({ kind: 'stair', id: s.i });
      } else if (data.opening) {
        const o = layout.op.find((item) => item.i === data.opening);
        action.current = { kind: 'opening', id: o.i, offset: [o.x - at[0], o.y - at[1]], base };
        onSelect({ kind: 'opening', id: o.i });
      } else if (data.wall) {
        action.current = { kind: 'wall', id: data.wall, at, base };
        onSelect({ kind: 'wall', id: data.wall });
      } else if (data.bound) action.current.pick = { kind: 'bound', id: data.bound };
      else if (data.face) action.current.pick = { kind: 'face', id: data.face };
      else if (data.room) action.current.pick = { kind: 'room', id: data.room };
    }
  };

  const dragged = (at) => {
    const a = action.current;
    if (a.kind === 'opening') return moveOpening(a.base, a.id, at[0] + a.offset[0], at[1] + a.offset[1]);
    if (a.kind === 'stair') return updateStair(a.base, a.id, { x: roundTo(at[0] + a.offset[0]), y: roundTo(at[1] + a.offset[1]) });
    if (a.kind === 'column') {
      const [x, y] = snapWallPoint(a.base, at[0] + a.offset[0], at[1] + a.offset[1], null, reach);
      return updateColumns(a.base, [a.id], { x, y });
    }
    if (a.kind === 'end') return moveWallEnd(a.base, a.id, a.end, at[0], at[1], reach);
    return moveWall(a.base, a.id, roundTo(at[0] - a.at[0]), roundTo(at[1] - a.at[1]), movePoint);
  };

  const onPointerMove = (e) => {
    const at = world(e);
    if (drawing) setCursor(vertex(at));
    const pointer = pointers.current.get(e.pointerId);
    if (!pointer) return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (pointers.current.size >= 2) {
      plan.movePinch();
      return;
    }
    const a = action.current;
    if (!a || (!a.moved && Math.hypot(e.clientX - pointer.x0, e.clientY - pointer.y0) < TAP)) return;
    a.moved = true;
    if (a.kind === 'pan') setView({ ...a.view, x: a.view.x - (e.clientX - pointer.x0) / a.view.s, y: a.view.y + (e.clientY - pointer.y0) / a.view.s });
    else if (a.kind === 'room') setRect([...a.at, roundTo(at[0]), roundTo(at[1])]);
    else {
      a.result = dragged(at);
      onDraft(a.result);
    }
  };

  const onPointerUp = (e) => {
    pointers.current.delete(e.pointerId);
    const a = action.current;
    action.current = null;
    if (!a || pointers.current.size > 0) return;
    const at = world(e);
    if (a.kind === 'room') {
      setRect(null);
      const to = at.map((value) => roundTo(value));
      const [w, d] = [Math.abs(to[0] - a.at[0]), Math.abs(to[1] - a.at[1])];
      if (tool === 'stair') {
        const id = newId('t');
        const next = addStair(layout, [Math.min(a.at[0], to[0]), Math.min(a.at[1], to[1]), Math.max(a.at[0], to[0]), Math.max(a.at[1], to[1])], findRooms(layout), id);
        if (next !== layout) onCommit(next, { kind: 'stair', id });
      } else if (w >= 0.5 && d >= 0.5) {
        const room = { i: newId('k'), n: `Ruang ${layout.rooms.length + 1}`, x: Math.min(a.at[0], to[0]), y: Math.min(a.at[1], to[1]), w: cm(w), d: cm(d) };
        onCommit(addRoom(layout, room), { kind: 'room', id: room.i });
      }
    } else if (a.moved) {
      if (a.result) onCommit(a.result);
    } else if (a.kind === 'pan' && e.button === 0) {
      if (OPENING_TYPES[tool] || tool === 'column') onPlace(...at);
      else if (drawing) {
        const to = vertex(at);
        const last = path.at(-1);
        if (last && Math.hypot(last[0] - to[0], last[1] - to[1]) < 0.05) finish();
        else setPath([...path, to]);
      } else onSelect(a.pick || null);
    }
  };
  const cancel = (e) => {
    pointers.current.delete(e.pointerId);
    action.current = null;
    setRect(null);
    onDraft(null);
  };

  const grid = planGrid(plan);
  const interactive = tool === 'select' || tool === 'toggle';
  const skipped = lines && new Set(lines.filter((l) => !l.counted).map((l) => l.id));
  const selectedWall = selection?.kind === 'wall' && layout.wl.find((w) => w.i === selection.id);

  return (
    <div ref={hostRef} className="absolute inset-0">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        role="img"
        aria-label="Denah dinding 2D"
        data-plan-2d
        data-view={JSON.stringify({ ...v, w: width, h: height })}
        className={`block select-none bg-white ${interactive ? 'cursor-default' : 'cursor-crosshair'}`}
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <path d={grid.path} stroke="#eaedea" fill="none" />
        {below && <path data-floor-below d={below.wl.map(({ p }) => `M${X(p[0])} ${Y(p[1])}L${X(p[2])} ${Y(p[3])}`).join('')} stroke="#dbe2de" strokeWidth={Math.max(3, below.wt * v.s)} fill="none" pointerEvents="none" />}
        {lines?.filter((l) => l.counted).map((l) => (
          <line key={l.id} data-band={l.id} pointerEvents="none" x1={X(l.p[0])} y1={Y(l.p[1])} x2={X(l.p[2])} y2={Y(l.p[3])} stroke={use === 'foundation' ? '#e2c79c' : '#a9c6d8'} strokeWidth={Math.max(band.bottom * v.s, (l.kind === 'wall' ? Math.max(3, l.t * v.s) : 0) + 10)} strokeLinecap="square" />
        ))}
        {roof?.poly.length > 0 && (
          <g pointerEvents="none">
            <path data-roof-eaves d={`M${roof.poly.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L')}Z`} fill="#f3d9b5" stroke="#f3d9b5" strokeWidth={roof.overhang * 2 * v.s} strokeLinejoin="miter" />
            <path d={`M${roof.poly.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L')}Z`} fill="#fbf3e6" />
          </g>
        )}
        {!rooms && !lines && !columns && !roof && layout.rooms.map((r) => (
          <g key={r.i} data-room={r.i}>
            <rect x={X(r.x)} y={Y(r.y + r.d)} width={r.w * v.s} height={r.d * v.s} fill={selection?.kind === 'room' && selection.id === r.i ? '#e4edf2' : '#f7f9f7'} />
            <text x={X(r.x + r.w / 2)} y={Y(r.y + r.d / 2)} textAnchor="middle" fontSize="11" fill="#5b6663">{r.n}</text>
            <text x={X(r.x + r.w / 2)} y={Y(r.y + r.d / 2) + 14} textAnchor="middle" fontSize="11" fill="#5b6663">{formatNumber(r.w, 2)} × {formatNumber(r.d, 2)} m</text>
          </g>
        ))}
        {rooms?.map((r) => (
          <path
            key={r.id}
            data-face={r.id}
            d={[r.poly, ...r.holes].map((ring) => `M${ring.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L')}Z`).join('')}
            fillRule="evenodd"
            fill={selection?.kind === 'face' && selection.id === r.id ? '#b9d6e6' : r[use] ? (r.wet ? '#d3e9f3' : '#e3efe6') : '#f3f4f3'}
            stroke={selection?.kind === 'face' && selection.id === r.id ? '#2e739b' : 'none'}
            strokeWidth="2"
            className="cursor-pointer"
          />
        ))}
        {voids?.map((s) => (
          <g key={s.i} data-void pointerEvents="none" stroke="#66706c" strokeDasharray="6 4">
            <rect x={X(s.x)} y={Y(s.y + s.d)} width={s.w * v.s} height={s.d * v.s} fill="#fff" />
            <path d={`M${X(s.x)} ${Y(s.y)}L${X(s.x + s.w)} ${Y(s.y + s.d)}M${X(s.x)} ${Y(s.y + s.d)}L${X(s.x + s.w)} ${Y(s.y)}`} />
          </g>
        ))}
        {layout.tg.map((s) => {
          if (voids?.includes(s)) return null;
          const { treads, path: way } = stairTreads(s, layout.wh + SLAB);
          const selected = selection?.kind === 'stair' && selection.id === s.i;
          const color = selected ? '#2e739b' : stairs ? '#475569' : '#aab4b0';
          const [from, to] = way.slice(-2).map(([x, y]) => [X(x), Y(y)]);
          const turn = (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
          return (
            <g key={s.i} data-stair={s.i} pointerEvents={stairs && tool === 'select' ? undefined : 'none'} className="cursor-move" stroke={color} fill="none">
              <rect x={X(s.x)} y={Y(s.y + s.d)} width={s.w * v.s} height={s.d * v.s} fill={selected ? '#e4edf2' : stairs ? '#f3f4f3' : 'transparent'} strokeWidth={selected ? 2.5 : 1.5} />
              <path d={treads.map(({ p }) => `M${X(p[0])} ${Y(p[1])}H${X(p[2])}V${Y(p[3])}H${X(p[0])}Z`).join('')} strokeWidth="1" />
              <polyline points={way.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')} strokeWidth="1.5" />
              <path d="M-9 -5L0 0L-9 5" transform={`translate(${to[0]} ${to[1]}) rotate(${turn})`} strokeWidth="1.5" />
            </g>
          );
        })}
        {layout.wl.map((w) => {
          const selected = selection?.kind === 'wall' && selection.id === w.i;
          const off = skipped ? skipped.has(w.i) : w.n;
          const at = { x1: X(w.p[0]), y1: Y(w.p[1]), x2: X(w.p[2]), y2: Y(w.p[3]) };
          return (
            <g key={w.i} data-wall={w.i} pointerEvents={interactive ? undefined : 'none'} className="cursor-move">
              <line {...at} stroke="transparent" strokeWidth={Math.max(18, w.t * v.s)} />
              <line {...at} stroke={selected ? '#2e739b' : off ? '#cbd5d1' : '#64706c'} strokeWidth={Math.max(3, w.t * v.s)} strokeLinecap={off ? 'butt' : 'square'} strokeDasharray={off ? '8 8' : undefined} />
            </g>
          );
        })}
        <path d={segPath(layout.bg.d, X, Y) + segPath(layout.bg.w, X, Y)} stroke="#0b2233" strokeOpacity="0.35" strokeWidth="0.8" fill="none" pointerEvents="none" />
        {(rooms || lines || roof) && layout.bl.map((b) => {
          const at = { x1: X(b.p[0]), y1: Y(b.p[1]), x2: X(b.p[2]), y2: Y(b.p[3]) };
          const selected = selection?.kind === 'bound' && selection.id === b.i;
          return (
            <g key={b.i} data-bound={b.i} pointerEvents={interactive ? undefined : 'none'} className="cursor-pointer">
              <line {...at} stroke="transparent" strokeWidth="20" />
              <line {...at} stroke={selected ? '#2e739b' : '#b45309'} strokeWidth={selected ? 4 : 2.5} strokeDasharray="8 5" />
            </g>
          );
        })}
        {layout.op.map((o) => {
          const host = hostOf(layout, o);
          const selected = selection?.kind === 'opening' && selection.id === o.i;
          const angle = host ? (-Math.atan2(host.uy, host.ux) * 180) / Math.PI : 0;
          const half = (o.l * v.s) / 2;
          const thick = Math.max(5, (host?.wall.t || 0.15) * v.s);
          const type = OPENING_TYPES[o.k];
          return (
            <g key={o.i} data-opening={o.i} data-kind={o.k} pointerEvents={tool === 'select' ? undefined : 'none'} className="cursor-move">
              <g transform={`translate(${X(o.x)} ${Y(o.y)}) rotate(${angle})`}>
                <OpeningMark kind={o.k} half={half} thick={thick} color={host ? type.color : '#dc2626'} plain={Boolean(host?.wall.x && layout.bg.w.length)} />
                <rect x={-Math.max(half, 11)} y={-Math.max(thick / 2, 11)} width={Math.max(half, 11) * 2} height={Math.max(thick, 22)} fill={selected ? '#2e739b33' : 'transparent'} stroke={selected ? '#2e739b' : 'none'} strokeWidth="1.5" />
              </g>
            </g>
          );
        })}
        {columns?.map((c) => {
          const selected = selection?.kind === 'column' && selection.id === c.i;
          const color = c.counted ? '#9a3412' : '#aab4b0';
          return (
            <g key={c.i} data-column={c.i} data-counted={c.counted ? 1 : 0} pointerEvents={interactive ? undefined : 'none'} className="cursor-move" transform={`translate(${X(c.x)} ${Y(c.y)}) rotate(${-(c.a || 0)})`}>
              {c.counted && band?.p > 0 && band.l > 0 && <rect x={(-band.p * v.s) / 2} y={(-band.l * v.s) / 2} width={band.p * v.s} height={band.l * v.s} fill="#f3d9b5" fillOpacity="0.75" stroke="#b45309" strokeDasharray="5 4" pointerEvents="none" />}
              <rect x={-Math.max(11, (c.w * v.s) / 2)} y={-Math.max(11, (c.d * v.s) / 2)} width={Math.max(22, c.w * v.s)} height={Math.max(22, c.d * v.s)} fill={selected ? '#2e739b33' : 'transparent'} stroke={selected ? '#2e739b' : 'none'} strokeWidth="1.5" />
              <rect x={-Math.max(3, (c.w * v.s) / 2)} y={-Math.max(3, (c.d * v.s) / 2)} width={Math.max(6, c.w * v.s)} height={Math.max(6, c.d * v.s)} fill={color} stroke="#fff" strokeWidth="1" />
            </g>
          );
        })}
        {rooms?.map((r) => {
          const area = `${formatNumber(r.area, 2)} m²`;
          return (
            <text key={r.id} x={X(r.x)} y={Y(r.y)} textAnchor="middle" fontSize="11" fill={r[use] ? '#26332f' : '#66706c'} stroke="#fff" strokeWidth="3" strokeOpacity="0.75" paintOrder="stroke" pointerEvents="none">
              <tspan x={X(r.x)} fontWeight="700">{r.n}</tspan>
              <tspan x={X(r.x)} dy="14">{r[use] ? area : 'tidak dihitung'}</tspan>
            </text>
          );
        })}
        {roof?.ridges.map(([a, b], k) => <line key={k} data-ridge pointerEvents="none" x1={X(a[0])} y1={Y(a[1])} x2={X(b[0])} y2={Y(b[1])} stroke="#9a3412" strokeWidth="2.5" strokeDasharray="10 4" />)}
        {selectedWall && tool === 'select' && (
          <>
            <text pointerEvents="none" x={X((selectedWall.p[0] + selectedWall.p[2]) / 2)} y={Y((selectedWall.p[1] + selectedWall.p[3]) / 2) - 14} textAnchor="middle" fontSize="12" fontWeight="700" fill="#183d57" stroke="#fff" strokeWidth="4" paintOrder="stroke">{formatNumber(wallLength(selectedWall), 2)} m</text>
            {[0, 1].map((end) => (
              <g key={end} data-end={String(end)} className="cursor-crosshair">
                <circle cx={X(selectedWall.p[end * 2])} cy={Y(selectedWall.p[end * 2 + 1])} r="16" fill="transparent" />
                <circle cx={X(selectedWall.p[end * 2])} cy={Y(selectedWall.p[end * 2 + 1])} r="6" fill="#fff" stroke="#2e739b" strokeWidth="2.5" />
              </g>
            ))}
          </>
        )}
        {rect && (
          <g pointerEvents="none">
            <rect x={X(Math.min(rect[0], rect[2]))} y={Y(Math.max(rect[1], rect[3]))} width={Math.abs(rect[2] - rect[0]) * v.s} height={Math.abs(rect[3] - rect[1]) * v.s} fill="#2e739b22" stroke="#2e739b" strokeDasharray="6 4" />
            <text x={X((rect[0] + rect[2]) / 2)} y={Y((rect[1] + rect[3]) / 2)} textAnchor="middle" fontSize="13" fontWeight="700" fill="#183d57">{formatNumber(Math.abs(rect[2] - rect[0]), 2)} × {formatNumber(Math.abs(rect[3] - rect[1]), 2)} m</text>
          </g>
        )}
        {drawing && (cursor || path.length > 0) && (
          <g pointerEvents="none">
            {path.length > 0 && <polyline points={[...path, ...(cursor ? [cursor] : [])].map(([x, y]) => `${X(x)},${Y(y)}`).join(' ')} fill="none" stroke="#2e739b" strokeOpacity="0.7" strokeDasharray={tool === 'bound' ? '8 5' : undefined} strokeWidth={tool === 'bound' ? 2.5 : Math.max(3, layout.wt * v.s)} strokeLinecap="square" />}
            {cursor && <circle cx={X(cursor[0])} cy={Y(cursor[1])} r="5" fill="#2e739b" />}
            {cursor && path.length > 0 && <text x={X(cursor[0]) + 12} y={Y(cursor[1]) - 12} fontSize="12" fontWeight="700" fill="#183d57" stroke="#fff" strokeWidth="4" paintOrder="stroke">{formatNumber(Math.hypot(cursor[0] - path.at(-1)[0], cursor[1] - path.at(-1)[1]), 2)} m</text>}
          </g>
        )}
      </svg>
      <span className="pointer-events-none absolute bottom-2 left-3 text-xs text-paper-700">1 kotak = {grid.step} m</span>
    </div>
  );
}

