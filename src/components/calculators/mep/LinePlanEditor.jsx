import React, { useMemo } from 'react';
import { CheckSquare, Minus, MousePointer2, Square, Trash2 } from 'lucide-react';
import { lineResult, setLine, setLines } from '../../../utils/calc/planLines';
import { removeBoundary } from '../../../utils/calc/planRooms';
import { removeOpening, removeWall } from '../../../utils/calc/planWalls';
import { PlanFrame, UnitsNote } from './PlanFrame';
import { metres, toolButton } from './planUi';
import { usePlanDoc } from './usePlanDoc';

const USES = {
  foundation: { name: 'pondasi', intro: 'Panjang pondasi mengikuti as dinding di denah dan menerus di bawah pintu.' },
  sloof: { name: 'sloof', intro: 'Panjang sloof mengikuti as dinding di denah dan menerus di bawah pintu.' },
  balok: { name: 'balok', intro: 'Balok di atas dinding lantai ini: memikul lantai di atasnya, atau ring balok di lantai teratas.' },
};
const TOOLS = [
  ['select', 'Pilih', MousePointer2],
  ['toggle', 'Hitung / lewati', CheckSquare],
  ['room', 'Ruang', Square, true],
  ['wall', 'Dinding', Minus, true],
  ['bound', 'Jalur tanpa dinding', Minus, true],
];

/**
 * Denah jalur pondasi (`use="foundation"`), sloof (`use="sloof"`), atau balok (`use="balok"`).
 * `section` = { top, bottom, height } penampang dalam meter: lebar rata-ratanya memotong pertemuan jalur, dan dipakai di gambar.
 */
export function LinePlanEditor({ value, onChange, use, section, units = 1, axisOnly = false }) {
  const doc = usePlanDoc({ value, onChange });
  const { stored, layout, commit, tool, selection, setSelection } = doc;
  const info = USES[use];
  const { top = 0, bottom = 0, height = 0 } = section;
  const result = useMemo(() => lineResult(layout, use, (top + bottom) / 2), [layout, use, top, bottom]);
  const band = useMemo(() => ({ top, bottom, height }), [top, bottom, height]);

  const line = selection && result.lines.find((l) => l.kind === selection.kind && l.id === selection.id);
  const opening = selection?.kind === 'opening' && layout.op.find((o) => o.i === selection.id);
  const toggle = (target) => commit(setLine(stored, use, target, !target.counted));
  const select = (next) => {
    if (tool !== 'toggle') {
      setSelection(next);
      return;
    }
    const target = next && result.lines.find((l) => l.kind === next.kind && l.id === next.id);
    if (target) toggle(target);
  };
  const remove = () => {
    if (opening) commit(removeOpening(stored, opening.i), null);
    else if (line) commit(line.kind === 'wall' ? removeWall(stored, line.id) : removeBoundary(stored, line.id), null);
  };
  const hints = {
    select: 'Ketuk jalur untuk melihat panjangnya. Seret dinding untuk menggeser.',
    toggle: `Ketuk jalur untuk menghitung atau melewatinya. Jalur ${info.name} yang dihitung berwarna.`,
    room: 'Seret dari satu sudut ruang ke sudut seberangnya.',
    wall: 'Ketuk tiap ujung dinding, lalu tekan Selesai.',
    bound: use === 'balok' ? 'Ketuk tiap ujung balok yang tidak berada di atas dinding, lalu tekan Selesai.' : 'Ketuk tiap ujung jalur, misalnya tepi teras, lalu tekan Selesai. Dihitung untuk pondasi dan sloof; bila menutup area, areanya juga terbaca di Lantai dan Plafon.',
  };

  return (
    <PlanFrame
      data-line-plan={use}
      doc={doc}
      tools={TOOLS}
      intro={`${info.intro} Denahnya sama dengan kalkulator lain.`}
      hint={hints[tool] || hints.select}
      label={`Bidang denah ${info.name}`}
      empty={['Belum ada dinding di denah', `Ambil dinding dari DXF atau gambar ruangnya; jalur ${info.name} mengikuti dindingnya.`]}
      view={{ use, lines: result.lines, band }}
      onSelect={select}
      onDelete={line || opening ? remove : null}
    >
      {line && (
        <div data-line-selection className="space-y-3">
          <h3 className="text-sm font-bold text-paper-900">{line.kind === 'wall' ? use === 'balok' ? 'Balok di atas dinding' : 'Jalur di bawah dinding' : 'Jalur tanpa dinding'}</h3>
          <label className="flex min-h-[44px] items-center gap-2 text-paper-800 sm:min-h-0">
            <input type="checkbox" checked={line.counted} onChange={() => toggle(line)} className="h-4 w-4 accent-blueprint-600" />
            Hitung {info.name} di jalur ini
          </label>
          <p className="text-paper-700">Panjang as {metres(line.axis)}{line.counted && `, terhitung ${metres(line.length)}`}.</p>
        </div>
      )}
      {(line || opening) && <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus {opening ? 'bukaan' : line.kind === 'wall' ? 'dinding' : 'jalur'}</button>}

      {result.stacked.length > 0 && (
        <p data-line-warning className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
          {result.stacked.length} jalur bertumpuk dengan jalur lain sehingga terhitung dua kali. <button type="button" onClick={() => { doc.setTool('select'); setSelection(result.stacked[0]); }} className="font-bold underline">Tunjukkan</button>
        </p>
      )}

      <div className="space-y-3">
        <h3 className="text-sm font-bold text-paper-900">Panjang {info.name}{units > 1 ? ' per unit' : ''}</h3>
        <dl className="space-y-1.5 rounded-xl border border-paper-300 p-3 text-paper-800">
          <div className="flex justify-between gap-3"><dt>Panjang as</dt><dd>{metres(result.axis)}</dd></div>
          {result.axis - result.length > 0.004 && <div className="flex justify-between gap-3"><dt>Potongan pertemuan</dt><dd>− {metres(result.axis - result.length)}</dd></div>}
          <div className="flex items-baseline justify-between gap-3 border-t border-paper-300 pt-1.5 font-bold text-paper-900"><dt>{result.count} jalur</dt><dd data-line-total className="text-base">{metres(result.length)}</dd></div>
        </dl>
        <p className="text-paper-700">{axisOnly ? 'Tulangan memakai panjang as tiap jalur.' : top + bottom > 0 ? `Jalur sekat dihitung sampai sisi ${info.name} yang ditumpunya, supaya volumenya tidak dobel.` : `Isi lebar ${info.name} supaya pertemuan jalur dipotong selebar itu.`}</p>
        <UnitsNote units={units} />
        {result.lines.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => commit(setLines(stored, use, (l) => l.kind === 'wall' || l.counted))} className={toolButton(false)}>Hitung semua dinding</button>
            <button type="button" onClick={() => commit(setLines(stored, use, (l) => (l.kind === 'wall' ? !l.counted : l.counted)))} className={toolButton(false)}>Balik pilihan</button>
          </div>
        )}
        {result.skipped > 0 && <p className="text-paper-700">{result.skipped} dinding dilewati.</p>}
        {result.bare > 0 && <p className="text-paper-700">{result.bare} dinding tidak dihitung di Kalkulator Dinding tetapi masih dihitung di sini. Lewati bila memang tidak memakai {info.name}.</p>}
      </div>
    </PlanFrame>
  );
}
