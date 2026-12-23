import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Lajur kanan untuk tombol tampilan (px), supaya tidak menutupi denah saat dipaskan. */
const BUTTONS = 56;

/** Tampilan denah 2D: ukuran kanvas, geser & perbesar (roda, cubit), dan konversi meter ↔ piksel. y denah ke atas. */
export function usePlanView(bounds) {
  const hostRef = useRef(null);
  const svgRef = useRef(null);
  const [size, setSize] = useState([0, 0]);
  const [view, setView] = useState(null);
  const pointers = useRef(new Map());
  const pinch = useRef(null);
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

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
    const [x1, y1, x2, y2] = boundsRef.current || [0, 0, 8, 5];
    const s = Math.min(140, (width - BUTTONS) / (x2 - x1 + 1), height / (y2 - y1 + 1.4));
    setView({ x: (x1 + x2) / 2 + BUTTONS / 2 / s, y: (y1 + y2) / 2, s });
  }, [width, height]);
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

  const v = view || { x: 0, y: 0, s: 50 };
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  return {
    hostRef,
    svgRef,
    width,
    height,
    v,
    setView,
    fit,
    zoomAt,
    pointers,
    X: (x) => width / 2 + (x - v.x) * v.s,
    Y: (y) => height / 2 - (y - v.y) * v.s,
    world: (e) => {
      const box = svgRef.current.getBoundingClientRect();
      return [v.x + (e.clientX - box.left - width / 2) / v.s, v.y - (e.clientY - box.top - height / 2) / v.s];
    },
    startPinch: () => {
      pinch.current = spread();
    },
    movePinch: () => {
      const next = spread();
      const box = svgRef.current.getBoundingClientRect();
      const from = pinch.current;
      zoomAt(next.d / from.d, next.x - box.left, next.y - box.top);
      setView((w) => ({ ...w, x: w.x - (next.x - from.x) / w.s, y: w.y + (next.y - from.y) / w.s }));
      pinch.current = next;
    },
  };
}

export function gridLines(from, to, step) {
  const out = [];
  for (let value = Math.ceil(from / step) * step; value <= to; value += step) out.push(Math.round(value * 100) / 100);
  return out;
}

/** Garis bantu denah: jarak kotak mengikuti perbesaran. */
export function planGrid({ v, width, height, X, Y }) {
  const step = v.s > 28 ? 1 : v.s > 9 ? 5 : 10;
  const xs = gridLines(v.x - width / 2 / v.s, v.x + width / 2 / v.s, step);
  const ys = gridLines(v.y - height / 2 / v.s, v.y + height / 2 / v.s, step);
  return { step, path: xs.map((x) => `M${X(x)} 0V${height}`).join('') + ys.map((y) => `M0 ${Y(y)}H${width}`).join('') };
}
