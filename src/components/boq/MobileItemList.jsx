import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatNumber, formatRp } from '../../utils/formatters';
import { initialsOf } from '../../utils/activity';

const PAGE = 30;
const textOf = (value) => (typeof value === 'string' ? value : value?.uraian || value?.satuan || String(value ?? ''));

/**
 * Daftar item RAB ringan untuk HP: satu tombol per item (tanpa kolom input), dibagi per 30 item.
 * Ketuk item → lembar sunting (ItemEditSheet) untuk item itu saja.
 */
export function MobileItemList({ cat, items, editing, remoteRows, flashRow, isStale, onOpen }) {
  const [limit, setLimit] = useState(PAGE);

  // Baris tujuan pencarian di luar halaman yang tampil → perluas halaman sampai baris itu.
  useEffect(() => {
    if (!flashRow) return;
    const index = items.findIndex((item) => `${cat.id}/${item.key}` === flashRow);
    if (index >= limit) setLimit(Math.ceil((index + 1) / PAGE) * PAGE);
  }, [flashRow, items, cat.id, limit]);

  if (items.length === 0) {
    return <p className="text-center py-6 text-paper-500 text-xs">Tidak ada item yang cocok dengan pencarian atau filter.</p>;
  }
  const shown = items.slice(0, limit);
  return (
    <div>
      <ul className="divide-y divide-paper-200" aria-label={`Item ${cat.name}`}>
        {shown.map((item, index) => {
          const rowKey = `${cat.id}/${item.key}`;
          const editors = editing.get(rowKey);
          const remote = remoteRows.get(rowKey);
          const volume = Number(item.volume) || 0;
          const price = Number(item.harga) || 0;
          const filled = volume > 0;
          const uraian = textOf(item.uraian);
          return (
            <li
              key={item.key}
              data-row-key={rowKey}
              aria-current={flashRow === rowKey ? 'true' : undefined}
              className={flashRow === rowKey ? 'bg-amber-100 ring-2 ring-inset ring-amber-400' : remote ? 'bg-amber-100/70' : filled ? 'bg-emerald-50/60' : ''}
              style={editors ? { boxShadow: `inset 3px 0 0 ${editors[0].color}` } : undefined}
            >
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="w-full text-left px-3 py-2.5 flex items-start gap-2.5"
                aria-label={`${uraian}, volume ${formatNumber(volume)} ${textOf(item.satuan)}, jumlah ${formatRp(price * volume)}`}
              >
                <span className="w-6 shrink-0 text-center font-mono text-xs text-paper-500 pt-0.5">
                  {editors ? (
                    <span className="inline-flex" role="status" aria-label={`Sedang diedit oleh ${editors.map((e) => e.name).join(', ')}`}>
                      <span className="w-5 h-5 shrink-0 rounded-full text-xs font-bold text-white flex items-center justify-center" style={{ backgroundColor: editors[0].color }}>
                        {initialsOf(editors[0].name)}
                      </span>
                    </span>
                  ) : (
                    index + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-xs leading-snug line-clamp-2 ${filled ? 'font-semibold text-paper-900' : 'text-paper-800'}`}>{uraian}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-mono text-paper-500">
                    <span className={filled ? 'text-emerald-800 font-bold' : ''}>
                      {formatNumber(volume)} {textOf(item.satuan)}
                    </span>
                    <span>× {formatNumber(price)}</span>
                    {item.ahsp && <span className="px-1 rounded bg-indigo-100 text-indigo-800 font-bold">AHSP</span>}
                    {item.trace && <span className="px-1 rounded bg-amber-100 text-amber-900 font-bold font-sans">🧮 {isStale(item) ? 'Denah berubah' : 'Kalkulator'}</span>}
                    {item.code && <span className="truncate max-w-[7rem]">{item.code}</span>}
                    {remote && <span className="font-sans font-semibold text-amber-800">✎ {remote.name.split(' ')[0]}</span>}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={`block text-xs font-mono ${filled ? 'font-bold text-paper-900' : 'text-paper-400'}`}>{formatRp(price * volume)}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-paper-400 ml-auto mt-0.5" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {items.length > limit && (
        <button type="button" onClick={() => setLimit((value) => value + PAGE)} className="w-full py-2.5 text-xs font-semibold text-blueprint-700 bg-paper-50 border-t border-paper-200 hover:bg-paper-100">
          Tampilkan {Math.min(PAGE, items.length - limit)} item lagi (sisa {items.length - limit})
        </button>
      )}
    </div>
  );
}
