import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Download, Loader2, Pencil, Printer, Trash2, X } from 'lucide-react';
import { Letterhead } from '../document/Letterhead';
import { useCompanyProfile } from '../../hooks/useCompanyProfile';
import { DEFAULT_LOGO_URL } from '../../utils/company';
import { fetchAsDataUrl, fileSafe, loadPdfLib } from '../../utils/pdf/pdfBase';
import { buildFieldReportPdf } from '../../utils/pdf/fieldReportPdf';
import { engine } from '../../context/cloudStore';
import { WORKFORCE_ROLES, workforceTotal } from '../../services/cloud/fieldReports';
import { categoryPlanPct } from '../../utils/scheduleAnalytics';
import { DAY_PARTS, WEATHER_BY_VALUE, formatPct, longDate, opnameTotal } from './reportFormat';

function Section({ title, children }) {
  return (
    <section className="space-y-1 print-break-inside-avoid">
      <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-700 border-b border-slate-300 pb-0.5">{title}</h4>
      {children}
    </section>
  );
}

const Text = ({ value }) => <p className="text-[12px] leading-relaxed whitespace-pre-wrap text-slate-800">{value || '—'}</p>;

/**
 * Lembar laporan lapangan (lihat & cetak A4). Dirender di luar <main> (portal) agar ikut tercetak.
 */
