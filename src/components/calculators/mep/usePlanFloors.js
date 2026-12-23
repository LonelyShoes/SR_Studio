import { useCallback, useMemo } from 'react';
import { usePersistentState } from '../../../hooks/usePersistentCalculatorState';
import { GROUND, addFloor, buildFloors, removeFloor, updateFloor } from '../../../utils/calc/planFloors';

/**
 * Denah semua lantai untuk satu kalkulator. `key`: awalan kunci kalkulator (mis. 'sr_calc_wall'); pilihan lantai yang
 * dihitung disimpan per pemakaian di `<key>_lantai` = { pemakaian: [id lantai yang dilewati] }.
 */
export function usePlanFloors(key) {
  const [ground, setGround] = usePersistentState('sr_calc_mep_layout', null);
  const [upper, setUpper] = usePersistentState('sr_calc_mep_floors', null);
  const [activeId, setActive] = usePersistentState('sr_calc_mep_lantai_aktif', GROUND);
  const [skipped, setSkipped] = usePersistentState(`${key}_lantai`, null);
  const floors = useMemo(() => buildFloors(ground, upper), [ground, upper]);

  const change = useCallback((id, next) => (id === GROUND ? setGround(next) : setUpper((prev) => updateFloor(prev, id, next))), [setGround, setUpper]);
  const isCounted = useCallback((use, id) => !skipped?.[use]?.includes(id), [skipped]);
  const counted = useCallback((use, from = 1) => floors.filter((f) => f.no >= from && isCounted(use, f.id)), [floors, isCounted]);
  const setCounted = (use, id, on) => setSkipped((prev) => ({ ...prev, [use]: [...(prev?.[use] || []).filter((item) => item !== id), ...(on ? [] : [id])] }));
  const add = () => {
    const id = `f${Date.now().toString(36)}`;
    setUpper(addFloor(floors, id));
    setActive(id);
  };
  const remove = (id) => {
    setUpper((prev) => removeFloor(prev, id));
    setActive(GROUND);
  };
  return { floors, ground: floors[0], activeId, setActive, change, isCounted, counted, setCounted, add, remove };
}
