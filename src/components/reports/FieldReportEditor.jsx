import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, ClipboardList, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { engine } from '../../context/cloudStore';
import { DecimalInput } from '../common/DecimalInput';
import { MAX_PHOTOS, WORKFORCE_ROLES, normalizeReport } from '../../services/cloud/fieldReports';
import { compressImage } from '../../utils/imageCompress';
import { categoryActualAt, categoryPlanPct, weekOfDate } from '../../utils/scheduleAnalytics';
import { DAY_PARTS, WEATHER_OPTIONS, formatBytes, formatPct, opnameTotal, todayIso } from './reportFormat';

/** Lama menunggu konfirmasi server sebelum editor ditutup (tulisan tetap antre bila offline). */
const SAVE_WAIT_MS = 6000;

/**
 * Form laporan lapangan (baru / ubah). Foto dikompresi di perangkat sebelum dikirim.
 * Laporan mingguan memuat opname: % selesai kumulatif per pekerjaan.
 */
export function FieldReportEditor({ docId, report, initialType = 'harian', categories, schedule, progressByWeek, onClose, onSaved, showToast }) {
  const isNew = !report;
  const [form, setForm] = useState(() => {
    const base = normalizeReport(report || { type: initialType, date: todayIso() }, report?.id);
    const week = report && base.type === 'mingguan' ? base.week : weekOfDate(schedule.startDate, base.date, schedule.durationWeeks);
    return { ...base, week: week || 1 };
  });
  const [existing, setExisting] = useState(() => (report ? report.photos.map((photo) => ({ ...photo })) : []));
  const [removed, setRemoved] = useState(() => new Set());
  const [existingData, setExistingData] = useState({});
  const [added, setAdded] = useState([]);
  const [processing, setProcessing] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const galleryRef = useRef(null);
  const cameraRef = useRef(null);
  const weekTouched = useRef(Boolean(report && report.type === 'mingguan'));

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  // Pratinjau foto lama dimuat sekali saat menyunting.
  useEffect(() => {
    if (!report?.photos.length) return undefined;
    let cancelled = false;
    engine
      .loadFieldReportPhotos(docId, report.id)
      .then((data) => {
        if (!cancelled) setExistingData(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [docId, report]);

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const setDate = (date) => {
    const patch = { date };
    if (!weekTouched.current && date) patch.week = weekOfDate(schedule.startDate, date, schedule.durationWeeks);
    set(patch);
  };
  const isWeekly = form.type === 'mingguan';
  const keptCount = existing.filter((photo) => !removed.has(photo.id)).length;
  const photoCount = keptCount + added.length;
  const workforceTotal = WORKFORCE_ROLES.reduce((sum, [key]) => sum + (form.workforce[key] || 0), 0);

  const recorded = useMemo(
    () => categoryActualAt(progressByWeek, categories.map((cat) => cat.id), form.week),
    [progressByWeek, categories, form.week]
  );
  const opnameSum = opnameTotal(categories, form.opname);
  const planned = categories.reduce((sum, cat) => sum + (cat.weight * categoryPlanPct(cat, form.week)) / 100, 0);

  const setOpname = (catId, value) =>
    setForm((current) => {
      const opname = { ...current.opname };
      if (value === null || value === undefined) delete opname[catId];
      else opname[catId] = Math.min(100, Math.max(0, value));
      return { ...current, opname };
    });
  const fillFromRecorded = () => {
    const opname = {};
    for (const cat of categories) if (recorded[cat.id] !== null && recorded[cat.id] !== undefined) opname[cat.id] = recorded[cat.id];
    set({ opname });
  };

  const addFiles = async (fileList) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const room = MAX_PHOTOS - photoCount;
    if (room <= 0) {
      setError(`Maksimal ${MAX_PHOTOS} foto per laporan.`);
      return;
    }
    if (files.length > room) setError(`Hanya ${room} foto lagi yang bisa ditambahkan (maks. ${MAX_PHOTOS}).`);
    else setError('');
    setProcessing((count) => count + Math.min(room, files.length));
    for (const file of files.slice(0, room)) {
      try {
        const photo = await compressImage(file);
        setAdded((current) => [...current, { ...photo, key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, caption: '' }]);
      } catch (err) {
        setError(`${file.name}: ${err?.message || 'gagal diproses'}`);
      } finally {
        setProcessing((count) => count - 1);
      }
    }
  };

  const save = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
      setError('Isi tanggal laporan.');
      return;
    }
    if (processing) return;
    setSaving(true);
    setError('');
    const payload = {
      ...form,
      id: report?.id || '',
      week: isWeekly ? form.week : undefined,
      opname: isWeekly ? form.opname : {},
      photos: existing,
      by: report?.by,
      createdAt: report?.createdAt,
    };
    const pending = engine.saveFieldReport(docId, payload, {
      added: added.map(({ dataUrl, caption, w, h, size }) => ({ dataUrl, caption, w, h, size })),
      removed: [...removed],
    });
    const outcome = pending.then(
      (id) => ({ id }),
      (err) => ({ error: err })
    );
    const timeout = new Promise((resolve) => setTimeout(() => resolve({ waiting: true }), SAVE_WAIT_MS));
    const result = await Promise.race([outcome, timeout]);
    if (result.error) {
      setSaving(false);
      const message = String(result.error?.message || result.error);
      setError(/PERMISSION_DENIED/i.test(message) ? 'Ditolak server: Anda tidak berhak menyimpan laporan ini.' : `Gagal menyimpan: ${message}`);
      return;
    }
    if (result.waiting) {
      showToast('Laporan menunggu koneksi untuk terkirim — biarkan aplikasi tetap terbuka.', 'info');
      outcome.then((late) => {
        if (late.error) showToast(`Laporan ${form.date} gagal terkirim: ${late.error?.message || late.error}`, 'error');
        else showToast(`Laporan ${form.date} terkirim.`, 'success');
      });
    } else {
      showToast(isNew ? 'Laporan lapangan tersimpan.' : 'Perubahan laporan tersimpan.', 'success');
    }
    onSaved?.(result.id || report?.id || null);
  };

  const field = 'w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blueprint-500/40';
  const area = `${field} min-h-[72px] leading-relaxed`;

  // Portal ke <body>: di luar konteks tumpukan <main>, jadi tidak tertutup bilah navigasi di HP.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        className="bg-white sm:rounded-3xl shadow-2xl border border-paper-300 w-full sm:max-w-2xl overflow-hidden text-paper-900 flex flex-col max-h-full sm:max-h-[92vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="field-report-editor-title"
      >
        <div className="bg-slate-900 px-5 py-4 text-white relative shrink-0">
          <button type="button" onClick={onClose} disabled={saving} className="absolute top-3.5 right-4 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="field-report-editor-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <ClipboardList className="w-5 h-5 text-amber-400" />
            {isNew ? `Laporan ${isWeekly ? 'mingguan' : 'harian'} baru` : `Ubah laporan ${isWeekly ? 'mingguan' : 'harian'}`}
          </h3>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="font-semibold text-paper-700">Tanggal</span>
              <input type="date" value={form.date} onChange={(event) => setDate(event.target.value)} className={field} required />
            </label>
            <div className="space-y-1">
              <span className="font-semibold text-paper-700 block">Jenis</span>
              <div className="grid grid-cols-2 rounded-lg border border-paper-300 overflow-hidden" role="radiogroup" aria-label="Jenis laporan">
                {[
                  ['harian', 'Harian'],
                  ['mingguan', 'Mingguan'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={form.type === value}
                    onClick={() => set({ type: value })}
                    className={`py-1.5 font-semibold ${form.type === value ? 'bg-blueprint-700 text-white' : 'bg-white text-paper-700 hover:bg-paper-50'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {isWeekly && (
              <label className="space-y-1">
                <span className="font-semibold text-paper-700">Minggu ke-</span>
                <select
                  value={form.week}
                  onChange={(event) => {
                    weekTouched.current = true;
                    set({ week: Number(event.target.value) });
                  }}
                  className={field}
                  aria-label="Minggu pelaksanaan"
                >
                  {Array.from({ length: schedule.durationWeeks }, (_, index) => index + 1).map((week) => (
                    <option key={week} value={week}>
                      {week}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <fieldset className="space-y-1.5">
            <legend className="font-semibold text-paper-700">Cuaca</legend>
            <div className="grid grid-cols-3 gap-2">
              {DAY_PARTS.map(([key, label]) => (
                <label key={key} className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">{label}</span>
                  <select value={form.weather[key]} onChange={(event) => set({ weather: { ...form.weather, [key]: event.target.value } })} className={field} aria-label={`Cuaca ${label.toLowerCase()}`}>
                    {WEATHER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-1.5">
            <legend className="font-semibold text-paper-700">
              Tenaga kerja <span className="font-normal text-paper-500">— total {workforceTotal} orang</span>
            </legend>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {WORKFORCE_ROLES.map(([key, label]) => (
                <label key={key} className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">{label}</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={form.workforce[key] || ''}
                    placeholder="0"
                    onChange={(event) => set({ workforce: { ...form.workforce, [key]: Math.max(0, Math.round(Number(event.target.value) || 0)) } })}
                    className={`${field} text-right font-mono`}
                    aria-label={`Jumlah ${label.toLowerCase()}`}
                  />
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block space-y-1">
            <span className="font-semibold text-paper-700">Pekerjaan yang dilaksanakan</span>
            <textarea value={form.work} onChange={(event) => set({ work: event.target.value })} className={area} placeholder="mis. Pasangan bata lantai 1 as A–C, pengecoran kolom K1" maxLength={4000} />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="font-semibold text-paper-700">Material masuk</span>
              <textarea value={form.materials} onChange={(event) => set({ materials: event.target.value })} className={area} placeholder="mis. Semen 40 sak, pasir 1 truk" maxLength={2000} />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-paper-700">Peralatan</span>
              <textarea value={form.equipment} onChange={(event) => set({ equipment: event.target.value })} className={area} placeholder="mis. Molen 1, scaffolding 20 set" maxLength={1000} />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-semibold text-paper-700">Kendala &amp; catatan</span>
            <textarea value={form.issues} onChange={(event) => set({ issues: event.target.value })} className={area} placeholder="mis. Hujan deras pukul 13.00–15.00, pekerjaan dihentikan" maxLength={2000} />
          </label>

          {isWeekly && (
            <section className="space-y-2" aria-labelledby="opname-title">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 id="opname-title" className="font-semibold text-paper-700">
                  Opname progres minggu ke-{form.week} <span className="font-normal text-paper-500">(% selesai kumulatif)</span>
                </h4>
                <button type="button" onClick={fillFromRecorded} className="px-2.5 py-1 rounded-lg border border-paper-300 hover:bg-paper-50 font-semibold text-[11px]">
                  Isi dari progres tercatat
                </button>
              </div>
              {categories.length === 0 ? (
                <p className="text-paper-500">Belum ada pekerjaan berbiaya di RAB.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-paper-200">
                  <table className="w-full min-w-[520px] text-[11px]">
                    <thead className="bg-paper-50 text-paper-600">
                      <tr>
                        <th className="text-left font-semibold px-2.5 py-1.5">Pekerjaan</th>
                        <th className="text-right font-semibold px-2.5 py-1.5">Bobot</th>
                        <th className="text-right font-semibold px-2.5 py-1.5">Rencana</th>
                        <th className="text-right font-semibold px-2.5 py-1.5">Tercatat</th>
                        <th className="text-right font-semibold px-2.5 py-1.5">Opname</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-paper-100">
                      {categories.map((cat) => (
                        <tr key={cat.id}>
                          <td className="px-2.5 py-1.5 font-medium text-paper-800">{cat.name || 'Tanpa nama'}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-paper-600">{formatPct(cat.weight)}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-paper-600">{formatPct(categoryPlanPct(cat, form.week), 0)}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono text-paper-600">{formatPct(recorded[cat.id], 0)}</td>
                          <td className="px-2.5 py-1 text-right">
                            <span className="inline-flex items-center gap-1">
                              <DecimalInput
                                value={form.opname[cat.id] ?? ''}
                                onValue={(value) => setOpname(cat.id, value)}
                                emptyValue={null}
                                maxDigits={2}
                                placeholder={recorded[cat.id] === null || recorded[cat.id] === undefined ? '' : String(recorded[cat.id])}
                                className="w-16 text-right font-mono rounded border border-paper-300 bg-white py-1 px-1.5 text-[11px]"
                                aria-label={`Opname ${cat.name || 'pekerjaan'}`}
                              />
                              %
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-paper-50 font-semibold">
                      <tr>
                        <td className="px-2.5 py-1.5" colSpan={2}>
                          Total tertimbang
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{formatPct(planned)}</td>
                        <td className="px-2.5 py-1.5" />
                        <td className="px-2.5 py-1.5 text-right font-mono text-blueprint-800">{formatPct(opnameSum)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              <p className="text-[10px] text-paper-500">Opname masuk ke Kurva S setelah diterapkan Editor/Master (tab Kurva S → Progres per pekerjaan).</p>
            </section>
          )}

          <section className="space-y-2" aria-labelledby="photos-title">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 id="photos-title" className="font-semibold text-paper-700">
                Foto dokumentasi <span className="font-normal text-paper-500">({photoCount}/{MAX_PHOTOS})</span>
              </h4>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => cameraRef.current?.click()} disabled={photoCount >= MAX_PHOTOS} className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-paper-300 hover:bg-paper-50 font-semibold text-[11px] disabled:opacity-50">
                  <Camera className="w-3.5 h-3.5" /> Kamera
                </button>
                <button type="button" onClick={() => galleryRef.current?.click()} disabled={photoCount >= MAX_PHOTOS} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-paper-300 hover:bg-paper-50 font-semibold text-[11px] disabled:opacity-50">
                  <ImagePlus className="w-3.5 h-3.5" /> Tambah foto
                </button>
              </div>
              <input
                ref={galleryRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                aria-label="Pilih foto"
                onChange={(event) => {
                  addFiles(event.target.files);
                  event.target.value = '';
                }}
              />
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                aria-label="Ambil foto dengan kamera"
                onChange={(event) => {
                  addFiles(event.target.files);
                  event.target.value = '';
                }}
              />
            </div>
            {processing > 0 && (
              <p className="flex items-center gap-1.5 text-paper-600" role="status">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Mengompresi {processing} foto…
              </p>
            )}
            {photoCount > 0 && (
              <ul className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {existing.map((photo) => (
                  <li key={photo.id} className={`rounded-xl border p-1.5 space-y-1 ${removed.has(photo.id) ? 'border-rose-300 bg-rose-50 opacity-60' : 'border-paper-200'}`}>
                    <div className="aspect-[4/3] rounded-lg bg-paper-100 overflow-hidden flex items-center justify-center">
                      {existingData[photo.id] ? <img src={existingData[photo.id]} alt={photo.caption || 'Foto laporan'} className="w-full h-full object-cover" /> : <Loader2 className="w-4 h-4 animate-spin text-paper-400" />}
                    </div>
                    <input
                      value={photo.caption}
                      onChange={(event) => setExisting((list) => list.map((item) => (item.id === photo.id ? { ...item, caption: event.target.value.slice(0, 200) } : item)))}
                      placeholder="Keterangan"
                      className="w-full rounded border border-paper-200 py-0.5 px-1 text-[10px]"
                      aria-label="Keterangan foto"
                      disabled={removed.has(photo.id)}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRemoved((set) => {
                          const next = new Set(set);
                          if (next.has(photo.id)) next.delete(photo.id);
                          else next.add(photo.id);
                          return next;
                        })
                      }
                      className="w-full text-[10px] font-semibold text-rose-700 hover:underline"
                    >
                      {removed.has(photo.id) ? 'Batal hapus' : 'Hapus foto'}
                    </button>
                  </li>
                ))}
                {added.map((photo) => (
                  <li key={photo.key} className="rounded-xl border border-emerald-300 bg-emerald-50/40 p-1.5 space-y-1">
                    <div className="aspect-[4/3] rounded-lg bg-paper-100 overflow-hidden">
                      <img src={photo.dataUrl} alt={photo.caption || 'Foto baru'} className="w-full h-full object-cover" />
                    </div>
                    <input
                      value={photo.caption}
                      onChange={(event) => setAdded((list) => list.map((item) => (item.key === photo.key ? { ...item, caption: event.target.value.slice(0, 200) } : item)))}
                      placeholder="Keterangan"
                      className="w-full rounded border border-paper-200 py-0.5 px-1 text-[10px]"
                      aria-label="Keterangan foto"
                    />
                    <div className="flex items-center justify-between text-[10px] text-paper-500">
                      <span>{formatBytes(photo.size)}</span>
                      <button type="button" onClick={() => setAdded((list) => list.filter((item) => item.key !== photo.key))} className="inline-flex items-center gap-0.5 font-semibold text-rose-700 hover:underline" aria-label="Buang foto baru">
                        <Trash2 className="w-3 h-3" /> Buang
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="border-t border-paper-200 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-end gap-2 shrink-0 bg-paper-50">
          {error && (
            <p className="mr-auto text-[11px] text-rose-700" role="alert">
              {error}
            </p>
          )}
          <button type="button" onClick={onClose} disabled={saving} className="px-3 py-2 rounded-xl border border-paper-300 bg-white text-xs font-semibold hover:bg-paper-50">
            Batal
          </button>
          <button type="button" onClick={save} disabled={saving || processing > 0} className="px-4 py-2 rounded-xl bg-blueprint-700 text-white text-xs font-bold hover:bg-blueprint-800 disabled:opacity-60 inline-flex items-center gap-1.5">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Simpan laporan
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