export function FieldReportDetail({ docId, report, project, categories, canManage, canApply, applied, onApply, onEdit, onDelete, onClose, showToast }) {
  const { company } = useCompanyProfile();
  const [pdfBusy, setPdfBusy] = useState(false);
  const [photos, setPhotos] = useState(null);
  const [photoError, setPhotoError] = useState('');
  const hasPhotos = report.photos.length > 0;

  useEffect(() => {
    if (!hasPhotos) return undefined;
    let cancelled = false;
    engine
      .loadFieldReportPhotos(docId, report.id)
      .then((data) => {
        if (!cancelled) setPhotos(data);
      })
      .catch((error) => {
        if (!cancelled) setPhotoError(error?.message || String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [docId, report.id, hasPhotos, report.updatedAt]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      const lib = await loadPdfLib();
      const logoData = company.logo || (await fetchAsDataUrl(DEFAULT_LOGO_URL).catch(() => null));
      const doc = buildFieldReportPdf(lib, { company, logoData, project, report, categories, photos: photos || {} });
      doc.save(`Laporan_${report.type === 'mingguan' ? 'Mingguan' : 'Harian'}_${report.date}_${fileSafe(project.name)}.pdf`);
      showToast?.('PDF laporan diunduh.', 'success');
    } catch (error) {
      showToast?.(`Gagal membuat PDF: ${error?.message || error}`, 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  const isWeekly = report.type === 'mingguan';
  const opnameRows = isWeekly ? categories.filter((cat) => report.opname[cat.id] !== undefined) : [];
  const total = isWeekly ? opnameTotal(categories, report.opname) : null;
  const planned = categories.reduce((sum, cat) => sum + (cat.weight * categoryPlanPct(cat, report.week || 1)) / 100, 0);
  const cell = 'border border-slate-300 px-2 py-1';

  return createPortal(
    <div
      className="official-modal-backdrop fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/80 backdrop-blur-md p-0 sm:p-6 animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="official-modal-card w-full max-w-[820px]" role="dialog" aria-modal="true" aria-label={`Laporan lapangan ${longDate(report.date)}`}>
        <div className="no-print sticky top-0 z-10 flex flex-wrap items-center gap-1.5 bg-slate-900 text-white px-3 py-2.5 sm:rounded-t-2xl">
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold">
            <Printer className="w-3.5 h-3.5" /> Cetak
          </button>
          <button
            type="button"
            onClick={downloadPdf}
            disabled={pdfBusy || (hasPhotos && photos === null && !photoError)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 text-xs font-semibold"
          >
            {pdfBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Unduh PDF
          </button>
          {canApply && isWeekly && total !== null && (
            <button
              type="button"
              onClick={onApply}
              disabled={applied}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-900 disabled:text-emerald-200 text-xs font-semibold"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> {applied ? 'Opname sudah di Kurva S' : 'Terapkan opname ke Kurva S'}
            </button>
          )}
          {canManage && (
            <>
              <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold">
                <Pencil className="w-3.5 h-3.5" /> Ubah
              </button>
              <button type="button" onClick={onDelete} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-600 text-xs font-semibold">
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            </>
          )}
          <button type="button" onClick={onClose} className="ml-auto p-1.5 rounded-lg hover:bg-white/10" aria-label="Tutup laporan">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="official-modal-body bg-slate-200/60 sm:rounded-b-2xl sm:p-4">
          <article className="official-paper-sheet bg-white text-slate-900 shadow-xl mx-auto p-5 sm:p-8 space-y-4">
            <Letterhead company={company} compact />
            <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-slate-900 pb-2">
              <div>
                <h3 className="font-heading text-lg font-bold uppercase tracking-wide">{isWeekly ? 'Laporan Mingguan' : 'Laporan Harian'}</h3>
                <p className="text-[12px] text-slate-600">{isWeekly ? `Minggu ke-${report.week} · ` : ''}{longDate(report.date)}</p>
              </div>
              <dl className="text-[11px] text-right leading-snug">
                <div>
                  <dt className="inline text-slate-500">Proyek: </dt>
                  <dd className="inline font-semibold">{project.name || '-'}</dd>
                </div>
                {project.location && (
                  <div>
                    <dt className="inline text-slate-500">Lokasi: </dt>
                    <dd className="inline">{project.location}</dd>
                  </div>
                )}
                {project.client && (
                  <div>
                    <dt className="inline text-slate-500">Pemilik: </dt>
                    <dd className="inline">{project.client}</dd>
                  </div>
                )}
              </dl>
            </header>

            <div className="grid sm:grid-cols-2 gap-4">
              <Section title="Cuaca">
                <table className="w-full text-[11px] border-collapse">
                  <tbody>
                    {DAY_PARTS.map(([key, label]) => {
                      const weather = WEATHER_BY_VALUE[report.weather[key]] || WEATHER_BY_VALUE[''];
                      const Icon = weather.icon;
                      return (
                        <tr key={key}>
                          <td className={`${cell} w-24 text-slate-600`}>{label}</td>
                          <td className={cell}>
                            <span className="inline-flex items-center gap-1.5">
                              {Icon && <Icon className={`w-3.5 h-3.5 ${weather.className}`} />}
                              {weather.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Section>
              <Section title="Tenaga kerja">
                <table className="w-full text-[11px] border-collapse">
                  <tbody>
                    {WORKFORCE_ROLES.filter(([key]) => report.workforce[key] > 0).map(([key, label]) => (
                      <tr key={key}>
                        <td className={`${cell} text-slate-600`}>{label}</td>
                        <td className={`${cell} w-20 text-right font-mono`}>{report.workforce[key]} org</td>
                      </tr>
                    ))}
                    <tr className="font-semibold bg-slate-50">
                      <td className={cell}>Jumlah</td>
                      <td className={`${cell} text-right font-mono`}>{workforceTotal(report)} org</td>
                    </tr>
                  </tbody>
                </table>
              </Section>
            </div>

            <Section title="Pekerjaan yang dilaksanakan">
              <Text value={report.work} />
            </Section>
            <div className="grid sm:grid-cols-2 gap-4">
              <Section title="Material masuk">
                <Text value={report.materials} />
              </Section>
              <Section title="Peralatan">
                <Text value={report.equipment} />
              </Section>
            </div>
            <Section title="Kendala & catatan">
              <Text value={report.issues} />
            </Section>

            {isWeekly && (
              <Section title={`Opname progres minggu ke-${report.week}`}>
                {opnameRows.length === 0 ? (
                  <Text value="" />
                ) : (
                  <table className="w-full text-[11px] border-collapse">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className={`${cell} text-left`}>Pekerjaan</th>
                        <th className={`${cell} text-right w-16`}>Bobot</th>
                        <th className={`${cell} text-right w-20`}>Rencana</th>
                        <th className={`${cell} text-right w-20`}>Opname</th>
                      </tr>
                    </thead>
                    <tbody>
                      {opnameRows.map((cat) => (
                        <tr key={cat.id}>
                          <td className={cell}>{cat.name || 'Tanpa nama'}</td>
                          <td className={`${cell} text-right font-mono`}>{formatPct(cat.weight)}</td>
                          <td className={`${cell} text-right font-mono`}>{formatPct(categoryPlanPct(cat, report.week), 0)}</td>
                          <td className={`${cell} text-right font-mono font-semibold`}>{formatPct(report.opname[cat.id], 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="font-semibold bg-slate-50">
                        <td className={cell} colSpan={2}>
                          Progres total tertimbang
                        </td>
                        <td className={`${cell} text-right font-mono`}>{formatPct(planned)}</td>
                        <td className={`${cell} text-right font-mono`}>{formatPct(total)}</td>
                      </tr>
                    </tfoot>
                  </table>
                )}
              </Section>
            )}

            {hasPhotos && (
              <Section title={`Foto dokumentasi (${report.photos.length})`}>
                {photoError ? (
                  <p className="text-[11px] text-rose-700">Foto gagal dimuat: {photoError}</p>
                ) : photos === null ? (
                  <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Memuat foto…
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {report.photos.map((photo, index) => (
                      <figure key={photo.id} className="print-break-inside-avoid space-y-1">
                        {photos[photo.id] ? (
                          <img src={photos[photo.id]} alt={photo.caption || `Foto ${index + 1}`} className="w-full aspect-[4/3] object-cover rounded border border-slate-300" />
                        ) : (
                          <div className="w-full aspect-[4/3] rounded border border-dashed border-slate-300 flex items-center justify-center text-[10px] text-slate-400">Foto tidak tersedia</div>
                        )}
                        <figcaption className="text-[10.5px] text-slate-600">
                          <span className="font-semibold">Foto {index + 1}.</span> {photo.caption}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </Section>
            )}

            <footer className="grid grid-cols-2 gap-6 pt-4 text-[11px] print-break-inside-avoid">
              <div className="text-center space-y-12">
                <p>Dibuat oleh,</p>
                <p className="font-semibold underline underline-offset-2">{report.by.name || '..........................'}</p>
              </div>
              <div className="text-center space-y-12">
                <p>Diperiksa oleh,</p>
                <p>..........................</p>
              </div>
              <p className="col-span-2 text-[9.5px] text-slate-400 text-center">
                Dicatat di SR Studio{report.editedBy?.name ? ` · disunting ${report.editedBy.name}` : ''}
              </p>
            </footer>
          </article>
        </div>
      </div>
    </div>,
    document.body
  );
}
