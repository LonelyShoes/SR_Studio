import { useBoQ } from '../context/BoQContext';
import { CALCULATORS, traceLabelKey } from '../utils/calcTrace';
import { resolveWorkItems, workKey } from '../utils/calc/workItems';
import { usePersistentState } from './usePersistentCalculatorState';

const byLabel = (entry) => traceLabelKey(entry.label || entry.uraian);

/**
 * Pilihan "kirim sebagai" item pekerjaan (AHSP) atau bahan. Bawaan: pekerjaan.
 * @param {{ specs: object[], extras?: object[], bahan: object[], price: ReturnType<typeof import('./useProjectCatalog').useProjectCatalog> }} input
 *   specs = pekerjaan ber-AHSP, extras = bahan yang belum punya tabel AHSP, bahan = kiriman mode bahan.
 */
export function useWorkItems({ specs, extras: allExtras = [], bahan, price }) {
  const extras = allExtras.filter((item) => item.jumlah > 0);
  const { state, activeTab } = useBoQ();
  const [mode, setMode] = usePersistentState('sr_calc_kirim_sebagai', 'pekerjaan');
  const [skipped, setSkipped] = usePersistentState('sr_calc_kirim_lewati', {});

  const work = price.loading ? [] : resolveWorkItems(specs, price.catalog);
  // Tanpa satu pun pekerjaan ber-AHSP, kiriman tetap berupa bahan.
  const active = mode === 'pekerjaan' && work.length > 0;
  const rows = active ? [...work, ...extras].map((item) => ({ item, key: workKey(item), checked: !skipped[workKey(item)] })) : [];

  // Kiriman lama dengan mode lain untuk kalkulator yang sama akan terhitung dua kali di RAB.
  const sources = new Set(work.map((item) => (item.source.includes('(') ? item.source : item.source.split(' ').slice(0, 2).join(' '))));
  const extraLabels = new Set(extras.map(byLabel));
  const workLabels = new Set(work.map(byLabel));
  const prefix = CALCULATORS[activeTab] ? activeTab : null;
  const clashes = work.length === 0
    ? []
    : (state.categories || []).flatMap((cat) => cat.items || []).filter((item) => {
        if (!(item.volume > 0) || !item.trace || !Object.keys(item.trace).some((id) => state.traces?.[id]?.calc === prefix)) return false;
        return active
          ? !item.ahsp && [...sources].some((source) => String(item.source || '').startsWith(source)) && !extraLabels.has(byLabel(item)) && !workLabels.has(byLabel(item))
          : Boolean(item.ahsp) && workLabels.has(byLabel(item));
      });

  return {
    available: work.length > 0,
    active,
    mode,
    setMode,
    rows,
    clashes,
    toggle: (key) => setSkipped((prev) => ({ ...prev, [key]: !prev[key] })),
    items: active ? rows.filter((row) => row.checked).map((row) => row.item) : bahan,
  };
}
