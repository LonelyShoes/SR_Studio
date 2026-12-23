import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { calculatorStore } from '../../hooks/usePersistentCalculatorState';
import { useProjectCatalog } from '../../hooks/useProjectCatalog';
import { isPriceKey } from '../../utils/calc/listPrice';
import { CALCULATORS } from '../../utils/calcTrace';

/** Asal harga bahan di kalkulator yang terbuka + tombol melepas harga yang diketik sendiri. */
export function PriceSourceNote() {
  const { activeTab } = useBoQ();
  const { name, loading, error } = useProjectCatalog();
  const [, refresh] = useState(0);
  useEffect(() => calculatorStore.onChange(() => refresh((n) => n + 1)), []);

  const prefixes = CALCULATORS[activeTab]?.prefixes;
  if (!prefixes) return null;
  const snapshot = calculatorStore.snapshot();
  const typed = Object.keys(snapshot).filter((key) => isPriceKey(key) && prefixes.some((prefix) => key.startsWith(prefix)) && snapshot[key] !== '""');

  return (
    <p className="mt-2 max-w-3xl text-xs leading-relaxed text-slate-300 sm:pl-9" data-price-source>
      {loading ? 'Memuat daftar harga proyek…' : error ? 'Daftar harga proyek gagal dimuat, sementara memakai daftar bawaan.' : <>Harga mengikuti daftar harga <b className="text-white">{name}</b> selama tidak Anda ubah.</>}
      {typed.length > 0 && (
        <button
          type="button"
          onClick={() => typed.forEach((key) => calculatorStore.set(key, undefined))}
          className="ml-2 inline-flex items-center gap-1 font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-200"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          Pakai daftar harga untuk {typed.length} harga yang diketik
        </button>
      )}
    </p>
  );
}
