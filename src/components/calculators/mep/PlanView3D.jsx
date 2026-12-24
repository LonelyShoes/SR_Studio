import React, { useEffect, useImperativeHandle, useRef } from 'react';
import { PlanEngine } from './planEngine';

/** Kanvas 3D denah: instalasi MEP atau dinding (dimuat malas bersama three.js). WebGL gagal → `onFail`. */
export default function PlanView3D({ layout, stack, result, rooms, lines, columns, stairs, voids, band, use, group, selected, tool, onSelect, onDrag, onPlace, onFail, controls }) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const engineRef = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { onSelect, onDrag, onPlace, onFail };

  useEffect(() => {
    let engine;
    try {
      engine = new PlanEngine(canvasRef.current, hostRef.current, {
        onSelect: (...args) => callbacks.current.onSelect(...args),
        onDrag: (...args) => callbacks.current.onDrag(...args),
        onPlace: (...args) => callbacks.current.onPlace(...args),
      });
    } catch (error) {
      callbacks.current.onFail?.(error);
      return undefined;
    }
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setState({ layout, stack, result, rooms, lines, columns, stairs, voids, band, use, group, selected, tool });
    // Posisi titik di layar untuk uji otomatis.
    if (import.meta.env.VITE_E2E_HARNESS) window.__planEngine = engineRef.current;
  }, [layout, stack, result, rooms, lines, columns, stairs, voids, band, use, group, selected, tool]);

  useImperativeHandle(controls, () => ({
    fit: () => engineRef.current?.fit(),
    zoom: (factor) => engineRef.current?.zoom(factor),
    view: (name) => engineRef.current?.view(name),
  }), []);

  return (
    <div ref={hostRef} data-plan-3d className="absolute inset-0">
      <canvas ref={canvasRef} aria-label={group === 'dinding' ? 'Denah dinding 3D' : 'Denah instalasi 3D'} className={`block h-full w-full ${tool === 'select' ? 'cursor-grab' : 'cursor-crosshair'}`} style={{ touchAction: 'none' }} />
    </div>
  );
}
