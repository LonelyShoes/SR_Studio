import React, { useMemo } from 'react';
import { ArrowUpDown, Copy, Minus, MousePointer2, RotateCw, Square, Trash2 } from 'lucide-react';
import { formatNumber } from '../../../utils/formatters';
import { SLAB } from '../../../utils/calc/planFloors';
import { MIN_GOING, removeStair, stairSize, updateStair } from '../../../utils/calc/planStairs';
import { removeOpening, removeWall } from '../../../utils/calc/planWalls';
import { DecimalInput } from '../../common/DecimalInput';
import { PlanFrame, UnitsNote } from './PlanFrame';
import { useFloor } from './PlanFloors';
import { Field, SourceSwitch, field, metres, toolButton } from './planUi';
import { usePlanDoc } from './usePlanDoc';

const TOOLS = [
  ['select', 'Pilih', MousePointer2],
  ['stair', 'Tangga', ArrowUpDown, true],
  ['room', 'Ruang', Square, true],
  ['wall', 'Dinding', Minus, true],
];
const HINTS = {
  select: 'Ketuk tangga untuk mengubahnya. Seret untuk menggeser.',
  stair: 'Seret kotak selebar dan sepanjang tangganya. Sisi yang dekat dinding menempel ke muka dinding.',
  room: 'Seret dari satu sudut ruang ke sudut seberangnya.',
  wall: 'Ketuk tiap ujung dinding, lalu tekan Selesai.',
};
const cmText = (value) => `${formatNumber(value * 100, 1)} cm`;
const VIEW = { stairs: true };

/** Denah tangga satu lantai: kotak tangga naik ke lantai di atasnya dan menjadi lubang pelatnya. */
export function StairPlanEditor({ value, onChange, units = 1 }) {
  const doc = usePlanDoc({ value, onChange });
  const { stored, layout, commit, tool, selection, setSelection } = doc;
  const { no, below, above } = useFloor();
  const height = layout.wh + SLAB;
  const sizes = useMemo(() => layout.tg.map((stair) => ({ stair, ...stairSize(stair, height) })), [layout.tg, height]);

  const picked = selection?.kind === 'stair' && sizes.find(({ stair }) => stair.i === selection.id);
  const wall = selection?.kind === 'wall' && layout.wl.some((w) => w.i === selection.id);
  const opening = selection?.kind === 'opening' && layout.op.some((o) => o.i === selection.id);
  const remove = () => commit((picked ? removeStair : wall ? removeWall : removeOpening)(stored, selection.id), null);
  const removable = picked ? 'tangga' : wall ? 'dinding' : opening ? 'bukaan' : null;
  const patch = (next) => commit(updateStair(stored, picked.stair.i, next));
  const canCopy = layout.tg.length === 0 && below?.layout.tg.length > 0;

  return (
    <PlanFrame
      data-stair-plan
      doc={doc}
      tools={TOOLS}
      intro="Tangga naik dari lantai ini ke lantai di atasnya. Kotaknya otomatis menjadi lubang di pelat dan lantai atas, serta di plafon lantai ini."
      hint={HINTS[tool] || HINTS.select}
      label="Bidang denah tangga"
      empty={['Belum ada denah', 'Ambil dinding dari DXF atau gambar ruangnya, lalu seret kotak tangganya.']}
      view={VIEW}
      onSelect={setSelection}
      onDelete={removable ? remove : null}
    >
      {picked && (
        <div data-stair-selection className="space-y-3">
          <SourceSwitch label="Bentuk tangga" value={picked.stair.u ? 'u' : 'lurus'} onChange={(id) => patch({ u: id === 'u' ? 1 : undefined })} options={[['lurus', 'Lurus'], ['u', 'U dengan bordes']]} />
          <div className="grid grid-cols-2 gap-2">
            {[['w', 'Mendatar (m)'], ['d', 'Tegak (m)']].map(([key, label]) => (
              <Field key={key} label={label}><DecimalInput aria-label={`Ukuran tangga ${label}`} min={0.6} value={picked.stair[key]} maxDigits={2} onValue={(v) => patch({ [key]: v })} className={field} /></Field>
            ))}
          </div>
          <button type="button" onClick={() => patch({ r: (picked.stair.r + 1) % 4 })} className={toolButton(false)}><RotateCw className="h-4 w-4" aria-hidden="true" /> Putar arah naik</button>
          <dl className="space-y-1.5 rounded-xl border border-paper-300 p-3 text-paper-800">
            <div className="flex justify-between gap-3"><dt>Tinggi naik</dt><dd data-stair-height>{metres(picked.height)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Lebar lajur</dt><dd>{metres(picked.width)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Tanjakan</dt><dd data-stair-steps>{picked.steps} × {cmText(picked.rise)}</dd></div>
            <div className="flex justify-between gap-3"><dt>Pijakan</dt><dd>{cmText(picked.going)}</dd></div>
          </dl>
        </div>
      )}
      {removable && <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus {removable}</button>}

      <div className="space-y-3">
        <h3 className="text-sm font-bold text-paper-900">Tangga di lantai ini{units > 1 ? ' per unit' : ''}</h3>
        {sizes.length === 0 ? <p className="text-paper-700">Belum ada tangga. Pilih alat Tangga, lalu seret kotaknya di denah.</p> : (
          <ul data-stair-list className="divide-y divide-paper-200 rounded-xl border border-paper-300">
            {sizes.map(({ stair, steps, width, going, needed }) => (
              <li key={stair.i} className="p-3">
                <button type="button" onClick={() => setSelection({ kind: 'stair', id: stair.i })} className="min-h-[44px] w-full text-left text-paper-900 hover:underline sm:min-h-0"><b>Tangga {stair.u ? 'U' : 'lurus'}</b>, lebar {metres(width)}, {steps} tanjakan</button>
                {going < MIN_GOING - 0.001 && <p data-stair-steep className="mt-1 text-amber-900">Pijakan hanya {cmText(going)}. Supaya minimal 25 cm, panjangnya perlu {metres(needed)}.</p>}
              </li>
            ))}
          </ul>
        )}
        {canCopy && <button type="button" onClick={() => commit({ ...stored, tg: below.layout.tg }, null)} className={toolButton(false)}><Copy className="h-4 w-4" aria-hidden="true" /> Salin tangga {below.name}</button>}
        {sizes.length > 0 && !above && <p className="text-paper-700">Belum ada Lantai {no + 1}. Tangga ini dihitung sebagai tangga ke dak atap.</p>}
        <p className="text-paper-700">Tinggi naik = tinggi dinding + pelat {formatNumber(SLAB * 100, 0)} cm. Tangga dari DXF belum terbaca otomatis; gambar kotaknya mengikuti garis CAD.</p>
        <UnitsNote units={units} />
      </div>
    </PlanFrame>
  );
}
