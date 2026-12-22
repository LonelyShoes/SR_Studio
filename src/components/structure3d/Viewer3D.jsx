import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { StructureEngine } from './engine';

/**
 * Kanvas 3D (dimuat malas bersama three.js). Membuat StructureEngine sekali, lalu meneruskan model & pengaturan tampilan.
 * Gagal membuat konteks WebGL → `onFail` dipanggil agar pembungkus beralih ke gambar 2D.
 */
const Viewer3D = forwardRef(function Viewer3D({ model, display, onFail, ariaLabel }, ref) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const overlayRef = useRef(null);
  const tipRef = useRef(null);
  const engineRef = useRef(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;

  useEffect(() => {
    const host = hostRef.current;
    let engine;
    try {
      engine = new StructureEngine({ host, canvas: canvasRef.current, overlay: overlayRef.current, tooltip: tipRef.current });
    } catch (error) {
      host.dataset.webgl = 'none';
      failRef.current?.(error);
      return undefined;
    }
    engineRef.current = engine;
    host.dataset.webgl = 'ok';
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setModel(model);
  }, [model]);

  useEffect(() => {
    engineRef.current?.setDisplay(display);
  }, [display]);

  useImperativeHandle(
    ref,
    () => ({
      view: (name) => engineRef.current?.view(name),
      zoom: (factor) => engineRef.current?.zoom(factor),
      orbit: (dAz, dPol) => engineRef.current?.orbit(dAz, dPol),
    }),
    [],
  );

  return (
    <div ref={hostRef} data-sr3d="viewer" className="relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label={ariaLabel}
        className="block h-full w-full cursor-grab outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400"
        style={{ touchAction: 'pan-y' }}
      />
      <div ref={overlayRef} aria-hidden="true" className="pointer-events-none absolute inset-0" />
      <div
        ref={tipRef}
        role="status"
        data-sr3d="tooltip"
        className="pointer-events-none absolute z-10 max-w-[260px] rounded-lg bg-slate-950/95 px-2.5 py-1.5 text-[11px] leading-snug shadow-xl ring-1 ring-amber-400/40"
        style={{ display: 'none' }}
      />
    </div>
  );
});

export default Viewer3D;
