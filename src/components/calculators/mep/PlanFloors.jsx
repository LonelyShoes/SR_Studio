import React, { Fragment, Suspense, createContext, lazy, useCallback, useContext, useMemo, useState } from 'react';
import { Layers, Plus, Printer, Trash2 } from 'lucide-react';
import { useBoQ } from '../../../context/BoQContext';
import { confirmDialog } from '../../../utils/confirm';
import { MAX_UPPER } from '../../../utils/calc/planFloors';
import { useCalcReplay } from '../../../hooks/calcReplay';
import { toolButton } from './planUi';

const PlanPrint = lazy(() => import('./PlanPrint'));

/** Lantai yang sedang disunting: nomor, denah di bawah dan di atasnya, dan lantai lain untuk tampilan 3D. */
const FloorContext = createContext({ no: 1, below: null, stack: undefined });
export const useFloor = () => useContext(FloorContext);

/**
 * Bilah lantai di atas editor denah: pilih, tambah, dan hapus lantai, serta centang lantai yang dihitung untuk `use`.
 * `amount(floor)` → teks jumlah per lantai. Tanpa `amount`: daftar centangnya
 * tidak ada. `pick` = { label, value, onChange }: satu lantai dipilih (sekaligus yang
 * disunting), bukan dijumlah. `from`: lantai terbawah yang berlaku. `groundOnly`: selalu Lantai 1 (pondasi, sloof).
 * `children({ value, onChange })` merender editornya; editor dibuat ulang saat berpindah lantai supaya Urungkan tidak tercampur.
 */
export function PlanFloors({ plan, use, amount, from = 1, groundOnly = false, pick, extra, children }) {
  const { showToast } = useBoQ();
  const { floors, change } = plan;
  const [printing, setPrinting] = useState(false);
  const own = groundOnly ? floors.slice(0, 1) : floors.filter((f) => f.no >= from);
  const active = own.find((f) => f.id === (pick ? pick.value : plan.activeId)) || own[0];
  const activeId = active?.id;
  const onChange = useCallback((next) => change(activeId, next), [change, activeId]);
  const context = useMemo(() => (active ? {
    no: active.no,
    below: floors[active.no - 2] || null,
    above: floors[active.no] || null,
    stack: floors.length > 1 ? floors.filter((f) => f !== active).map((f) => ({ layout: f.layout, z: f.z - active.z })) : undefined,
    ...extra,
  } : null), [active, floors, extra]);

  if (useCalcReplay()) return null;

  const add = () => {
    plan.add();
    showToast(`Lantai ${floors.length + 1} dibuat sebagai salinan Lantai ${floors.length}, tanpa instalasi MEP. Ubah dindingnya atau impor DXF lantai itu.`, 'success');
  };
  const remove = async () => {
    if (!(await confirmDialog({ title: `Hapus ${active.name}?`, message: 'Dinding, kolom, ruang, dan instalasi di lantai ini dihapus dari semua kalkulator. Tindakan ini tidak bisa diurungkan.', confirmLabel: 'Hapus lantai', danger: true }))) return;
    plan.remove(active.id);
  };

  return (
    <div className="space-y-3">
      {groundOnly ? floors.length > 1 && <p className="text-xs text-paper-700">Memakai denah Lantai 1.</p> : (
        <div data-plan-floors className="space-y-3 rounded-2xl border border-paper-300 bg-white p-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {own.length > 0 && !(pick && floors.length > 1) && (
              <div role="group" aria-label="Lantai yang disunting" className="flex flex-wrap gap-1.5">
                {own.map((f) => <button key={f.id} type="button" aria-pressed={f === active} onClick={() => plan.setActive(f.id)} className={toolButton(f === active)}><Layers className="h-4 w-4" aria-hidden="true" /> {f.name}</button>)}
              </div>
            )}
            {floors.length <= MAX_UPPER && <button type="button" onClick={add} className={toolButton(false)}><Plus className="h-4 w-4" aria-hidden="true" /> Tambah lantai</button>}
            <button type="button" aria-expanded={printing} onClick={() => setPrinting(!printing)} className={toolButton(printing)}><Printer className="h-4 w-4" aria-hidden="true" /> Cetak denah</button>
            {active?.no > 1 && <button type="button" onClick={remove} className={`${toolButton(false)} sm:ml-auto`}><Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus {active.name}</button>}
          </div>
          {floors.length > 1 && own.length > 0 && amount && (
            <ul className="flex flex-wrap gap-x-6 gap-y-1 border-t border-paper-300 pt-2">
              {own.map((f) => (
                <li key={f.id}>
                  <label className="flex min-h-[44px] items-center gap-2 text-paper-800 sm:min-h-[32px]">
                    {pick
                      ? <input type="radio" name={`lantai-${use}`} checked={pick.value === f.id} onChange={() => pick.onChange(f.id)} className="h-4 w-4 accent-blueprint-600" />
                      : <input type="checkbox" checked={plan.isCounted(use, f.id)} onChange={(e) => plan.setCounted(use, f.id, e.target.checked)} className="h-4 w-4 accent-blueprint-600" />}
                    {pick ? pick.label : 'Hitung'} {f.name} <b data-floor-amount={f.no} className="text-paper-900">{amount(f)}</b>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {printing && <Suspense fallback={<p className="text-paper-700">Memuat pilihan cetak…</p>}><PlanPrint floors={floors} /></Suspense>}
        </div>
      )}
      {active && <FloorContext.Provider value={context}><Fragment key={active.id}>{children({ value: active.raw, onChange })}</Fragment></FloorContext.Provider>}
    </div>
  );
}
