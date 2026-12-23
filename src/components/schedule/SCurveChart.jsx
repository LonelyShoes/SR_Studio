import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatNumber, formatRp } from '../../utils/formatters';
import { curvePoints, finishWeek, monotonePath, termMarkers } from '../../utils/sCurve';

const PLAN = '#2563eb';
const ACTUAL = '#059669';
const TERM = '#d97706';
const INK = '#334155';
const INK_MUTED = '#64748b';
const GRID = '#e2e8f0';
const TOOLTIP_W = 236;

const pct = (value) => `${formatNumber(value, 2)}%`;
const signedPct = (value) => `${value >= 0 ? '+' : ''}${pct(value)}`;
// Garis tepi putih agar label tetap terbaca di atas garis lain.
const HALO = { paintOrder: 'stroke', stroke: '#ffffff', strokeWidth: 4, strokeLinejoin: 'round' };

/** Lebar elemen dalam px, agar teks grafik berukuran sama di HP maupun desktop. */
function useWidth(ref, initial) {
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => setWidth(Math.max(280, Math.round(element.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** Keterangan warna; dipakai layar & cetak. */
export function SCurveLegend({ compact = false }) {
  const line = compact ? 'w-3 h-0.5' : 'w-4 h-[3px] rounded-full';
  return (
    <div className={`flex flex-wrap items-center ${compact ? 'gap-3' : 'gap-x-4 gap-y-1 text-xs font-medium'} text-slate-700`}>
      <span className="flex items-center gap-1.5"><span className={line} style={{ background: PLAN }} /> Rencana</span>
      <span className="flex items-center gap-1.5"><span className={line} style={{ background: ACTUAL }} /> Realisasi</span>
      <span className="flex items-center gap-1.5"><span className="w-2 h-2 rotate-45" style={{ background: TERM }} /> Termin</span>
    </div>
  );
}

/**
 * Grafik Kurva S: progres kumulatif rencana vs realisasi, dan (di layar) bobot per minggu di bawahnya.
 * Kolom = satu minggu; titik kurva berada di tepi kanan kolom (akhir minggu).
 */
export function SCurveChart({ weeks, termRows = [], today = null, contractValue = 0, print = false }) {
  const boxRef = useRef(null);
  const measured = useWidth(boxRef, 920);
  const [active, setActive] = useState(null);

  const count = weeks.length;
  const width = print ? 980 : measured;
  const narrow = width < 560;
  const font = print ? 10 : 12;
  const padL = narrow ? 40 : 48;
  const padR = 18;
  const top = print ? 14 : 26;
  const plotH = print ? 118 : narrow ? 230 : 300;
  const bottom = top + plotH;
  const barsTop = bottom + 34;
  const barsH = print ? 0 : 64;
  const barsBottom = print ? bottom : barsTop + barsH;
  const height = barsBottom + 24;
  const plotW = width - padL - padR;
  const column = plotW / count;
  const labelEvery = Math.max(1, Math.ceil((print ? 26 : 32) / column));

  const x = (week) => padL + week * column;
  const y = (value) => bottom - (Math.max(0, Math.min(100, value)) / 100) * plotH;

  const { planCum, finish, markers } = useMemo(() => {
    const cum = weeks.map((week) => week.planCum);
    return { planCum: cum, finish: finishWeek(cum), markers: termMarkers(termRows, cum) };
  }, [weeks, termRows]);

  // Setelah rencana 100%, garis berhenti: minggu sisanya memang tanpa pekerjaan.
  const toXY = (point) => ({ x: x(point.week), y: y(point.value) });
  const planPoints = curvePoints(planCum.slice(0, finish || count)).map(toXY);
  const actualPoints = curvePoints(weeks.map((week) => week.actualCum)).map(toXY);
  const planPath = monotonePath(planPoints);
  const actualPath = monotonePath(actualPoints);
  const lastActual = [...weeks].reverse().find((week) => week.actualCum !== null);

  const weeklyMax = Math.max(1, ...weeks.map((week) => Math.max(week.planWeekly, week.actualWeekly || 0)));
  const barHeight = (value) => (Math.max(0, value || 0) / weeklyMax) * barsH;
  const barW = Math.min(24, Math.max(2, lastActual ? (column - 6) / 2 : column - 6));

  const activeWeek = active === null ? null : weeks[active];
  const move = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (event.key === 'Escape') setActive(null);
    if (!step) return;
    event.preventDefault();
    setActive((current) => (current === null ? 0 : Math.max(0, Math.min(count - 1, current + step))));
  };
  const tooltipLeft = activeWeek
    ? Math.max(4, Math.min(width - TOOLTIP_W - 4, x(activeWeek.weekNum) + (x(activeWeek.weekNum) > width / 2 ? -TOOLTIP_W - 14 : 14)))
    : 0;

  if (!planCum.some((value) => value > 0)) {
    return (
      <p className="py-12 text-center text-sm text-slate-600" data-testid="s-curve-empty">
        Kurva muncul setelah RAB berisi pekerjaan bervolume dan berharga.
      </p>
    );
  }

  const chart = (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={print ? 'w-full h-auto' : 'block w-full h-auto select-none'}
      role="img"
      aria-label={`Kurva S ${count} minggu. Rencana mencapai ${pct(planCum[count - 1])}${finish ? ` di minggu ke-${finish}` : ''}.${lastActual ? ` Realisasi terakhir ${pct(lastActual.actualCum)} di minggu ke-${lastActual.weekNum}.` : ' Belum ada realisasi.'}`}
      data-testid={print ? 's-curve-print' : 's-curve'}
    >
      {[0, 25, 50, 75, 100].map((value) => (
        <g key={value}>
          <line x1={padL} x2={width - padR} y1={y(value)} y2={y(value)} stroke={value === 0 ? '#94a3b8' : GRID} strokeWidth="1" />
          <text x={padL - 8} y={y(value) + 4} textAnchor="end" fontSize={font} fill={INK_MUTED}>{value}%</text>
        </g>
      ))}

      {weeks.map((week) => {
        const center = x(week.weekNum) - column / 2;
        return (
          <g key={week.weekNum}>
            {week.weekNum % labelEvery === 0 && (
              <line x1={x(week.weekNum)} x2={x(week.weekNum)} y1={top} y2={bottom} stroke="#f1f5f9" strokeWidth="1" />
            )}
            {!print && (
              <>
                <rect
                  x={lastActual ? center - barW - 1 : center - barW / 2}
                  y={barsBottom - barHeight(week.planWeekly)}
                  width={barW}
                  height={barHeight(week.planWeekly)}
                  rx={Math.min(3, barW / 2)}
                  fill={PLAN}
                  opacity={active === null || active === week.weekNum - 1 ? 1 : 0.45}
                />
                {week.actualWeekly !== null && (
                  <rect
                    x={center + 1}
                    y={barsBottom - barHeight(week.actualWeekly)}
                    width={barW}
                    height={barHeight(week.actualWeekly)}
                    rx={Math.min(3, barW / 2)}
                    fill={ACTUAL}
                    opacity={active === null || active === week.weekNum - 1 ? 1 : 0.45}
                  />
                )}
              </>
            )}
            {(week.weekNum - 1) % labelEvery === 0 && (
              <text x={center} y={barsBottom + 16} textAnchor="middle" fontSize={font} fill={INK_MUTED}>M{week.weekNum}</text>
            )}
          </g>
        );
      })}

      {!print && (
        <>
          <text x={padL} y={barsTop - 9} fontSize={font} fontWeight="600" fill={INK}>Bobot per minggu (tertinggi {pct(weeklyMax)})</text>
          <line x1={padL} x2={width - padR} y1={barsBottom} y2={barsBottom} stroke="#94a3b8" strokeWidth="1" />
          <path d={`${planPath} L ${planPoints[planPoints.length - 1].x} ${bottom} L ${padL} ${bottom} Z`} fill={PLAN} opacity="0.08" />
        </>
      )}

      {!print && today !== null && (
        <g>
          <line x1={x(today)} x2={x(today)} y1={top - 4} y2={bottom} stroke={INK_MUTED} strokeWidth="1" strokeDasharray="4 4" />
          <text x={Math.max(padL + 22, Math.min(width - padR - 22, x(today)))} y={top - 10} textAnchor="middle" fontSize={font} fontWeight="600" fill={INK}>Hari ini</text>
        </g>
      )}

      <path d={planPath} fill="none" stroke={PLAN} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" data-curve="plan" />
      {actualPath && <path d={actualPath} fill="none" stroke={ACTUAL} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" data-curve="actual" />}
      {column >= 22 && planPoints.slice(1).map((point) => (
        <circle key={point.x} cx={point.x} cy={point.y} r="4" fill="#ffffff" stroke={PLAN} strokeWidth="2" />
      ))}
      {actualPoints.slice(1).map((point) => (
        <circle key={point.x} cx={point.x} cy={point.y} r="4" fill={ACTUAL} stroke="#ffffff" strokeWidth="1.5" />
      ))}

      {markers.map((marker) => {
        const cx = x(marker.week);
        const cy = y(marker.value);
        const label = marker.labels.join(' + ');
        // Kiri-atas kurva selalu lapang; bila mepet tepi kiri, label pindah ke kanan-bawah.
        const fitsLeft = cx - 12 - label.length * font * 0.57 > padL;
        return (
          <g key={marker.week} data-term-week={marker.week}>
            <rect x={cx - 5} y={cy - 5} width="10" height="10" transform={`rotate(45 ${cx} ${cy})`} fill={TERM} stroke="#ffffff" strokeWidth="1.5" />
            <text x={fitsLeft ? cx - 12 : cx + 12} y={fitsLeft ? cy - 4 : cy + 14} textAnchor={fitsLeft ? 'end' : 'start'} fontSize={font} fontWeight="600" fill={INK} style={HALO}>
              {label}
            </text>
          </g>
        );
      })}

      {lastActual && (
        <text
          x={x(lastActual.weekNum) + (lastActual.weekNum > count * 0.7 ? -4 : 10)}
          y={Math.min(bottom - 6, y(lastActual.actualCum) + 18)}
          textAnchor={lastActual.weekNum > count * 0.7 ? 'end' : 'start'}
          fontSize={font}
          fontWeight="600"
          fill={INK}
          style={HALO}
        >
          Realisasi {pct(lastActual.actualCum)}
        </text>
      )}

      {activeWeek && (
        <g pointerEvents="none">
          <line x1={x(activeWeek.weekNum)} x2={x(activeWeek.weekNum)} y1={top} y2={bottom} stroke={INK} strokeWidth="1" />
          <circle cx={x(activeWeek.weekNum)} cy={y(activeWeek.planCum)} r="6" fill="#ffffff" stroke={PLAN} strokeWidth="3" />
        </g>
      )}
      {!print && weeks.map((week, index) => (
        <rect
          key={week.weekNum}
          x={x(week.weekNum - 1)}
          y={top}
          width={column}
          height={barsBottom - top}
          fill="transparent"
          data-week={week.weekNum}
          onPointerEnter={() => setActive(index)}
          onPointerDown={() => setActive(index)}
        />
      ))}
    </svg>
  );
  if (print) return chart;

  return (
    <div
      ref={boxRef}
      className="relative rounded-lg"
      role="group"
      tabIndex={0}
      aria-label="Grafik Kurva S. Tekan panah kiri atau kanan untuk membaca tiap minggu."
      onKeyDown={move}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
    >
      {chart}
      {activeWeek && (
        <div
          className="absolute z-20 top-8 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg pointer-events-none"
          style={{ left: tooltipLeft, width: TOOLTIP_W }}
          role="status"
          data-testid="s-curve-tooltip"
        >
          <p className="font-bold text-slate-900">Minggu ke-{activeWeek.weekNum}</p>
          <p className="mb-2 text-slate-600">{activeWeek.dateLabel}</p>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 [&_dd]:text-right [&_dd]:font-semibold [&_dd]:text-slate-900 [&_dd]:tabular-nums">
            <dt>Rencana kumulatif</dt><dd>{pct(activeWeek.planCum)}</dd>
            <dt>Bobot minggu ini</dt><dd>{pct(activeWeek.planWeekly)}</dd>
            <dt>Nilai rencana</dt><dd>{formatRp((contractValue * activeWeek.planCum) / 100)}</dd>
            {activeWeek.actualCum !== null && (
              <>
                <dt>Realisasi kumulatif</dt><dd>{pct(activeWeek.actualCum)}</dd>
                <dt>Deviasi</dt><dd>{signedPct(activeWeek.deviasi)} {activeWeek.deviasi < 0 ? '(terlambat)' : ''}</dd>
              </>
            )}
          </dl>
        </div>
      )}
    </div>
  );
}
