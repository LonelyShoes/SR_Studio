import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useAppUpdate } from '../../hooks/useAppUpdate';
import { engine } from '../../context/cloudStore';
import { APP_VERSION } from '../../services/appUpdate';

/** Pemberitahuan rilis baru (lihat services/appUpdate.js). */
export function UpdateBanner() {
  const available = useAppUpdate();
  if (!available) return null;
  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-1.5rem)] no-print" role="status" aria-live="polite">
      <div className="flex items-center gap-2 rounded-2xl bg-amber-400 text-slate-950 shadow-xl border border-amber-500 pl-3 pr-1.5 py-1.5 text-xs font-semibold">
        <span className="truncate">
          Versi baru SR Studio tersedia ({APP_VERSION} → {available}).
        </span>
        <button
          type="button"
          onClick={() => {
            engine.commit();
            window.location.reload();
          }}
          className="inline-flex items-center gap-1 shrink-0 rounded-xl bg-slate-950 text-white px-2.5 py-1 hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Muat ulang
        </button>
      </div>
    </div>
  );
}
