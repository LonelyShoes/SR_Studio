import React, { useMemo } from 'react';
import { CheckSquare, Minus, MousePointer2, Plus, Square, SquareDot, Trash2 } from 'lucide-react';
import { formatNumber } from '../../../utils/formatters';
import { cm, newId } from '../../../utils/calc/mepLayout';
import { addColumn, addColumnsAtJunctions, columnResult, countColumns, removeColumn, updateColumns } from '../../../utils/calc/planColumns';
import { removeOpening, removeWall, snapWallPoint } from '../../../utils/calc/planWalls';
import { DecimalInput } from '../../common/DecimalInput';
import { PlanFrame, UnitsNote } from './PlanFrame';
import { Field, field, toolButton } from './planUi';
import { usePlanDoc } from './usePlanDoc';

const USES = {
  kolom: { name: 'kolom', intro: 'Kolom diambil dari gambar CAD atau ditaruh di denah.' },
  footplat: { name: 'footplat', intro: 'Satu footplat di bawah tiap kolom yang dihitung.' },
};
const TOOLS = [
  ['select', 'Pilih', MousePointer2],
  ['toggle', 'Hitung / lewati', CheckSquare],
  ['column', 'Kolom', SquareDot, true],
  ['room', 'Ruang', Square, true],
  ['wall', 'Dinding', Minus, true],
];
const HINTS = {
  select: 'Ketuk kolom untuk melihat atau menggesernya.',
  toggle: 'Ketuk kolom untuk menghitung atau melewatinya. Kolom yang dihitung berwarna.',
  column: 'Ketuk tempat kolom. Titiknya menempel ke ujung atau garis dinding yang dekat.',
  room: 'Seret dari satu sudut ruang ke sudut seberangnya.',
  wall: 'Ketuk tiap ujung dinding, lalu tekan Selesai.',
};
const size = ({ w, d }) => `${formatNumber(w * 100, 0)} × ${formatNumber(d * 100, 0)} cm`;

/** Denah kolom (`use="kolom"`: cor & tulangan) atau footplat (`use="footplat"`, `band` = ukuran pelatnya dalam meter). */
export function ColumnPlanEditor({ value, onChange, use, band, units = 1 }) {
  const doc = usePlanDoc({ value, onChange });
  const { stored, layout, commit, tool, selection, setSelection } = doc;
  const info = USES[use];
  const result = useMemo(() => columnResult(layout, use), [layout, use]);

  const column = selection?.kind === 'column' && result.columns.find((c) => c.i === selection.id);
  const wall = selection?.kind === 'wall' && layout.wl.find((w) => w.i === selection.id);
  const opening = selection?.kind === 'opening' && layout.op.find((o) => o.i === selection.id);
  const toggle = (c) => commit(countColumns(stored, use, [c.i], !c.counted));
  const select = (next) => {
    if (tool !== 'toggle') {
      setSelection(next);
      return;
    }
    const target = next?.kind === 'column' && result.columns.find((c) => c.i === next.id);
    if (target) toggle(target);
  };
  const place = (x, y) => {
    const id = newId('k');
    const next = addColumn(stored, ...snapWallPoint(stored, x, y, null, 0.3), id);
    if (next !== stored) commit(next, { kind: 'column', id });
    else doc.showToast('Di titik itu sudah ada kolom.', 'warning');
  };
  const atJunctions = () => {
    const next = addColumnsAtJunctions(stored);
    if (next === stored) doc.showToast('Semua sudut dan pertemuan dinding sudah berkolom.', 'success');
    else commit(next);
  };
  const remove = () => {
    if (column) commit(removeColumn(stored, column.i), null);
    else if (wall) commit(removeWall(stored, wall.i), null);
    else if (opening) commit(removeOpening(stored, opening.i), null);
  };
  const removable = column ? 'kolom' : wall ? 'dinding' : opening ? 'bukaan' : null;
  const sizeInputs = (target, ids) => (
    <div className="grid grid-cols-2 gap-2">
      {[['w', 'Lebar (cm)'], ['d', 'Tebal (cm)']].map(([key, label]) => (
        <Field key={key} label={label}><DecimalInput aria-label={`${label} kolom ${size(target)}`} min={5} value={cm(target[key] * 100)} maxDigits={1} onValue={(v) => commit(updateColumns(stored, ids, { [key]: v / 100, [key === 'w' ? 'd' : 'w']: target[key === 'w' ? 'd' : 'w'] }))} className={field} /></Field>
      ))}
    </div>
  );

  return (
    <PlanFrame
      data-column-plan={use}
      doc={doc}
      tools={TOOLS}
      intro={`${info.intro} Denahnya sama dengan kalkulator lain.`}
      hint={HINTS[tool] || HINTS.select}
      label={`Bidang denah ${info.name}`}
      empty={['Belum ada denah', 'Ambil dinding dan kolom dari DXF, atau gambar ruangnya lalu taruh kolomnya.']}
      view={{ use, columns: result.columns, band }}
      onSelect={select}
      onPlace={place}
      onDelete={removable ? remove : null}
    >
      {column && (
        <div data-column-selection className="space-y-3">
          <h3 className="text-sm font-bold text-paper-900">Kolom {size(column)}</h3>
          <label className="flex min-h-[44px] items-center gap-2 text-paper-800 sm:min-h-0">
            <input type="checkbox" checked={column.counted} onChange={() => toggle(column)} className="h-4 w-4 accent-blueprint-600" />
            {use === 'footplat' ? 'Pakai footplat di kolom ini' : 'Hitung kolom ini'}
          </label>
          {sizeInputs(column, [column.i])}
        </div>
      )}
      {removable && <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus {removable}</button>}

      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-3 rounded-xl border border-paper-300 p-3 font-bold text-paper-900">
          <h3 className="text-sm">Jumlah {info.name}{units > 1 ? ' per unit' : ''}</h3>
          <span data-column-total className="text-base">{result.count} titik</span>
        </div>
        <UnitsNote units={units} />
        {layout.wl.length > 0 && <button type="button" onClick={atJunctions} className={toolButton(false)}><Plus className="h-4 w-4" aria-hidden="true" /> Kolom di sudut dan pertemuan</button>}
      </div>

      {result.groups.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-paper-900">Ukuran kolom</h3>
          <ul data-column-groups className="mt-2 space-y-2">
            {result.groups.map((group) => (
              <li key={group.ids[0]} className="space-y-2 rounded-xl border border-paper-300 p-3">
                <label className="flex min-h-[44px] items-center gap-2 font-bold text-paper-900 sm:min-h-0">
                  <input type="checkbox" aria-label={`Hitung kolom ${size(group)}`} checked={group.count > 0} onChange={(e) => commit(countColumns(stored, use, group.ids, e.target.checked))} className="h-4 w-4 accent-blueprint-600" />
                  <span className="flex-1">{size(group)}</span>
                  <span className="font-normal text-paper-700">{group.count === group.ids.length ? `${group.count} titik` : `${group.count} dari ${group.ids.length} titik`}</span>
                </label>
                {sizeInputs(group, group.ids)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.total === 0 && layout.wl.length > 0 && <p className="text-paper-700">Belum ada kolom di denah ini. Impor lagi DXF-nya bila gambarnya punya layer kolom, atau taruh kolomnya di sini.</p>}
    </PlanFrame>
  );
}
