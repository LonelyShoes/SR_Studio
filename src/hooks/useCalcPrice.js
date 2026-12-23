import { useState } from 'react';
import { listPrice } from '../utils/calc/listPrice';
import { usePersistentState } from './usePersistentCalculatorState';

/**
 * Isian harga kalkulator: angka yang diketik pengguna, atau (bila kosong) harga dari daftar harga proyek, atau `fallback`.
 * Mengosongkan isian mengembalikannya ke daftar harga begitu kursor keluar dari kolom.
 * @param {string} key kunci isian (sr_calc_*)
 * @param {object} catalog katalog dari useProjectCatalog()
 * @param {[string, string, number?] | null} resource lihat listPrice()
 * @param {string} fallback harga bila tidak ada di daftar
 */
export function useCalcPrice(key, catalog, resource, fallback = '') {
  const [typed, setTyped] = usePersistentState(key, '');
  const [clearing, setClearing] = useState(false);
  const setPrice = (value) => {
    setTyped(value);
    if (value !== '') {
      setClearing(false);
      return;
    }
    const input = document.activeElement;
    if (input?.tagName !== 'INPUT') return;
    setClearing(true);
    input.addEventListener('blur', () => setClearing(false), { once: true });
  };
  const price = typed !== '' && typed !== null ? typed : clearing ? '' : listPrice(catalog, resource) || fallback;
  return [price, setPrice];
}
