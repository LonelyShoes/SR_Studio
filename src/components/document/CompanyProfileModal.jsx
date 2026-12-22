import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileSignature, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { engine, useCloud } from '../../context/cloudStore';
import { useBoQ } from '../../context/BoQContext';
import { useCompanyProfile } from '../../hooks/useCompanyProfile';
import { DOC_TYPES, normalizeCompany, previewDocNumber } from '../../utils/company';
import { compressImage } from '../../utils/imageCompress';
import { Letterhead } from './Letterhead';

const TABS = [
  ['profile', 'Profil & kop'],
  ['numbering', 'Penomoran'],
  ['register', 'Register nomor'],
];
const FIELDS = [
  ['name', 'Nama perusahaan', 120],
  ['tagline', 'Tagline / bidang usaha', 160],
  ['description', 'Deskripsi singkat', 240],
  ['address', 'Alamat', 200],
  ['city', 'Kota (untuk tanggal surat)', 60],
  ['phone', 'Telepon / WhatsApp', 60],
  ['email', 'Email', 120],
  ['website', 'Website', 120],
  ['npwp', 'NPWP', 40],
];
const field = 'w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-blueprint-500/40 disabled:bg-paper-50 disabled:text-paper-600';

/**
 * Kop surat, penanda tangan, dan penomoran dokumen workspace. Master mengubah; anggota lain melihat.
 */
