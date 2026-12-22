import React, { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, ExternalLink, HardDrive, Loader2, Trash2, Wifi } from 'lucide-react';
import { engine, useCloud } from '../../context/cloudStore';
import { ERROR_RETENTION_MS, FREE_PLAN, connectionStatus, formatBytes, groupErrors } from '../../utils/monitoring';
import { formatRelativeTime } from '../../utils/activity';

const LEVEL_STYLE = {
  aman: { bar: 'bg-emerald-500', text: 'text-emerald-700' },
  waspada: { bar: 'bg-amber-500', text: 'text-amber-700' },
  kritis: { bar: 'bg-rose-600', text: 'text-rose-700' },
};
const KIND_LABEL = { error: 'error', promise: 'promise', render: 'tampilan', sync: 'sinkron' };

/**
 * Pemantauan untuk Master: koneksi serentak vs batas paket gratis, data berat (foto laporan), tautan pemakaian
 * Firebase, dan error aplikasi dari semua anggota (30 hari).
 */
export function MonitoringPanel({ now, databaseHost }) {
  const ready = useCloud((snapshot) => snapshot.ready);
  const presence = useCloud((snapshot) => snapshot.presence);
  const [errors, setErrors] = useState(null);
  const [storage, setStorage] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!ready) return undefined;
    let stop = () => {};
    try {
      stop = engine.watchErrors(setErrors, () => setErrors([]));
      engine.pruneErrors(ERROR_RETENTION_MS).catch(() => {});
    } catch {
      setErrors([]);
    }
    return () => stop();
  }, [ready]);

  const connections = connectionStatus(presence.filter((session) => session.role !== 'guest').length);
  const style = LEVEL_STYLE[connections.level];
  const groups = useMemo(() => groupErrors(errors || []), [errors]);
  const projectId = databaseHost.replace(/-default-rtdb$/, '');
  const usageUrl = `https://console.firebase.google.com/project/${projectId}/database/${databaseHost}/usage`;

  const estimate = async () => {
    setBusy('storage');
    try {
      setStorage(await engine.estimateStorage());
    } catch (error) {
      setStorage({ error: error?.message || String(error) });
    } finally {
      setBusy('');
    }
  };
  const clear = async (ids, key) => {
    setBusy(key);
    try {
      await engine.removeErrors(ids);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="rounded-2xl border border-paper-300 bg-paper-50 p-4 space-y-4" aria-label="Pemantauan">
      <header className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-paper-800">
          <Activity className="w-4 h-4 text-blueprint-600" /> Pemantauan
        </h4>
        <a href={usageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] font-semibold text-blueprint-700 hover:underline">
          Pemakaian di Firebase <ExternalLink className="w-3 h-3" />
        </a>
      </header>

      <div className="grid sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-white border border-paper-200 p-3 space-y-1.5">
          <p className="flex items-center gap-1.5 font-semibold text-paper-700">
            <Wifi className="w-3.5 h-3.5" /> Koneksi serentak
          </p>
          <p className={`font-heading text-lg font-bold ${style.text}`} aria-label={`Koneksi serentak ${connections.count} dari ${connections.limit}`}>
            {connections.count} <span className="text-xs font-sans text-paper-500">/ {connections.limit}</span>
          </p>
          <div className="h-2 rounded-full bg-paper-100 overflow-hidden" aria-hidden="true">
            <div className={`h-full ${style.bar}`} style={{ width: `${Math.min(100, connections.ratio * 100)}%` }} />
          </div>
          <p className="text-[10.5px] text-paper-500">Batas paket gratis Firebase. Setiap tab/perangkat yang membuka aplikasi = 1 koneksi.{connections.level !== 'aman' && ' Pertimbangkan menutup tab yang tidak dipakai atau naik paket.'}</p>
        </div>
        <div className="rounded-xl bg-white border border-paper-200 p-3 space-y-1.5">
          <p className="flex items-center gap-1.5 font-semibold text-paper-700">
            <HardDrive className="w-3.5 h-3.5" /> Data berat (foto laporan)
          </p>
          {storage?.error ? (
            <p className="text-rose-700 text-[11px]">Gagal menghitung: {storage.error}</p>
          ) : storage ? (
            <p className="font-heading text-lg font-bold text-paper-900">
              {formatBytes(storage.photoBytes)} <span className="text-xs font-sans font-normal text-paper-500">· {storage.photos} foto di {storage.reports} laporan</span>
            </p>
          ) : (
            <button type="button" onClick={estimate} disabled={busy === 'storage'} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-paper-300 bg-white font-semibold hover:bg-paper-50 disabled:opacity-50">
              {busy === 'storage' && <Loader2 className="w-3 h-3 animate-spin" />} Hitung
            </button>
          )}
          <p className="text-[10.5px] text-paper-500">
            Paket gratis: {FREE_PLAN.storageGb} GB tersimpan & {FREE_PLAN.downloadGbPerMonth} GB unduhan/bulan. Foto hanya diunduh saat laporan dibuka; angka pasti ada di Firebase.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-paper-700">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Error aplikasi (30 hari){errors ? ` · ${errors.length}` : ''}
          </p>
          {groups.length > 0 && (
            <button type="button" onClick={() => clear((errors || []).map((entry) => entry.id), 'all')} disabled={busy === 'all'} className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 hover:underline disabled:opacity-50">
              <Trash2 className="w-3 h-3" /> Hapus semua
            </button>
          )}
        </div>
        {errors === null ? (
          <p className="text-[11px] text-paper-500 flex items-center gap-1.5">
            <Loader2 className="w-3 h-3 animate-spin" /> Memuat…
          </p>
        ) : groups.length === 0 ? (
          <p className="text-[11px] text-paper-500">Tidak ada error tercatat. 👍</p>
        ) : (
          <ul className="space-y-1.5" aria-label="Daftar error">
            {groups.map((group) => (
              <li key={group.key} className="rounded-xl bg-white border border-paper-200 p-2.5 text-[11px] space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-paper-900 break-words min-w-0">{group.message}</p>
                  <button type="button" onClick={() => clear(group.ids, group.key)} disabled={busy === group.key} className="shrink-0 px-2 py-0.5 rounded-lg border border-paper-300 font-semibold hover:bg-paper-50 disabled:opacity-50" aria-label={`Tandai selesai: ${group.message}`}>
                    Selesai
                  </button>
                </div>
                <p className="text-[10.5px] text-paper-500">
                  {KIND_LABEL[group.kind] || group.kind} · {group.count}× · {group.users.join(', ') || 'anggota'} · versi {group.versions.join(', ') || '?'} · terakhir {formatRelativeTime(group.last, now)}
                  {group.route ? ` · ${group.route}` : ''}
                </p>
                {group.stack && (
                  <details>
                    <summary className="cursor-pointer text-[10.5px] text-blueprint-700">Jejak</summary>
                    <pre className="mt-1 whitespace-pre-wrap break-all text-[10px] text-paper-600 bg-paper-50 rounded p-1.5 max-h-40 overflow-auto">{group.stack}</pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
