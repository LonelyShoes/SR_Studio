import { createContext, useContext } from 'react';

/**
 * Hitung ulang kalkulator di latar (PlanSyncModal): kalkulator yang sama dirender tersembunyi dengan isian terpisah.
 * Nilai: `{ store, report(items) }`; null di halaman biasa. `store` menggantikan isian proyek, `report` menerima item yang
 * akan dikirim. Bagian yang hanya tampilan (denah, pratinjau 3D, bilah hasil) tidak dirender.
 */
export const CalcReplayContext = createContext(null);
export const useCalcReplay = () => useContext(CalcReplayContext);
