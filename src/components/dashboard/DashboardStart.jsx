import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';

const primary = 'px-4 py-2 rounded-xl bg-blueprint-600 hover:bg-blueprint-700 text-white text-xs font-bold';
const secondary = 'px-4 py-2 rounded-xl border border-paper-300 bg-white hover:bg-paper-100 text-paper-900 text-xs font-semibold';

/** Isi Dashboard selama RAB belum punya volume: langkah awal, bukan deretan angka nol. */
export function DashboardStart() {
  const { state, library, setActiveTab, isTabLockedForClient } = useBoQ();
  const openLibrary = library.length > 0 && (
    <button type="button" onClick={() => setActiveTab('library')} className={secondary}>
      Buka proyek dari Library ({library.length})
    </button>
  );

  if (isTabLockedForClient('boq')) {
    return (
      <section className="rounded-3xl bg-white border border-paper-300 p-6 shadow-sm space-y-3">
        <h2 className="text-lg font-heading font-bold text-paper-900">RAB ini belum berisi volume</h2>
        <p className="text-sm text-paper-700">Ringkasan biaya muncul di sini setelah Editor mengisi volume pekerjaan.</p>
        {openLibrary}
      </section>
    );
  }

  const steps = [
    {
      title: 'Isi data proyek',
      text: 'Nama proyek, klien, dan lokasi. Data ini tercetak di surat penawaran.',
      done: Boolean(state.project.name),
      actions: <button type="button" onClick={() => setActiveTab('boq')} className={state.project.name ? secondary : primary}>Isi data proyek</button>,
    },
    {
      title: 'Isi volume pekerjaan',
      text: 'Ketik langsung di RAB, hitung dengan kalkulator, atau impor berkas Excel dari halaman RAB.',
      actions: (
        <>
          <button type="button" onClick={() => setActiveTab('boq')} className={state.project.name ? primary : secondary}>Buka RAB</button>
          <button type="button" onClick={() => setActiveTab('foundation')} className={secondary}>Hitung pondasi dulu</button>
        </>
      ),
    },
    {
      title: 'Periksa lalu cetak penawaran',
      text: 'Setelah volume terisi, halaman ini menampilkan total, porsi tiap divisi, dan item termahal.',
    },
  ];

  return (
    <section className="rounded-3xl bg-white border border-paper-300 p-5 sm:p-6 shadow-sm" aria-labelledby="langkah-awal">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="langkah-awal" className="text-lg font-heading font-bold text-paper-900">Mulai menyusun RAB</h2>
        {openLibrary}
      </div>
      <ol className="mt-4 divide-y divide-paper-200">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-3 py-4">
            {step.done ? (
              <CheckCircle2 className="w-7 h-7 shrink-0 text-emerald-600" aria-label="Selesai" />
            ) : (
              <span className="w-7 h-7 shrink-0 rounded-full bg-paper-900 text-white text-sm font-bold flex items-center justify-center">{index + 1}</span>
            )}
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-paper-900">{step.title}</h3>
              <p className="mt-0.5 text-sm text-paper-700">{step.text}</p>
              {step.actions && <div className="mt-3 flex flex-wrap gap-2">{step.actions}</div>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