export function CompanyProfileModal({ onClose }) {
  const { isMaster, showToast } = useBoQ();
  const ready = useCloud((snapshot) => snapshot.ready);
  const { company, loaded } = useCompanyProfile();
  const [tab, setTab] = useState('profile');
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [counters, setCounters] = useState({});
  const [issued, setIssued] = useState([]);
  const [nextInputs, setNextInputs] = useState({});
  const current = draft || company;
  const dirty = draft !== null;
  const year = new Date().getFullYear();

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!ready) return undefined;
    const stops = [];
    try {
      stops.push(engine.watchDocCounters(setCounters));
      stops.push(engine.watchIssuedDocs(setIssued, () => {}, { limit: 300 }));
    } catch {
      /* belum tersambung */
    }
    return () => stops.forEach((stop) => stop());
  }, [ready]);

  const set = (patch) => setDraft((value) => ({ ...(value || company), ...patch }));
  const setCode = (type, code) => set({ codes: { ...current.codes, [type]: code } });

  const upload = async (key, file, options) => {
    if (!file) return;
    setBusy(key);
    try {
      const { dataUrl } = await compressImage(file, options);
      set({ [key]: dataUrl });
    } catch (error) {
      showToast(`Gambar gagal diproses: ${error?.message || error}`, 'error');
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    setBusy('save');
    try {
      await engine.saveCompany(normalizeCompany(current));
      setDraft(null);
      showToast('Kop surat & profil perusahaan disimpan.', 'success');
    } catch (error) {
      const message = String(error?.message || error);
      showToast(/PERMISSION_DENIED/i.test(message) ? 'Ditolak server: hanya Master yang mengubah kop surat.' : `Gagal menyimpan: ${message}`, 'error');
    } finally {
      setBusy('');
    }
  };

  const setNext = async (type) => {
    const next = Math.round(Number(nextInputs[type]));
    if (!(next >= 1)) return;
    setBusy(`next-${type}`);
    try {
      await engine.setNextDocNumber(type, year, next);
      setNextInputs((value) => ({ ...value, [type]: '' }));
      showToast(`Nomor ${DOC_TYPES[type].label} berikutnya: ${previewDocNumber(current, type, next)}`, 'success');
    } catch (error) {
      showToast(`Gagal mengatur nomor: ${error?.message || error}`, 'error');
    } finally {
      setBusy('');
    }
  };

  const issuedRows = useMemo(() => issued.slice(0, 300), [issued]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="bg-white sm:rounded-3xl shadow-2xl border border-paper-300 w-full sm:max-w-3xl overflow-hidden text-paper-900 flex flex-col max-h-full sm:max-h-[92vh]" role="dialog" aria-modal="true" aria-labelledby="company-profile-title">
        <div className="bg-slate-900 px-5 py-4 text-white relative shrink-0 space-y-3">
          <button type="button" onClick={onClose} className="absolute top-3.5 right-4 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <div>
            <h3 id="company-profile-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
              <FileSignature className="w-5 h-5 text-amber-400" /> Kop Surat &amp; Penomoran
            </h3>
            <p className="text-[11px] text-slate-300">Dipakai di SPH, jadwal, BOM/SPO, dan laporan lapangan (cetak maupun PDF).{!isMaster && ' Hanya Master yang dapat mengubah.'}</p>
          </div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Bagian kop surat">
            {TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${tab === id ? 'bg-amber-500 text-slate-950' : 'bg-white/10 text-slate-200 hover:bg-white/20'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {!loaded && (
            <p className="flex items-center gap-1.5 text-paper-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Memuat profil…
            </p>
          )}

          {tab === 'profile' && (
            <>
              <div className="rounded-xl border border-paper-200 p-3 bg-white" aria-label="Pratinjau kop surat">
                <Letterhead company={current} />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {FIELDS.map(([key, label, max]) => (
                  <label key={key} className={`space-y-1 ${key === 'description' || key === 'address' ? 'sm:col-span-2' : ''}`}>
                    <span className="font-semibold text-paper-700">{label}</span>
                    <input value={current[key]} onChange={(event) => set({ [key]: event.target.value.slice(0, max) })} disabled={!isMaster} className={field} />
                  </label>
                ))}
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <ImageField
                  label="Logo kop"
                  hint="Kosong = logo bawaan aplikasi. PNG/JPG, otomatis diperkecil."
                  value={current.logo}
                  busy={busy === 'logo'}
                  disabled={!isMaster}
                  onFile={(file) => upload('logo', file, { maxEdge: 600, type: 'image/png', maxChars: 380000 })}
                  onClear={() => set({ logo: '' })}
                />
                <ImageField
                  label="Tanda tangan penanda tangan"
                  hint="Opsional. Gunakan gambar berlatar putih/transparan."
                  value={current.signature}
                  busy={busy === 'signature'}
                  disabled={!isMaster}
                  onFile={(file) => upload('signature', file, { maxEdge: 600, type: 'image/png', maxChars: 280000 })}
                  onClear={() => set({ signature: '' })}
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-paper-700">Penanda tangan</span>
                  <input value={current.signerName} onChange={(event) => set({ signerName: event.target.value.slice(0, 100) })} disabled={!isMaster} className={field} />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-paper-700">Jabatan</span>
                  <input value={current.signerTitle} onChange={(event) => set({ signerTitle: event.target.value.slice(0, 120) })} disabled={!isMaster} className={field} />
                </label>
              </div>
            </>
          )}

          {tab === 'numbering' && (
            <>
              <div className="grid sm:grid-cols-[2fr_1fr] gap-3">
                <label className="space-y-1">
                  <span className="font-semibold text-paper-700">Pola nomor</span>
                  <input value={current.numberPattern} onChange={(event) => set({ numberPattern: event.target.value.slice(0, 80) })} disabled={!isMaster} className={`${field} font-mono`} aria-label="Pola nomor" />
                  <span className="block text-[10px] text-paper-500">
                    Token: <code>{'{nomor}'}</code> urut, <code>{'{kode}'}</code> jenis, <code>{'{bulan}'}</code> romawi, <code>{'{bulan2}'}</code> 01–12, <code>{'{tahun}'}</code>, <code>{'{tahun2}'}</code>.
                  </span>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-paper-700">Jumlah digit nomor</span>
                  <select value={current.numberDigits} onChange={(event) => set({ numberDigits: Number(event.target.value) })} disabled={!isMaster} className={field}>
                    {[1, 2, 3, 4, 5, 6].map((digits) => (
                      <option key={digits} value={digits}>
                        {digits} ({'0'.repeat(digits - 1)}1)
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="overflow-x-auto rounded-xl border border-paper-200">
                <table className="w-full min-w-[560px] text-[11px]">
                  <thead className="bg-paper-50 text-paper-600 text-left">
                    <tr>
                      <th className="font-semibold px-2.5 py-1.5">Dokumen</th>
                      <th className="font-semibold px-2.5 py-1.5">Kode</th>
                      <th className="font-semibold px-2.5 py-1.5">Nomor berikutnya ({year})</th>
                      {isMaster && <th className="font-semibold px-2.5 py-1.5">Atur mulai dari</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-paper-100">
                    {Object.entries(DOC_TYPES).map(([type, meta]) => {
                      const next = (counters[type]?.[String(year)] || 0) + 1;
                      return (
                        <tr key={type}>
                          <td className="px-2.5 py-1.5 font-semibold">{meta.label}</td>
                          <td className="px-2.5 py-1">
                            <input value={current.codes[type]} onChange={(event) => setCode(type, event.target.value.slice(0, 20))} disabled={!isMaster} className={`${field} w-28 font-mono`} aria-label={`Kode ${meta.label}`} />
                          </td>
                          <td className="px-2.5 py-1.5 font-mono">{previewDocNumber(current, type, next)}</td>
                          {isMaster && (
                            <td className="px-2.5 py-1">
                              <span className="inline-flex items-center gap-1">
                                <input
                                  type="number"
                                  min="1"
                                  value={nextInputs[type] ?? ''}
                                  onChange={(event) => setNextInputs((value) => ({ ...value, [type]: event.target.value }))}
                                  placeholder={String(next)}
                                  className={`${field} w-20 text-right font-mono`}
                                  aria-label={`Nomor berikutnya ${meta.label}`}
                                />
                                <button type="button" onClick={() => setNext(type)} disabled={!(Number(nextInputs[type]) >= 1) || busy === `next-${type}`} className="px-2 py-1 rounded-lg border border-paper-300 font-semibold hover:bg-paper-50 disabled:opacity-50">
                                  Atur
                                </button>
                              </span>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[10.5px] text-paper-500">
                Nomor terbit lewat tombol <strong>Terbitkan nomor</strong> di dokumen (Editor/Master). Penghitung disimpan per jenis &amp; tahun di server, jadi dua orang tidak pernah mendapat nomor yang sama.
              </p>
            </>
          )}

          {tab === 'register' && (
            <>
              {issuedRows.length === 0 ? (
                <p className="text-paper-500">Belum ada nomor yang diterbitkan.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-paper-200">
                  <table className="w-full min-w-[560px] text-[11px]">
                    <thead className="bg-paper-50 text-paper-600 text-left">
                      <tr>
                        <th className="font-semibold px-2.5 py-1.5">Tanggal</th>
                        <th className="font-semibold px-2.5 py-1.5">Nomor</th>
                        <th className="font-semibold px-2.5 py-1.5">Dokumen</th>
                        <th className="font-semibold px-2.5 py-1.5">Proyek</th>
                        <th className="font-semibold px-2.5 py-1.5">Oleh</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-paper-100">
                      {issuedRows.map((entry) => (
                        <tr key={entry.id}>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">{entry.date || '—'}</td>
                          <td className="px-2.5 py-1.5 font-mono font-semibold">{entry.number}</td>
                          <td className="px-2.5 py-1.5">{DOC_TYPES[entry.type]?.label || entry.type}</td>
                          <td className="px-2.5 py-1.5">{entry.projectName || '—'}</td>
                          <td className="px-2.5 py-1.5 text-paper-600">{entry.by.name || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        {isMaster && tab !== 'register' && (
          <div className="border-t border-paper-200 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-end gap-2 shrink-0 bg-paper-50">
            {dirty && <p className="mr-auto text-[11px] text-amber-700">Perubahan belum disimpan.</p>}
            <button type="button" onClick={() => setDraft(null)} disabled={!dirty || busy === 'save'} className="px-3 py-2 rounded-xl border border-paper-300 bg-white text-xs font-semibold hover:bg-paper-50 disabled:opacity-50">
              Batalkan perubahan
            </button>
            <button type="button" onClick={save} disabled={!dirty || busy === 'save'} className="px-4 py-2 rounded-xl bg-blueprint-700 text-white text-xs font-bold hover:bg-blueprint-800 disabled:opacity-60 inline-flex items-center gap-1.5">
              {busy === 'save' && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Simpan kop &amp; penomoran
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

function ImageField({ label, hint, value, busy, disabled, onFile, onClear }) {
  const inputId = `upload-${label.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <div className="space-y-1.5">
      <p className="font-semibold text-paper-700">{label}</p>
      <div className="flex items-center gap-2">
        <div className="w-24 h-16 rounded-lg border border-dashed border-paper-300 bg-paper-50 flex items-center justify-center overflow-hidden shrink-0">
          {busy ? <Loader2 className="w-4 h-4 animate-spin text-paper-400" /> : value ? <img src={value} alt={label} className="max-w-full max-h-full object-contain" /> : <span className="text-[10px] text-paper-400">bawaan</span>}
        </div>
        {!disabled && (
          <div className="flex flex-col gap-1">
            <label htmlFor={inputId} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-paper-300 bg-white hover:bg-paper-50 font-semibold cursor-pointer">
              <ImagePlus className="w-3.5 h-3.5" /> Unggah
            </label>
            <input
              id={inputId}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              aria-label={`Unggah ${label.toLowerCase()}`}
              onChange={(event) => {
                onFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            {value && (
              <button type="button" onClick={onClear} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-700 hover:bg-rose-50 font-semibold" aria-label={`Hapus ${label.toLowerCase()}`}>
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            )}
          </div>
        )}
      </div>
      <p className="text-[10px] text-paper-500">{hint}</p>
    </div>
  );
}
