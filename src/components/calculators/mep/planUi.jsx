import React from 'react';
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
