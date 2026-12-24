import React, { useMemo } from 'react';
import { Minus, MousePointer2, Square, Trash2 } from 'lucide-react';
import { formatNumber } from '../../../utils/formatters';
import { ridgeLines, roofPlan } from '../../../utils/calc/planRoof';
import { removeBoundary } from '../../../utils/calc/planRooms';
import { removeOpening, removeWall } from '../../../utils/calc/planWalls';
import { PlanFrame, UnitsNote } from './PlanFrame';
import { metres, toolButton } from './planUi';
import { usePlanDoc } from './usePlanDoc';

const TOOLS = [
  ['select', 'Pilih', MousePointer2],
  ['room', 'Ruang', Square, true],
  ['wall', 'Dinding', Minus, true],
  ['bound', 'Garis batas', Minus, true],
];
const HINTS = {
  select: 'Ketuk dinding untuk mengubahnya. Seret area kosong untuk menggeser denah.',
  room: 'Seret dari satu sudut ruang ke sudut seberangnya.',
  wall: 'Ketuk tiap ujung dinding, lalu tekan Selesai.',
  bound: 'Ketuk mengelilingi teras atau carport yang ikut diatapi, lalu tekan Selesai.',
};
const area = (value) => `${formatNumber(value, 2)} m²`;

/** Denah atap: garis luar bangunan, tritisan, dan nok. */
export function RoofPlanEditor({ value, onChange, type, across, overhang, units = 1 }) {
  const doc = usePlanDoc({ value, onChange });
  const { stored, layout, commit, tool, selection, setSelection } = doc;
  const found = useMemo(() => roofPlan(layout, across), [layout, across]);
  const roof = useMemo(() => (found ? { poly: found.poly, overhang, ridges: ridgeLines(found, type, overhang) } : { poly: [], overhang: 0, ridges: [] }), [found, type, overhang]);

  const picked = {
    bound: selection?.kind === 'bound' && layout.bl.some((b) => b.i === selection.id) && ['garis batas', removeBoundary],
    wall: selection?.kind === 'wall' && layout.wl.some((w) => w.i === selection.id) && ['dinding', removeWall],
    opening: selection?.kind === 'opening' && layout.op.some((o) => o.i === selection.id) && ['bukaan', removeOpening],
  }[selection?.kind];
  const remove = () => commit(picked[1](stored, selection.id), null);

  return (
    <PlanFrame
      data-roof-plan
      stacked
      doc={doc}
      tools={TOOLS}
      intro="Atap mengikuti sisi luar dinding, ditambah tritisan. Denahnya sama dengan kalkulator lain."
      hint={HINTS[tool] || HINTS.select}
      label="Bidang denah atap"
      empty={['Belum ada dinding di denah', 'Ambil dinding dari DXF atau gambar ruangnya; atap mengikuti sisi luarnya.']}
      view={{ roof }}
      onSelect={setSelection}
      onDelete={picked ? remove : null}
    >
      {picked && <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus {picked[0]}</button>}
      {found && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold text-paper-900">Bangunan yang diatapi{units > 1 ? ' per unit' : ''}</h3>
          <dl className="space-y-1.5 rounded-xl border border-paper-300 p-3 text-paper-800">
            <div className="flex justify-between gap-3"><dt>Sejajar nok</dt><dd data-roof-length>{metres(found.length)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Tegak lurus nok</dt><dd data-roof-width>{metres(found.width)}</dd></div>
            {found.notch > 0 && <div className="flex justify-between gap-3"><dt>Bagian tanpa bangunan</dt><dd>− {area(found.notch)}</dd></div>}
            <div className="flex items-baseline justify-between gap-3 border-t border-paper-300 pt-1.5 font-bold text-paper-900"><dt>Luas tanpa tritisan</dt><dd data-roof-area className="text-base">{area(found.area)}</dd></div>
          </dl>
          {found.notch > 0 && <p data-roof-shape className="text-paper-700">Bangunannya tidak persegi. Luas atap mengikuti bentuknya, tetapi nok, skematik, dan pratinjau 3D memakai persegi terluarnya. Isi nok secara manual bila atapnya bercabang.</p>}
          {found.others > 0 && <p className="text-paper-700">{found.others} bangunan terpisah tidak ikut dihitung. Hanya yang terbesar yang diatapi.</p>}
          <UnitsNote units={units} />
        </div>
      )}
      {!found && layout.wl.length > 0 && <p data-roof-open className="text-paper-700">Dindingnya belum menutup, jadi sisi luar bangunan belum terbaca. Sambungkan dinding atau tutup sisi terbuka dengan Garis batas.</p>}
      {found && <p className="text-paper-700">Teras yang ikut diatapi baru terbaca setelah sisi terbukanya ditutup dengan Garis batas.</p>}
    </PlanFrame>
  );
}
