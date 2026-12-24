import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { useBoQ } from '../../../context/BoQContext';
import { useCompanyProfile } from '../../../hooks/useCompanyProfile';
import { DEFAULT_LOGO_URL } from '../../../utils/company';
import { fetchAsDataUrl, fileSafe, loadPdfLib } from '../../../utils/pdf/pdfBase';
import { PLAN_SHEETS, buildPlanPdf, sheetsOf } from '../../../utils/pdf/planPdf';
import { SourceSwitch, toolButton } from './planUi';

const today = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

/** Pilihan cetak denah semua lantai ke PDF berskala. */
export default function PlanPrint({ floors }) {
  const { state, showToast } = useBoQ();
  const { company } = useCompanyProfile();
  const [off, setOff] = useState([]);
  const [paper, setPaper] = useState('a4');
  const [busy, setBusy] = useState(false);
  const pages = Object.keys(PLAN_SHEETS).map((kind) => ({ kind, count: floors.filter((f) => sheetsOf(f).includes(kind)).length })).filter((p) => p.count > 0);
  const chosen = pages.filter((p) => !off.includes(p.kind));
  const total = chosen.reduce((sum, p) => sum + p.count, 0);

  const download = async () => {
    setBusy(true);
    try {
      const lib = await loadPdfLib();
      const logoData = company.logo || (await fetchAsDataUrl(DEFAULT_LOGO_URL).catch(() => null));
      const doc = buildPlanPdf(lib, { company, logoData, project: state.project, floors, kinds: chosen.map((p) => p.kind), paper, date: today() });
      doc.save(`Denah_${fileSafe(state.project.name)}.pdf`);
      showToast(`PDF denah ${total} lembar diunduh.`, 'success');
    } catch (error) {
      showToast(`Gagal membuat PDF: ${error?.message || error}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!pages.length) return <p className="border-t border-paper-300 pt-3 text-paper-700">Belum ada denah untuk dicetak. Impor DXF atau gambar dindingnya dulu.</p>;
  return (
    <div data-plan-print className="space-y-3 border-t border-paper-300 pt-3">
      <fieldset className="flex flex-wrap gap-x-6 gap-y-1">
        <legend className="mb-1 font-bold text-paper-900">Lembar yang dicetak</legend>
        {pages.map(({ kind, count }) => (
          <label key={kind} className="flex min-h-[44px] items-center gap-2 text-paper-800 sm:min-h-[32px]">
            <input type="checkbox" checked={!off.includes(kind)} onChange={(e) => setOff(e.target.checked ? off.filter((k) => k !== kind) : [...off, kind])} className="h-4 w-4 accent-blueprint-600" />
            {PLAN_SHEETS[kind]} <span className="text-paper-700">({count} lantai)</span>
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <SourceSwitch label="Ukuran kertas" value={paper} onChange={setPaper} options={[['a4', 'A4'], ['a3', 'A3']]} />
        <button type="button" disabled={busy || total === 0} onClick={download} className={`${toolButton(true)} disabled:opacity-40`}><Download className="h-4 w-4" aria-hidden="true" /> {busy ? 'Menyiapkan…' : `Unduh PDF ${total} lembar`}</button>
      </div>
      <p className="text-paper-700">Skala dipilih otomatis dan tertulis di gambar. Cetak pada ukuran 100% supaya skalanya tepat.</p>
    </div>
  );
}
