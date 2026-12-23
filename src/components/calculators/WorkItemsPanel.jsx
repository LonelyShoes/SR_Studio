import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { formatNumber, formatRp } from '../../utils/formatters';

const MODES = [
  { id: 'pekerjaan', label: 'Item pekerjaan' },
  { id: 'bahan', label: 'Bahan' },
];

const Row = ({ row, onToggle }) => (
  <li>
    <label className="flex items-start gap-2.5 py-2 cursor-pointer text-xs text-paper-900">
      <input type="checkbox" checked={row.checked} onChange={() => onToggle(row.key)} className="mt-0.5 w-4 h-4 shrink-0 rounded accent-slate-800" />
      <span className="min-w-0 flex-1 sm:flex sm:justify-between sm:gap-4">
        <span className="font-semibold">{row.item.label}</span>
        <span className="block shrink-0 font-mono text-paper-700">
          <b className="text-paper-950">{formatNumber(row.item.jumlah, Number.isInteger(row.item.jumlah) ? 0 : 2)} {row.item.satuan}</b>
          {row.item.harga > 0 && <> × {formatRp(row.item.harga)} = {formatRp(row.item.jumlah * row.item.harga)}</>}
        </span>
      </span>
    </label>
  </li>
);

/**
 * Pilihan bentuk kiriman di atas tombol "Kirim": item pekerjaan ber-AHSP (upah + bahan) atau bahan lepas (centangan lama,
 * diberikan lewat `children`). `kerja` = hasil useWorkItems().
 */
export function WorkItemsPanel({ kerja, noTableNote, options, children }) {
  const { available, active, mode, setMode, rows, clashes, toggle } = kerja;
  const work = rows.filter((row) => row.item.ahsp);
  const extras = rows.filter((row) => !row.item.ahsp);
  return (
    <div data-kirim-mode={active ? 'pekerjaan' : 'bahan'}>
      <fieldset className="mb-3">
        <legend className="mb-1.5 text-xs font-semibold text-paper-800">Kirim ke RAB sebagai</legend>
        <div className="inline-flex p-1 rounded-xl bg-white border border-paper-300">
          {MODES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={mode === option.id}
              onClick={() => setMode(option.id)}
              className={`px-4 py-2 rounded-lg text-xs font-bold ${mode === option.id ? 'bg-slate-900 text-white' : 'text-paper-700 hover:text-paper-950'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>

      {mode === 'pekerjaan' && !available && noTableNote && <p className="mb-3 text-xs leading-relaxed text-paper-800">{noTableNote}</p>}

      {clashes.length > 0 && (
        <p role="status" className="mb-3 flex gap-2 rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            RAB sudah berisi {clashes.length} {active ? 'bahan' : 'item pekerjaan'} dari kiriman kalkulator ini sebelumnya ({clashes.slice(0, 3).map((item) => item.uraian).join(', ')}
            {clashes.length > 3 ? ', …' : ''}). Hapus dulu di RAB supaya biayanya tidak terhitung dua kali.
          </span>
        </p>
      )}

      {active ? (
        <div className="mb-5 rounded-xl bg-white border border-paper-300 p-4">
          {options}
          <p className="text-xs leading-relaxed text-paper-700">Harga satuan dihitung dari analisa AHSP (upah, bahan, alat, overhead 10%). Bahan dan HOK-nya diuraikan di BOM &amp; HOK.</p>
          <ul className="mt-1 divide-y divide-paper-200">
            {work.map((row) => <Row key={row.key} row={row} onToggle={toggle} />)}
          </ul>
          {extras.length > 0 && (
            <>
              <p className="mt-3 text-xs font-semibold text-paper-800">Tetap sebagai bahan, belum ada tabel AHSP</p>
              <ul className="divide-y divide-paper-200">
                {extras.map((row) => <Row key={row.key} row={row} onToggle={toggle} />)}
              </ul>
            </>
          )}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/** Untuk kalkulator yang seluruh hasilnya belum punya tabel AHSP. */
export const BahanOnlyNote = ({ topik }) => (
  <p className="mb-3 text-xs leading-relaxed text-paper-700">Tabel AHSP untuk {topik} belum ada di aplikasi, jadi hasilnya dikirim sebagai bahan tanpa upah.</p>
);
