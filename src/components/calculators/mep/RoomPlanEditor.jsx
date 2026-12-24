import React, { useMemo } from 'react';
import { Minus, MousePointer2, Square, Trash2 } from 'lucide-react';
import { formatNumber } from '../../../utils/formatters';
import { findRooms, netRoom, removeBoundary, roomTotals, updateRoomTag } from '../../../utils/calc/planRooms';
import { removeOpening, removeWall } from '../../../utils/calc/planWalls';
import { PlanFrame, UnitsNote } from './PlanFrame';
import { useFloor } from './PlanFloors';
import { Field, field, metres, toolButton } from './planUi';
import { usePlanDoc } from './usePlanDoc';

const area = (value) => `${formatNumber(value, 2)} m²`;
const USES = {
  floor: { name: 'lantai', skip: 'nf', edge: 'Plint', edgeKey: 'plint', intro: 'Luas lantai diukur di antara muka dinding. Plint mengikuti keliling ruang, dikurangi lebar pintu.' },
  slab: { name: 'pelat', skip: 'np', edge: 'Keliling', edgeKey: 'perimeter', intro: 'Pelat yang dipijak di lantai ini, diukur di antara muka dinding karena tepinya sudah termasuk balok. Hilangkan centang void dan lubang tangga.' },
  dak: { name: 'dak', skip: 'nd', edge: 'Keliling', edgeKey: 'perimeter', intro: 'Dak beton di atas lantai teratas, diukur di antara muka dinding karena tepinya sudah termasuk ring balok. Hilangkan centang ruang yang diatapi genteng atau metal.' },
  ceiling: { name: 'plafon', skip: 'nc', edge: 'Lis', edgeKey: 'perimeter', intro: 'Luas plafon diukur di antara muka dinding. Lis mengikuti keliling ruang.' },
};
const TOOLS = [
  ['select', 'Pilih', MousePointer2],
  ['room', 'Ruang', Square, true],
  ['wall', 'Dinding', Minus, true],
  ['bound', 'Garis batas', Minus, true],
];
const HINTS = {
  select: 'Ketuk ruang untuk mengubah nama atau mengecualikannya. Seret area kosong untuk menggeser denah.',
  room: 'Seret dari satu sudut ruang ke sudut seberangnya.',
  wall: 'Ketuk tiap ujung dinding, lalu tekan Selesai.',
  bound: 'Ketuk dari dinding ke dinding untuk menutup teras atau memisahkan ruang tanpa sekat, lalu tekan Selesai.',
};

