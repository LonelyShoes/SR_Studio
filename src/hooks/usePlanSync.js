import { useMemo } from 'react';
import { PLAN_KEYS } from '../utils/calcTrace';
import { IGNORE_KEY, staleTraces } from '../utils/calc/planSync';
import { useCalculatorValues } from './usePersistentCalculatorState';

const KEYS = [...PLAN_KEYS, IGNORE_KEY];

/** Kiriman kalkulator yang ukurannya dari denah dan sudah tidak cocok lagi dengan denah sekarang, serta jumlah itemnya. */
export function usePlanSync(state) {
  const values = useCalculatorValues(KEYS);
  const items = useMemo(() => (state?.categories || []).flatMap((cat) => cat.items || []).filter((item) => item.trace), [state?.categories]);
  // Volume dan harga yang diketik tidak mengubah hasilnya, jadi hanya id kirimannya yang dipantau.
  const used = items.map((item) => Object.keys(item.trace).join()).join('|');
  const traces = state?.traces;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stale = useMemo(() => staleTraces({ categories: [{ items }], traces }, values), [used, traces, values]);
  const ids = useMemo(() => new Set(stale.map((entry) => entry.id)), [stale]);
  const isStale = (item) => ids.size > 0 && Object.keys(item?.trace || {}).some((id) => ids.has(id));
  return { stale, values, isStale, count: ids.size ? items.filter(isStale).length : 0 };
}
