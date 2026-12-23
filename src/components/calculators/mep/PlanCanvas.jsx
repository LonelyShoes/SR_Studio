import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { formatNumber } from '../../../utils/formatters';
import {
  PIPES,
  POINT_TYPES,
  addRun,
  cm,
  layoutBounds,
  lineColor,
  movePoint,
  newId,
  resolveLine,
  setManual,
  shiftSegment,
  snapPosition,
  wallSegments,
} from '../../../utils/calc/mepLayout';

const TAP = 5;
const roundTo = (value, step = 0.05) => cm(Math.round(value / step) * step);

function gridLines(from, to, step) {
  const out = [];
  for (let v = Math.ceil(from / step) * step; v <= to; v += step) out.push(cm(v));
  return out;
}

/**
 * Denah 2D: tambah & geser titik, gambar ruang, gambar atau geser jalur. Koordinat denah dalam meter, y ke atas.
 * Selama digeser perubahan dikirim lewat `onDraft`; saat dilepas lewat `onCommit`.
 */
export function PlanCanvas({ layout, result, group, tool, line, selection, onSelect, onDraft, onCommit, onPlace, controls }) {
  const hostRef = useRef(null);
  const svgRef = useRef(null);
  const [size, setSize] = useState([0, 0]);
  const [view, setView] = useState(null);
  const [rect, setRect] = useState(null);
  const [path, setPath] = useState([]);
  const [cursor, setCursor] = useState(null);
  const pointers = useRef(new Map());
  const action = useRef(null);
  const pinch = useRef(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    const measure = () => setSize([host.clientWidth, host.clientHeight]);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const [width, height] = size;
  const fit = useCallback(() => {
    if (!width || !height) return;
    const [x1, y1, x2, y2] = layoutBounds(layout) || [0, 0, 8, 5];
    setView({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, s: Math.min(140, width / (x2 - x1 + 1.4), height / (y2 - y1 + 1.4)) });
  }, [layout, width, height]);
  useEffect(() => {
    if (!view && width) fit();
  }, [view, width, fit]);

  const zoomAt = useCallback((factor, px, py) => {
    setView((v) => {
      if (!v) return v;
      const s = Math.min(600, Math.max(4, v.s * factor));
      const wx = v.x + (px - width / 2) / v.s;
      const wy = v.y - (py - height / 2) / v.s;
      return { s, x: wx - (px - width / 2) / s, y: wy + (py - height / 2) / s };
    });
  }, [width, height]);

  useEffect(() => {
    const svg = svgRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const box = svg.getBoundingClientRect();
      zoomAt(Math.exp(-Math.max(-0.4, Math.min(0.4, e.deltaY * 0.0015))), e.clientX - box.left, e.clientY - box.top);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const finishPath = useCallback((points) => {
    setPath([]);
    if (points.length > 1) onCommit(addRun(layout, line, points));
  }, [layout, line, onCommit]);
  useEffect(() => {
    setPath([]);
    setRect(null);
  }, [tool, line]);

  useImperativeHandle(controls, () => ({
    fit,
    zoom: (factor) => zoomAt(1 / factor, width / 2, height / 2),
    finish: () => finishPath(path),
    cancel: () => setPath([]),
  }), [fit, zoomAt, width, height, finishPath, path]);

  const v = view || { x: 0, y: 0, s: 50 };
  const X = (x) => width / 2 + (x - v.x) * v.s;
  const Y = (y) => height / 2 - (y - v.y) * v.s;
  const world = (e) => {
    const box = svgRef.current.getBoundingClientRect();
    return [v.x + (e.clientX - box.left - width / 2) / v.s, v.y - (e.clientY - box.top - height / 2) / v.s];
  };

  /** Posisi verteks jalur: menempel titik terdekat, atau siku terhadap verteks sebelumnya. */
  const vertexAt = ([x, y]) => {
    const near = layout.pts
      .filter((p) => POINT_TYPES[p.t].group === group)
      .map((p) => ({ p, d: Math.hypot(p.x - x, p.y - y) * v.s }))
      .filter((c) => c.d < 16)
      .sort((a, b) => a.d - b.d)[0]?.p;
    if (near) return { xy: [near.x, near.y], point: near };
    const last = path.at(-1);
    let to = [roundTo(x), roundTo(y)];
    if (last) to = Math.abs(x - last[0]) >= Math.abs(y - last[1]) ? [to[0], last[1]] : [last[0], to[1]];
    return { xy: to };
  };
  const tapPath = (at) => {
    const { xy, point } = vertexAt(at);
    const last = path.at(-1);
    if (last && Math.hypot(last[0] - xy[0], last[1] - xy[1]) < 0.02) {
      finishPath(path);
      return;
    }
    // Titik yang tidak segaris disambung dengan belokan siku.
    const next = last && point && Math.abs(last[0] - xy[0]) > 0.01 && Math.abs(last[1] - xy[1]) > 0.01 ? [...path, [xy[0], last[1]], xy] : [...path, xy];
    if (point && last) finishPath(next);
    else setPath(next);
  };

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };

  const onPointerDown = (e) => {
    svgRef.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (pointers.current.size === 2) {
      action.current = null;
      setRect(null);
      onDraft(null);
      pinch.current = startPinch();
      return;
    }
    const at = world(e);
    const pick = (name) => e.target.closest?.(`[data-${name}]`)?.dataset;
    action.current = { kind: 'pan', at, view: v };
    if (e.button !== 0) return;
    if (tool === 'room') {
      action.current = { kind: 'room', at: at.map((value) => roundTo(value)) };
    } else if (tool === 'select') {
      const pt = pick('pt');
      const run = pick('run');
      const room = pick('room');
      if (pt) {
        const point = layout.pts.find((p) => p.i === pt.pt);
        action.current = { kind: 'point', id: point.i, type: point.t, offset: [point.x - at[0], point.y - at[1]], base: layout };
        onSelect({ kind: 'point', id: point.i });
      } else if (run) {
        action.current = { kind: 'run', lineId: run.line, index: Number(run.run), seg: Number(run.seg), at, base: layout };
      } else if (room) action.current.room = room.room;
    }
  };

  const dragResult = (at) => {
    const a = action.current;
    if (a.kind === 'point') {
      const [x, y] = snapPosition(a.base, a.type, at[0] + a.offset[0], at[1] + a.offset[1]);
      return movePoint(a.base, a.id, x, y);
    }
    // Menggeser jalur otomatis langsung mengubahnya menjadi jalur yang diatur sendiri.
    const base = setManual(a.base, a.lineId, true);
    const own = base.runs.filter((run) => run.s === a.lineId)[a.index];
    if (!own) return a.base;
    a.runId = own.i;
    const shifted = shiftSegment(own, a.seg, roundTo(at[0] - a.at[0]), roundTo(at[1] - a.at[1]));
    return { ...base, runs: base.runs.map((run) => (run.i === own.i ? shifted : run)) };
  };

  const onPointerMove = (e) => {
    const at = world(e);
    if (tool === 'line') setCursor(vertexAt(at).xy);
    const pointer = pointers.current.get(e.pointerId);
    if (!pointer) return;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    if (pointers.current.size >= 2) {
      const next = startPinch();
      const box = svgRef.current.getBoundingClientRect();
      const from = pinch.current;
      zoomAt(next.d / from.d, next.x - box.left, next.y - box.top);
      setView((w) => ({ ...w, x: w.x - (next.x - from.x) / w.s, y: w.y + (next.y - from.y) / w.s }));
      pinch.current = next;
      return;
    }
    const a = action.current;
    if (!a) return;
    if (!a.moved && Math.hypot(e.clientX - pointer.x0, e.clientY - pointer.y0) < TAP) return;
    a.moved = true;
    if (a.kind === 'pan') setView({ ...a.view, x: a.view.x - (e.clientX - pointer.x0) / a.view.s, y: a.view.y + (e.clientY - pointer.y0) / a.view.s });
    else if (a.kind === 'room') setRect([...a.at, roundTo(at[0]), roundTo(at[1])]);
    else {
      a.result = dragResult(at);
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
      const [w, d] = [Math.abs(roundTo(at[0]) - a.at[0]), Math.abs(roundTo(at[1]) - a.at[1])];
      if (w >= 0.5 && d >= 0.5) {
        const room = { i: newId('k'), n: `Ruang ${layout.rooms.length + 1}`, x: Math.min(a.at[0], roundTo(at[0])), y: Math.min(a.at[1], roundTo(at[1])), w: cm(w), d: cm(d) };
        onCommit({ ...layout, rooms: [...layout.rooms, room] }, { kind: 'room', id: room.i });
      }
      return;
    }
    if (a.moved) {
      if (a.result) onCommit(a.result, a.kind === 'run' ? { kind: 'run', id: a.runId } : undefined);
      return;
    }
    if (a.kind === 'run') onSelect(layout.man[a.lineId] ? { kind: 'run', id: layout.runs.filter((run) => run.s === a.lineId)[a.index]?.i } : { kind: 'line', id: a.lineId });
    else if (a.kind === 'pan' && e.button === 0) {
      if (POINT_TYPES[tool]) onPlace(...at);
      else if (tool === 'line') tapPath(at);
      else onSelect(a.room ? { kind: 'room', id: a.room } : null);
    }
  };

  const cancel = (e) => {
    pointers.current.delete(e.pointerId);
    action.current = null;
    setRect(null);
    onDraft(null);
  };

  const step = v.s > 28 ? 1 : v.s > 9 ? 5 : 10;
  const xs = gridLines(v.x - width / 2 / v.s, v.x + width / 2 / v.s, step);
  const ys = gridLines(v.y - height / 2 / v.s, v.y + height / 2 / v.s, step);
  const poly = (points) => points.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
  const backdrop = [];
  for (let i = 0; i + 3 < layout.bg.d.length; i += 4) backdrop.push(layout.bg.d.slice(i, i + 4).map((c) => c / 100));
  const segPath = (segs) => segs.map(([x1, y1, x2, y2]) => `M${X(x1)} ${Y(y1)}L${X(x2)} ${Y(y2)}`).join('');
  const lines = [...layout.circuits.map((c) => c.i), ...Object.keys(PIPES)].map((id) => result?.lines[id] || resolveLine(layout, id));
  const own = (id) => Boolean(PIPES[id]) === (group === 'air');

  return (
    <div ref={hostRef} className="absolute inset-0">
      <svg
        ref={svgRef}
        width={width}
        height={height}
        role="img"
        aria-label="Denah instalasi 2D"
        data-plan-2d
        data-view={JSON.stringify({ ...v, w: width, h: height })}
        className={`block select-none bg-white ${tool === 'select' ? 'cursor-default' : 'cursor-crosshair'}`}
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
      >
        <path d={xs.map((x) => `M${X(x)} 0V${height}`).join('') + ys.map((y) => `M0 ${Y(y)}H${width}`).join('')} stroke="#eaedea" fill="none" />
        {layout.rooms.map((r) => {
          const selected = selection?.kind === 'room' && selection.id === r.i;
          return (
            <g key={r.i} data-room={r.i}>
              <rect x={X(r.x)} y={Y(r.y + r.d)} width={r.w * v.s} height={r.d * v.s} fill={selected ? '#e4edf2' : '#f7f9f7'} />
              <text x={X(r.x + r.w / 2)} y={Y(r.y + r.d / 2)} textAnchor="middle" fontSize="11" fill="#5b6663">{r.n}</text>
              <text x={X(r.x + r.w / 2)} y={Y(r.y + r.d / 2) + 14} textAnchor="middle" fontSize="11" fill="#5b6663">{formatNumber(r.w, 2)} × {formatNumber(r.d, 2)} m</text>
            </g>
          );
        })}
        <g pointerEvents="none">
          <path d={segPath(backdrop)} stroke="#b8c2bc" fill="none" />
          <path d={segPath(wallSegments(layout))} stroke="#2e3836" strokeWidth="2.5" strokeLinecap="square" fill="none" />
        </g>
        {[false, true].map((active) => lines.filter((l) => own(l.id) === active).map((l) => (
          <g key={l.id} opacity={active ? 1 : 0.25} pointerEvents={active && tool === 'select' ? undefined : 'none'}>
            {l.runs.map((run, index) => {
              const selected = (selection?.kind === 'run' && run.i && selection.id === run.i) || (selection?.kind === 'line' && selection.id === l.id);
              return (
                <g key={run.i || index}>
                  <polyline points={poly(run.p)} fill="none" stroke={lineColor(layout, l.id)} strokeWidth={(run.u ? 4.5 : 2.5) + (selected ? 2 : 0)} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={l.id === 'abk' ? '9 5' : undefined} />
                  {active && run.p.slice(1).map((p, seg) => (
                    <line key={seg} data-run={index} data-seg={seg} data-line={l.id} x1={X(run.p[seg][0])} y1={Y(run.p[seg][1])} x2={X(p[0])} y2={Y(p[1])} stroke="transparent" strokeWidth="16" className="cursor-move" />
                  ))}
                </g>
              );
            })}
          </g>
        )))}
        {layout.pts.map((p) => {
          const type = POINT_TYPES[p.t];
          const active = type.group === group;
          const selected = selection?.kind === 'point' && selection.id === p.i;
          return (
            <g key={p.i} data-pt={active ? p.i : undefined} data-type={p.t} transform={`translate(${X(p.x)} ${Y(p.y)})`} opacity={active ? 1 : 0.35} pointerEvents={active && tool === 'select' ? undefined : 'none'} className="cursor-move">
              <circle r="18" fill="transparent" />
              <circle r={selected ? 13 : 11} fill={selected ? '#0b2233' : '#fff'} stroke={type.color} strokeWidth="2.5" />
              <text textAnchor="middle" y="3.5" fontSize={type.short.length > 2 ? 8 : 9.5} fontWeight="700" fill={selected ? '#fff' : '#111b1d'}>{type.short}</text>
            </g>
          );
        })}
        {rect && (
          <g pointerEvents="none">
            <rect x={X(Math.min(rect[0], rect[2]))} y={Y(Math.max(rect[1], rect[3]))} width={Math.abs(rect[2] - rect[0]) * v.s} height={Math.abs(rect[3] - rect[1]) * v.s} fill="#2e739b22" stroke="#2e739b" strokeDasharray="6 4" />
            <text x={X((rect[0] + rect[2]) / 2)} y={Y((rect[1] + rect[3]) / 2)} textAnchor="middle" fontSize="13" fontWeight="700" fill="#183d57">{formatNumber(Math.abs(rect[2] - rect[0]), 2)} × {formatNumber(Math.abs(rect[3] - rect[1]), 2)} m</text>
          </g>
        )}
        {tool === 'line' && path.length > 0 && (
          <g pointerEvents="none">
            <polyline points={poly(cursor ? [...path, cursor] : path)} fill="none" stroke={lineColor(layout, line)} strokeWidth="3" strokeDasharray="6 4" />
            {path.map(([x, y], i) => <circle key={i} cx={X(x)} cy={Y(y)} r="4" fill={lineColor(layout, line)} />)}
          </g>
        )}
      </svg>
      <span className="pointer-events-none absolute bottom-2 left-3 text-xs text-paper-700">1 kotak = {step} m</span>
    </div>
  );
}
