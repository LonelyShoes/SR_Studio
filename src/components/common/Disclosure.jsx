import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

const PREFIX = 'sr_studio_panel_';

function readOpen(id, fallback) {
  try {
    const saved = window.localStorage.getItem(PREFIX + id);
    return saved === null ? fallback : saved === '1';
  } catch {
    return fallback;
  }
}

/**
 * Panel lipat: judul + ringkasan selalu terlihat, isinya dibuka bila perlu.
 * Pilihan buka/tutup diingat per perangkat (tidak ikut tersinkron ke cloud).
 */
export function Disclosure({ id, icon: Icon, title, summary, defaultOpen = false, children }) {
  const contentId = useId();
  const [open, setOpen] = useState(() => readOpen(id, defaultOpen));
  const toggle = () => {
    setOpen(!open);
    try {
      window.localStorage.setItem(PREFIX + id, open ? '0' : '1');
    } catch {
      // Penyimpanan diblokir → pilihan hanya berlaku selama halaman terbuka.
    }
  };
  return (
    <section data-panel={id}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={contentId}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-paper-50"
      >
        <Icon className="w-4 h-4 shrink-0 text-blueprint-600" />
        <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3">
          <span className="block shrink-0 text-sm font-bold text-paper-900">{title}</span>
          <span className="block truncate text-xs text-paper-700">{summary}</span>
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-paper-700 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div id={contentId} className="px-4 pb-4">{children}</div>}
    </section>
  );
}
