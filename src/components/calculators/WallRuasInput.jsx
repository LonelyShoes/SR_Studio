import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatNumber } from '../../utils/formatters';

const blank = () => ({ id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, nama: '', p: '', t: '', n: '1' });
const field = 'w-full min-w-0 p-2.5 text-sm font-mono rounded-lg border border-paper-300 bg-paper-50 text-paper-900 focus:outline-none focus:ring-2 focus:ring-terracotta-500 focus:bg-white';

/** Luas dinding dari ukuran tiap ruas/ruang, dikurangi bukaan kusen dan bukaan lain. */
export function WallRuasInput({ ruas, onChange, ukuran, openings, potongKusen, onPotongKusen, bukaanLain, onBukaanLain }) {
  const rows = ruas.length ? ruas : [{ ...blank(), id: 'awal' }];
  const update = (id, patch) => onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const input = (row, key, label, extra) => (
    <label className="block min-w-0">
      <span className="block text-xs text-paper-600 mb-1">{label}</span>
      <input value={row[key]} onChange={(e) => update(row.id, { [key]: e.target.value })} className={field} {...extra} />
    </label>
  );
  const number = { type: 'number', min: '0', step: '0.01' };

  return (
    <div data-wall-ruas>
      <ul className="space-y-3">
        {rows.map((row, index) => (
          <li key={row.id} className="grid grid-cols-[1fr_1fr_3.5rem_2.5rem] items-end gap-2">
            <div className="col-span-4">{input(row, 'nama', `Ruas ${index + 1}, nama (boleh kosong)`, { type: 'text', placeholder: 'mis. Kamar 1 sisi utara' })}</div>
            {input(row, 'p', 'Panjang (m)', { ...number, placeholder: 'mis. 12' })}
            {input(row, 't', 'Tinggi (m)', { ...number, placeholder: 'mis. 3' })}
            {input(row, 'n', 'Jumlah', { type: 'number', min: '1', step: '1' })}
            <button type="button" onClick={() => onChange(rows.filter((item) => item.id !== row.id))} aria-label={`Hapus ruas ${index + 1}`} className="h-[42px] flex items-center justify-center rounded-lg border border-paper-300 text-paper-600 hover:text-red-700 hover:border-red-400">
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => onChange([...rows, blank()])} className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-paper-300 bg-white text-xs font-bold text-paper-800 hover:bg-paper-100">
        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
        Tambah ruas
      </button>

      <div className="mt-4 space-y-3 border-t border-paper-200 pt-3 text-xs text-paper-800">
        {openings?.length ? (
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input type="checkbox" checked={potongKusen} onChange={(e) => onPotongKusen(e.target.checked)} className="mt-0.5 w-4 h-4 accent-terracotta-600" />
            <span>
              Kurangi bukaan dari kalkulator Kusen
              {potongKusen && <b className="block font-mono">{ukuran.jumlahBukaan} bukaan, {formatNumber(ukuran.kusen, 2)} m²</b>}
              {potongKusen && ukuran.hookDilewati > 0 && <span className="block text-paper-600">{ukuran.hookDilewati} bukaan khusus unit hook tidak dipotong karena hanya ada di unit ujung.</span>}
            </span>
          </label>
        ) : (
          <p className="text-paper-600">Pintu dan jendela bisa dipotong otomatis setelah bukaan proyek ini diisi di kalkulator Kusen &amp; Bukaan.</p>
        )}
        <label className="flex items-center justify-between gap-3">
          <span>Bukaan lain (m²)</span>
          <input {...number} value={bukaanLain} onChange={(e) => onBukaanLain(e.target.value)} placeholder="0" className={`${field} max-w-28`} />
        </label>
        <p className="font-mono text-paper-900" data-luas-bersih>
          {formatNumber(ukuran.kotor, 2)} − {formatNumber(ukuran.bukaan, 2)} = <b className="text-base">{formatNumber(ukuran.bersih, 2)} m²</b> per unit
        </p>
        {ukuran.bukaan > ukuran.kotor && ukuran.kotor > 0 && <p role="alert" className="text-red-700">Luas bukaan melebihi luas dinding. Periksa ukurannya.</p>}
      </div>
    </div>
  );
}
