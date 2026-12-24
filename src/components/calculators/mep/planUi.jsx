import React from 'react';
import { Maximize, Undo2, ZoomIn, ZoomOut } from 'lucide-react';
import { formatNumber } from '../../../utils/formatters';

export const field = 'w-full min-w-0 min-h-[44px] sm:min-h-0 rounded-lg border border-paper-300 bg-white px-2 py-1.5 text-xs text-paper-900 focus:outline-none focus:ring-2 focus:ring-blueprint-500';
export const toolButton = (active) => `inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold ${active ? 'border-blueprint-600 bg-blueprint-600 text-white' : 'border-paper-300 bg-white text-paper-800 hover:bg-paper-100'}`;
export const iconButton = 'flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-lg border border-paper-300 bg-white text-paper-800 hover:bg-paper-100 disabled:opacity-40';
export const metres = (value) => `${formatNumber(value, 2)} m`;

export function Field({ label, children }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs text-paper-700">{label}</span>
      {children}
    </label>
  );
}

const MODE_KEY = 'sr_studio_mep_plan_mode_v1';
/** Pilihan tampilan 2D/3D di perangkat ini. */
export const readMode = () => {
  try {
    return localStorage.getItem(MODE_KEY) === '3d' ? '3d' : '2d';
  } catch {
    return '2d';
  }
};
export const saveMode = (mode) => {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Pilihan tampilan tidak tersimpan; tetap berfungsi.
  }
};

/** Tombol perbesar, perkecil, paskan, dan urungkan di pojok bidang denah. */
export function ViewButtons({ controls, onUndo, canUndo }) {
  return (
    <div className="absolute right-2 top-2 flex flex-col gap-1.5">
      <button type="button" onClick={() => controls.current?.zoom(0.8)} aria-label="Perbesar" className={iconButton}><ZoomIn className="h-4 w-4" /></button>
      <button type="button" onClick={() => controls.current?.zoom(1.25)} aria-label="Perkecil" className={iconButton}><ZoomOut className="h-4 w-4" /></button>
      <button type="button" onClick={() => controls.current?.fit()} aria-label="Tampilkan seluruh denah" className={iconButton}><Maximize className="h-4 w-4" /></button>
      <button type="button" onClick={onUndo} disabled={!canUndo} aria-label="Urungkan perubahan denah" className={iconButton}><Undo2 className="h-4 w-4" /></button>
    </div>
  );
}

/** Arah pandang 3D. */
export function CameraButtons({ controls }) {
  return (
    <div className="absolute left-2 top-2 flex gap-1.5">
      {[['iso', 'Isometri'], ['top', 'Atas'], ['front', 'Depan'], ['side', 'Samping']].map(([id, name]) => (
        <button key={id} type="button" onClick={() => controls.current?.view(id)} className="min-h-[44px] rounded-lg border border-paper-300 bg-white px-2 text-xs font-bold text-paper-800 hover:bg-paper-100 sm:min-h-[32px]">{name}</button>
      ))}
    </div>
  );
}

/** Pilihan cara mengisi ukuran di kalkulator: dari denah atau diketik. */
export function SourceSwitch({ label, value, onChange, options }) {
  return (
    <div className="inline-flex rounded-xl border border-paper-300 bg-paper-100 p-1" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)} className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-bold sm:min-h-0 ${value === id ? 'bg-slate-900 text-white' : 'text-paper-700 hover:text-paper-950'}`}>
          {name}
        </button>
      ))}
    </div>
  );
}

/** Pengingat supaya ukuran dari denah tidak ditambahkan dua kali ke daftar yang sama. */
export const AddedNote = ({ show, what }) => show && <p data-plan-added className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">{what} dari denah sudah ada di daftar. Menambahkan lagi akan menjumlahkannya; hitung hanya yang ukurannya berbeda.</p>;
