import { useEffect, useState } from 'react';
import { useBoQ } from '../context/BoQContext';
import { engine } from '../context/cloudStore';
import { hsdCatalog } from '../utils/ahsp';
import { BUILTIN_PRICE_LIST_ID, BUILTIN_PRICE_LIST_NAME, builtinPriceList, priceListCatalog } from '../utils/priceList';

const BUILTIN = Object.freeze({ id: BUILTIN_PRICE_LIST_ID, name: BUILTIN_PRICE_LIST_NAME, list: null, catalog: null, loading: false, error: '' });
let builtinList = null;
const builtin = () => (builtinList ||= builtinPriceList());

/**
 * Daftar harga proyek aktif (`list`) & katalog harga satuan dasarnya (untuk AHSP & Pemeriksa RAB). Daftar bawaan tersedia
 * seketika; daftar cloud dimuat sekali lalu di-cache engine. Bila gagal dimuat, katalog bawaan dipakai.
 */
export function useProjectCatalog() {
  const { state } = useBoQ();
  const listId = state.project?.priceList || BUILTIN_PRICE_LIST_ID;
  const [entry, setEntry] = useState(BUILTIN);

  useEffect(() => {
    if (listId === BUILTIN_PRICE_LIST_ID) {
      setEntry(BUILTIN);
      return undefined;
    }
    let cancelled = false;
    setEntry({ ...BUILTIN, id: listId, name: state.project?.priceListName || 'Daftar harga proyek', loading: true });
    engine
      .loadPriceList(listId)
      .then((list) => {
        if (!cancelled) setEntry({ id: listId, name: list.name, list, catalog: priceListCatalog(list), loading: false, error: '' });
      })
      .catch((error) => {
        if (!cancelled) setEntry({ ...BUILTIN, error: error?.message || String(error) });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listId]);

  return { ...entry, list: entry.list || (entry.loading ? null : builtin()), catalog: entry.catalog || hsdCatalog() };
}
