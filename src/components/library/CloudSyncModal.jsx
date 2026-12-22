import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  PencilLine,
  QrCode,
  ShieldCheck,
  Eye,
  PenLine,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { describeSyncPhase, engine, useCloud } from '../../context/cloudStore';
import { MASTER_EMAIL, ROLE_LABELS, resolveDatabaseUrl } from '../../services/cloud';
import { MonitoringPanel } from './MonitoringPanel';
import { MembersPanel } from './MembersPanel';
import { localStore } from '../../services/storage/localStore';
import { activityKind, describeActivity, formatRelativeTime, initialsOf } from '../../utils/activity';

const TONE_STYLES = {
  ok: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/40',
  busy: 'bg-sky-500/15 text-sky-300 border-sky-400/40',
  warn: 'bg-amber-500/15 text-amber-300 border-amber-400/40',
  error: 'bg-rose-500/15 text-rose-300 border-rose-400/40',
};

const ACTIVITY_STYLES = {
  edit: { Icon: PencilLine, className: 'bg-sky-50 text-sky-700 border-sky-200' },
  project: { Icon: Cloud, className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  delete: { Icon: Trash2, className: 'bg-rose-50 text-rose-700 border-rose-200' },
  security: { Icon: ShieldCheck, className: 'bg-amber-50 text-amber-700 border-amber-200' },
};

/** Jam yang berdetak tiap `intervalMs` — untuk waktu relatif. */
function useNow(intervalMs, enabled) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, enabled]);
  return now;
}

