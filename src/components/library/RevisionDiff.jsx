import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { compareRab, kindText } from '../../utils/rabDiff';
import { exportRevisionDiff } from '../../utils/exportExcel';
import { formatNumber, formatRp } from '../../utils/formatters';

const signed = (value) => (Math.round(value) === 0 ? 'Rp 0' : `${value > 0 ? '+' : '−'}${formatRp(Math.abs(value))}`);
const tone = (value) => (Math.round(value) === 0 ? 'text-slate-600' : value > 0 ? 'text-rose-700' : 'text-emerald-700');
const qty = (value) => formatNumber(value, Number.isInteger(value) ? 0 : 2);
const BADGES = { tambah: 'bg-blue-100 text-blue-900', hapus: 'bg-slate-200 text-slate-800' };
const EFFECTS = [['tambah', 'Item baru'], ['hapus', 'Item dihapus'], ['volume', 'Perubahan volume'], ['harga', 'Perubahan harga'], ['satuan', 'Satuan berganti']];

function Detail({ row }) {
  const { before: a, after: b } = row;
  if (!a || !b) {
    const item = a || b;
    return <>{qty(item.volume)} {item.unit} × {formatRp(item.price)}</>;
  }
  const parts = [];
  if (row.changes.includes('volume') || row.changes.includes('satuan')) parts.push(`Volume ${qty(a.volume)}${a.unit === b.unit ? '' : ` ${a.unit}`} → ${qty(b.volume)} ${b.unit}`);
  if (row.changes.includes('harga')) parts.push(`Harga ${formatRp(a.price)} → ${formatRp(b.price)}`);
  if (row.changes.includes('nama')) parts.push(`Semula “${a.name}”`);
  if (row.changes.includes('divisi')) parts.push(`Semula di ${a.catName}`);
  return parts.map((part) => <span key={part} className="block">{part}</span>);
}

/** Item yang berubah antara dua versi. `versions`: [{ id, name, at, state }] dari yang terlama. */
export function RevisionDiff({ versions, fromId, project }) {
  const { showToast } = useBoQ();
  const [otherId, setOtherId] = useState('aktif');
  const base = versions.findIndex((v) => v.id === fromId);
  const picked = versions.findIndex((v) => v.id === otherId);
  const other = picked >= 0 && picked !== base ? picked : versions.length - 1;
  // Selalu dibaca dari versi lama ke versi baru.
  const from = versions[Math.min(base, other)];
  const to = versions[Math.max(base, other)];
  const diff = useMemo(() => compareRab(from.state, to.state), [from.state, to.state]);
  const effects = [...EFFECTS.map(([key, name]) => [name, diff.effects[key]]), ['Komponen biaya dan PPN', diff.diff.costs]].filter(([, value]) => Math.round(value) !== 0);

  return (
    <section data-revision-diff aria-label="Perbandingan revisi" className="space-y-4 border-t border-indigo-200 bg-slate-50 p-4 text-xs text-slate-800">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="min-w-0 flex-1 basis-56">
          <span className="mb-1 block font-semibold">Bandingkan dengan</span>
          <select value={versions[other].id} onChange={(e) => setOtherId(e.target.value)} className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 sm:min-h-[36px]">
            {versions.map((v, i) => (i === base ? null : <option key={v.id} value={v.id}>{v.name}</option>)).reverse()}
          </select>
        </label>
        <button
          type="button"
          onClick={() => exportRevisionDiff(diff, { project, from: from.name, to: to.name, notify: showToast })}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3 font-semibold text-white hover:bg-emerald-800 sm:min-h-[36px]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" /> Unduh Excel
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-3">
        <p>{from.name} → {to.name}</p>
        <p className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4">
          <span>{formatRp(diff.before.grandTotal)} → <b className="text-slate-950">{formatRp(diff.after.grandTotal)}</b></span>
          <b data-diff-total className={`text-base ${tone(diff.diff.total)}`}>
            {signed(diff.diff.total)}{diff.diff.percent !== null && Math.round(diff.diff.total) !== 0 && ` (${diff.diff.percent > 0 ? '+' : '−'}${formatNumber(Math.abs(diff.diff.percent), 1)}%)`}
          </b>
        </p>
        {effects.length > 0 && (
          <dl data-diff-effects className="mt-3 space-y-1 border-t border-slate-200 pt-3">
            {effects.map(([name, value]) => (
              <div key={name} className="flex justify-between gap-3"><dt>{name}</dt><dd className={`font-semibold ${tone(value)}`}>{signed(value)}</dd></div>
            ))}
          </dl>
        )}
      </div>

      {diff.rows.length === 0 ? (
        <p>Tidak ada item yang berubah. {diff.same} item sama di kedua versi.</p>
      ) : (
        <>
          <p>{diff.count.ubah} item berubah, {diff.count.tambah} baru, {diff.count.hapus} dihapus. {diff.same} item lain sama.</p>
          {diff.groups.map((group) => (
            <div key={group.cat}>
              <h5 className="mb-1.5 flex justify-between gap-3 font-bold text-slate-950"><span>{group.name}</span><span className={tone(group.diff)}>{signed(group.diff)}</span></h5>
              <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                {group.rows.map((row) => (
                  <li key={row.id} data-diff-row={row.kind} className="flex items-start justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="break-words font-semibold text-slate-900">{row.name}</p>
                      {BADGES[row.kind] && <span className={`mt-1 inline-block rounded px-1.5 py-0.5 font-semibold ${BADGES[row.kind]}`}>{kindText(row)}</span>}
                      <p className="mt-1 text-slate-700"><Detail row={row} /></p>
                    </div>
                    <b className={`shrink-0 whitespace-nowrap ${tone(row.diff)}`}>{signed(row.diff)}</b>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