/** Denah ruang untuk lantai (`use="floor"`) dan plafon (`use="ceiling"`): ruang dicari dari dinding di denah bersama. */
export function RoomPlanEditor({ value, onChange, use, units = 1 }) {
  const doc = usePlanDoc({ value, onChange });
  const { stored, layout, commit, tool, selection, setSelection } = doc;
  const info = USES[use];
  const under = useFloor().below?.layout;
  const rooms = useMemo(() => findRooms(layout, under).map((room) => netRoom(room, use)), [layout, under, use]);
  const voids = (use === 'ceiling' || use === 'dak' ? layout.tg : under?.tg) || [];
  const totals = roomTotals(rooms, use);
  const isEmpty = layout.wl.length === 0;

  const room = selection?.kind === 'face' && rooms.find((r) => r.id === selection.id);
  const bound = selection?.kind === 'bound' && layout.bl.find((b) => b.i === selection.id);
  const wall = selection?.kind === 'wall' && layout.wl.find((w) => w.i === selection.id);
  const opening = selection?.kind === 'opening' && layout.op.find((o) => o.i === selection.id);
  const tag = (target, patch) => {
    const next = updateRoomTag(stored, target, patch);
    commit(next, selection?.kind === 'face' && selection.id === target.id ? { kind: 'face', id: next.rm.at(-1).i } : undefined);
  };
  const remove = () => {
    if (bound) commit(removeBoundary(stored, bound.i), null);
    else if (wall) commit(removeWall(stored, wall.i), null);
    else if (opening) commit(removeOpening(stored, opening.i), null);
  };
  const removable = bound ? 'garis batas' : wall ? 'dinding' : opening ? 'bukaan' : null;

  return (
    <PlanFrame
      data-room-plan={use}
      doc={doc}
      tools={TOOLS}
      intro={`${info.intro} Denahnya sama dengan kalkulator lain.`}
      hint={HINTS[tool] || HINTS.select}
      label="Bidang denah ruang"
      empty={['Belum ada ruang di denah', 'Ambil dinding dan nama ruang dari DXF, atau gambar ruangnya sendiri.']}
      view={{ rooms, use, voids }}
      onSelect={setSelection}
      onDelete={removable ? remove : null}
    >
      {room && (
        <div data-room-selection className="space-y-3">
          <Field label="Nama ruang"><input value={room.tag?.n ?? room.n} onChange={(e) => tag(room, { n: e.target.value })} className={field} /></Field>
          <label className="flex min-h-[44px] items-center gap-2 text-paper-800 sm:min-h-0">
            <input type="checkbox" checked={room.wet} onChange={(e) => tag(room, { b: e.target.checked ? 1 : undefined })} className="h-4 w-4 accent-blueprint-600" />
            {use === 'slab' || use === 'dak' ? 'Area basah' : 'Area basah (tanpa plint)'}
          </label>
          <p className="text-paper-700">{area(room.area)}, keliling dinding {metres(room.perimeter)}{room.doors > 0 && `, pintu ${metres(room.doors)}`}.</p>
        </div>
      )}
      {removable && <button type="button" onClick={remove} className={toolButton(false)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus {removable}</button>}

      <div className="space-y-3">
        <h3 className="text-sm font-bold text-paper-900">Luas {info.name}{units > 1 ? ' per unit' : ''}</h3>
        <dl className="space-y-1.5 rounded-xl border border-paper-300 p-3 text-paper-800">
          <div className="flex justify-between gap-3"><dt>{info.edge}</dt><dd data-room-edge>{metres(totals[info.edgeKey])}</dd></div>
          {totals.wet > 0 && <div className="flex justify-between gap-3"><dt>Termasuk area basah</dt><dd>{area(totals.wet)}</dd></div>}
          <div className="flex items-baseline justify-between gap-3 border-t border-paper-300 pt-1.5 font-bold text-paper-900"><dt>{totals.count} ruang</dt><dd data-room-total className="text-base">{area(totals.area)}</dd></div>
        </dl>
        <UnitsNote units={units} />
      </div>

      {rooms.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-paper-900">Ruang yang dihitung</h3>
          <ul data-room-list className="mt-2 divide-y divide-paper-200 rounded-xl border border-paper-300">
            {rooms.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-3">
                <label className="flex h-11 items-center pr-1 sm:h-9"><input type="checkbox" aria-label={`Hitung ${r.n}`} checked={r[use]} onChange={(e) => tag(r, { [info.skip]: e.target.checked ? undefined : 1 })} className="h-4 w-4 accent-blueprint-600" /></label>
                <button type="button" onClick={() => setSelection({ kind: 'face', id: r.id })} className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left text-paper-900 hover:underline sm:min-h-[36px]">
                  <span className="truncate font-bold">{r.n}</span>
                  <span className={`shrink-0 ${r[use] ? '' : 'text-paper-600 line-through'}`}>{area(r.area)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {voids.length > 0 && <p data-room-voids className="text-paper-700">Luas sudah dikurangi {voids.length} lubang tangga.</p>}
      {!isEmpty && <p className="text-paper-700">{rooms.length === 0 ? 'Belum ada ruang tertutup. ' : ''}Teras dan ruang tanpa sekat baru terbaca setelah sisi terbukanya ditutup dengan Garis batas.</p>}
    </PlanFrame>
  );
}