function Section({ icon: Icon, title, aside, children }) {
  return (
    <section className="rounded-2xl border border-paper-300 bg-paper-50 p-4 space-y-3">
      <header className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-paper-800">
          <Icon className="w-4 h-4 text-blueprint-600" />
          {title}
        </h4>
        {aside}
      </header>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ QR buka di HP */

function QrPanel() {
  const [dataUrl, setDataUrl] = useState(null);
  const [open, setOpen] = useState(false);
  const appUrl = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';

  useEffect(() => {
    if (!open || dataUrl) return undefined;
    let cancelled = false;
    import('qrcode-generator')
      .then((module) => {
        const qr = (module.default || module)(0, 'M');
        qr.addData(appUrl);
        qr.make();
        if (!cancelled) setDataUrl(qr.createDataURL(6, 12));
      })
      .catch(() => {
        if (!cancelled) setDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [open, dataUrl, appUrl]);

  return (
    <Section
      icon={QrCode}
      title="Buka di HP / perangkat lain"
      aside={
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="px-3 py-1 text-[11px] font-semibold rounded-lg bg-white border border-paper-300 hover:bg-paper-100 text-paper-800"
        >
          {open ? 'Tutup QR' : 'Tampilkan QR'}
        </button>
      }
    >
      <p className="text-[11px] text-paper-600 leading-relaxed">
        Cukup buka alamat aplikasi di perangkat lain — seluruh Library & perubahan langsung tampil dari cloud, tanpa
        ekspor/impor.
      </p>
      {open && (
        <div className="text-center space-y-2 animate-fadeIn">
          {dataUrl ? (
            <img src={dataUrl} alt="QR alamat aplikasi SR Studio" className="w-44 h-44 mx-auto rounded-xl bg-white p-1 border border-paper-300" />
          ) : dataUrl === '' ? (
            <p className="text-[11px] text-rose-700">QR tidak dapat dibuat. Salin alamat di bawah.</p>
          ) : (
            <Loader2 className="w-5 h-5 mx-auto animate-spin text-blueprint-600" />
          )}
          <p className="font-mono text-[11px] text-blueprint-800 break-all">{appUrl}</p>
        </div>
      )}
    </Section>
  );
}

/* ------------------------------------------------------------------ Modal */

export function CloudSyncModal() {
  const { cloudModalOpen, setCloudModalOpen, isMaster, sessionRole, authUser, displayName, setDisplayName, signOut, showToast, library } = useBoQ();
  const cloud = useCloud();
  const now = useNow(30000, cloudModalOpen);

  const [nameInput, setNameInput] = useState(displayName);

  const close = useCallback(() => setCloudModalOpen(false), [setCloudModalOpen]);

  useEffect(() => {
    if (!cloudModalOpen) return undefined;
    setNameInput(displayName);
    const onKey = (event) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudModalOpen]);

  const projectNames = useMemo(() => new Map(library.map((entry) => [entry.id, entry.name])), [library]);
  const people = useMemo(() => cloud.presence.filter((session) => session.role !== 'guest'), [cloud.presence]);

  if (!cloudModalOpen) return null;

  const status = describeSyncPhase(cloud.phase, cloud.pending);
  const databaseHost = resolveDatabaseUrl(localStore.raw).replace(/^https:\/\//, '').split('.')[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-lg w-full overflow-hidden animate-scaleUp text-paper-900 flex flex-col max-h-[90vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cloud-center-title"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-blueprint-900 to-indigo-950 p-6 text-white relative shrink-0">
          <button
            type="button"
            onClick={close}
            className="absolute top-5 right-5 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10 transition-colors"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center border ${TONE_STYLES[status.tone]}`}>
              {cloud.online ? <Cloud className="w-6 h-6" /> : <CloudOff className="w-6 h-6" />}
            </div>
            <div className="min-w-0">
              <h3 id="cloud-center-title" className="font-heading text-xl font-bold tracking-wide">
                Pusat Sinkronisasi Realtime
              </h3>
              <p className="text-xs text-slate-300 truncate">
                <span className="font-semibold text-white">{status.label}</span> — {status.detail}
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[10px] font-mono uppercase tracking-wider">
            <div className="rounded-xl bg-slate-950/50 border border-slate-800 py-2">
              <span className="block text-lg font-black text-white font-sans">{people.length}</span>
              <span className="text-slate-400">Online</span>
            </div>
            <div className="rounded-xl bg-slate-950/50 border border-slate-800 py-2">
              <span className="block text-lg font-black text-white font-sans">{library.length}</span>
              <span className="text-slate-400">Proyek</span>
            </div>
            <div className="rounded-xl bg-slate-950/50 border border-slate-800 py-2">
              <span className="block text-lg font-black text-white font-sans">{cloud.pending}</span>
              <span className="text-slate-400">Antrian kirim</span>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs font-sans">
          {cloud.error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Sinkronisasi terkendala: {cloud.error}. Aplikasi mencoba kembali secara otomatis.</span>
            </div>
          )}

          {/* Identitas & peran */}
          <Section
            icon={isMaster ? ShieldCheck : sessionRole === 'editor' ? PenLine : Eye}
            title={`Akun Anda: ${ROLE_LABELS[sessionRole] || 'Anggota'}`}
            aside={
              <span
                className={`text-[9px] font-mono uppercase px-2 py-0.5 rounded font-bold border ${
                  isMaster ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                }`}
              >
                {isMaster ? 'Akses penuh' : sessionRole === 'editor' ? 'Menyunting proyek' : 'Hanya melihat'}
              </span>
            }
          >
            <label htmlFor="cloud-display-name" className="block text-[10px] font-mono uppercase text-paper-600">
              Nama tampilan (terlihat oleh pengguna lain)
            </label>
            <div className="flex gap-2">
              <input
                id="cloud-display-name"
                type="text"
                maxLength={40}
                value={nameInput}
                onChange={(event) => setNameInput(event.target.value)}
                className="flex-1 p-2.5 text-xs rounded-xl border border-paper-300 bg-white focus:outline-none focus:ring-2 focus:ring-blueprint-500"
              />
              <button
                type="button"
                onClick={() => {
                  setDisplayName(nameInput);
                  showToast('Nama tampilan diperbarui.', 'success');
                }}
                disabled={nameInput.trim() === displayName}
                className="px-3 rounded-xl bg-blueprint-600 hover:bg-blueprint-700 text-white font-semibold disabled:opacity-40"
              >
                Simpan
              </button>
            </div>
            <p className="text-[10px] text-paper-500">
              Akun: <span className="font-mono">{authUser?.email || '-'}</span> • Database: <span className="font-mono">{databaseHost}</span> • Kontak Master: <span className="font-mono">{MASTER_EMAIL}</span>
              {cloud.lastSyncedAt ? <> • Tersinkron {formatRelativeTime(cloud.lastSyncedAt, now)}</> : null}
            </p>
          </Section>

          {isMaster && <MembersPanel now={now} />}
          {isMaster && <MonitoringPanel now={now} databaseHost={databaseHost} />}

          {/* Pengguna online */}
          <Section icon={Users} title={`Sedang online (${people.length})`}>
            {people.length === 0 ? (
              <p className="text-[11px] text-paper-500">{cloud.online ? 'Belum ada pengguna lain yang online.' : 'Tidak terhubung ke cloud.'}</p>
            ) : (
              <ul className="space-y-1.5">
                {people.map((session) => (
                  <li key={session.sessionId} className="flex items-center gap-2.5 p-2 rounded-xl bg-white border border-paper-200">
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                        session.role === 'master' ? 'bg-amber-500 text-slate-950' : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {initialsOf(session.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-paper-900 truncate">
                        {session.name}
                        {session.sessionId === engine.getIdentity().sessionId && <span className="text-paper-500 font-normal"> (Anda)</span>}
                      </p>
                      <p className="text-[10px] text-paper-500 truncate">
                        {ROLE_LABELS[session.role] || 'Anggota'}
                        {session.docId ? ` • membuka ${projectNames.get(session.docId) || 'sebuah proyek'}` : ' • belum membuka proyek'}
                      </p>
                    </div>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          {/* Aktivitas */}
          <Section icon={Activity} title="Aktivitas terbaru">
            {cloud.activity.length === 0 ? (
              <p className="text-[11px] text-paper-500">Belum ada aktivitas yang tercatat.</p>
            ) : (
              <ul className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {cloud.activity.slice(0, 40).map((entry) => {
                  const style = ACTIVITY_STYLES[activityKind(entry.type)];
                  return (
                    <li key={entry.id} className="flex items-start gap-2.5 p-2 rounded-xl bg-white border border-paper-200">
                      <span className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${style.className}`}>
                        <style.Icon className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0 flex-1 leading-snug">
                        <p className="text-paper-800">
                          <strong className="text-paper-900">{entry.by.name}</strong> {describeActivity(entry)}
                        </p>
                        <p className="text-[10px] text-paper-500">{formatRelativeTime(entry.at, now)}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          <QrPanel />

          {/* Keluar akun */}
          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={signOut}
              className="text-paper-500 hover:text-red-600 text-[11px] flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar dari akun {authUser?.email || ''}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
