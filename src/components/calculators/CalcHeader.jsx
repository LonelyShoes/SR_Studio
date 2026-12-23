import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { PriceSourceNote } from './PriceSourceNote';

/** Kepala halaman semua kalkulator: judul, penjelasan singkat, dan jalan kembali ke RAB. `children` = pilihan mode. */
export function CalcHeader({ icon: Icon, title, description, children }) {
  const { setActiveTab } = useBoQ();
  return (
    <div className="rounded-3xl bg-slate-900 text-white p-4 sm:p-6 border border-slate-800 shadow-lg">
      <div className="flex items-start gap-3">
        <Icon className="hidden sm:block w-6 h-6 mt-1 shrink-0 text-amber-400" aria-hidden="true" />
        <h1 className="min-w-0 flex-1 text-xl sm:text-2xl lg:text-3xl font-heading font-black tracking-tight">{title}</h1>
        <button
          type="button"
          onClick={() => setActiveTab('boq')}
          aria-label="Kembali ke BoQ"
          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white text-xs font-medium"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Kembali ke BoQ</span>
          <span className="sm:hidden">BoQ</span>
        </button>
      </div>
      <p className="mt-1.5 max-w-3xl text-xs sm:text-sm leading-relaxed text-slate-300 sm:pl-9">{description}</p>
      <PriceSourceNote />
      {children && <div className="mt-4 sm:pl-9">{children}</div>}
    </div>
  );
}
