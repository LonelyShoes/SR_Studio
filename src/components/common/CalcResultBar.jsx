import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send } from 'lucide-react';
import { formatNumber, formatRp } from '../../utils/formatters';
import { useCalcReplay } from '../../hooks/calcReplay';

const withoutClusterNote = (label) => String(label || '').replace(/\s*\[[^\]]*\]\s*$/, '');

/**
 * Bilah hasil di bawah layar kalkulator. Taruh TEPAT SETELAH tombol kirim utama: bilah tampil selama tombol itu di
 * luar layar dan hilang begitu terlihat. `items` = daftar item yang sama dengan yang dikirim `onSend`.
 */
export function CalcResultBar({ items, onSend }) {
  const anchorRef = useRef(null);
  const [visible, setVisible] = useState(false);
  const replay = useCalcReplay();

  useEffect(() => replay?.report(items));

  useEffect(() => {
    const button = anchorRef.current?.previousElementSibling;
    if (!button) return undefined;
    // Bagian atas layar tertutup header yang menempel.
    const observer = new IntersectionObserver(([entry]) => setVisible(!entry.isIntersecting), { rootMargin: '-110px 0px 0px 0px' });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);

  if (replay) return null;

  const [first, ...rest] = items;
  const total = items.reduce((sum, item) => sum + (Number(item.jumlah) || 0) * (Number(item.harga) || 0), 0);
  const details = [rest.length > 0 && `+${rest.length} ${first?.ahsp ? 'item' : 'bahan'} lain`, total > 0 && `± ${formatRp(total)}`].filter(Boolean).join(' · ');

  return (
    <>
      <span ref={anchorRef} className="absolute" aria-hidden="true" />
      {visible &&
        createPortal(
          <section
            data-calc-bar
            aria-label="Hasil kalkulator"
            className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-700 bg-slate-900 text-white no-print"
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 px-3 sm:px-6 lg:px-8 py-2.5">
              <div className="min-w-0 text-xs">
                {first ? (
                  <>
                    <p className="flex gap-1.5 text-sm" title={first.label}>
                      <span className="truncate text-slate-200">{withoutClusterNote(first.label)}</span>
                      <b className="shrink-0 font-mono text-amber-300">{formatNumber(first.jumlah, Number.isInteger(first.jumlah) ? 0 : 2)} {first.satuan}</b>
                    </p>
                    {details && <p className="truncate text-slate-300">{details}</p>}
                  </>
                ) : (
                  <p className="text-slate-300">Isi ukuran dan centang yang akan dikirim untuk melihat hasil.</p>
                )}
              </div>
              <button
                type="button"
                onClick={onSend}
                disabled={!first}
                className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 text-xs font-bold"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                Kirim ke BoQ
              </button>
            </div>
          </section>,
          document.body
        )}
    </>
  );
}
