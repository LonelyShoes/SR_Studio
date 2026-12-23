import React, { useEffect, useState } from 'react';
import { ArchiveRestore, ChevronDown, ChevronUp, DatabaseBackup, Download, Loader2, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { downloadJson, useBoQ } from '../../context/BoQContext';
import { engine } from '../../context/cloudStore';
import { LIMITS } from '../../services/cloud/config';
import { formatRp } from '../../utils/formatters';
import { formatRelativeTime } from '../../utils/activity';
import { confirmDialog } from '../../utils/confirm';

const formatDateTime = (value) =>
  new Date(value).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const formatSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const fileStamp = (at) => new Date(at).toISOString().slice(0, 16).replace(/[:T]/g, '-');

/**
 * Master: daftar backup workspace (otomatis harian + manual), unduh sebagai file JSON,
 * dan pulihkan proyek satu per satu.
 */
export function BackupModal({ onClose }) {
  const { showToast, library } = useBoQ();
  const [backups, setBackups] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => {
    let stop = () => {};
    try {
      stop = engine.watchBackups(setBackups, (err) => setError(err?.message || String(err)));
    } catch (err) {
      setError(err?.message || String(err));
    }
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stop();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const run = async (key, task, success) => {
    setBusy(key);
    try {
      const result = await task();
      if (success) showToast(typeof success === 'function' ? success(result) : success, 'success');
    } catch (err) {
      showToast(err?.message || String(err), 'error');
    } finally {
      setBusy(null);
    }
  };

  const createNow = () =>
    run('create', () => engine.createBackup(), (result) => `Backup dibuat: ${result.projectCount} proyek (${formatSize(result.size)}).`);

  const download = (backup) =>
    run(`dl:${backup.id}`, async () => {
      const data = await engine.exportBackupFile(backup.id);
      downloadJson(`sr-studio-backup-${fileStamp(backup.at)}.json`, data);
      return data;
    }, (data) => `File backup (${data.length} proyek) diunduh. Bisa dipulihkan lewat "Import JSON".`);

  const restore = async (backup, project) => {
    const exists = library.some((entry) => entry.id === project.id);
    const title = exists ? `Pulihkan "${project.name}" ke isi backup ${formatDateTime(backup.at)}?` : `Buat kembali "${project.name}"?`;
    const message = exists
      ? `Isi proyek saat ini disimpan dulu sebagai revisi otomatis, jadi bisa dikembalikan lewat Riwayat Versi.`
      : `Proyek ini sudah tidak ada di Library dan akan dibuat dari backup ${formatDateTime(backup.at)}.`;
    if (!(await confirmDialog({ title, message, confirmLabel: exists ? 'Pulihkan' : 'Buat kembali' }))) return;
    run(`rs:${backup.id}:${project.id}`, () => engine.restoreBackupProject(backup.id, project.id, { backupAt: backup.at }), (result) =>
      result.recreated ? `"${result.name}" dibuat kembali dari backup.` : `"${result.name}" dipulihkan dari backup.`
    );
  };

  const remove = async (backup) => {
    if (!(await confirmDialog({ title: `Hapus backup ${formatDateTime(backup.at)}?`, message: 'Tindakan ini tidak bisa dibatalkan.', confirmLabel: 'Hapus backup', danger: true }))) return;
    run(`rm:${backup.id}`, () => engine.deleteBackup(backup.id), 'Backup dihapus.');
  };

  const autoCount = (backups || []).filter((backup) => backup.auto).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-2xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[90vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-title"
      >
        <div className="bg-slate-900 p-5 text-white relative shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10"
            aria-label="Tutup"
          >
            <X className="w-5 h-5" />
          </button>
          <h3 id="backup-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <DatabaseBackup className="w-5 h-5 text-amber-400" />
            Backup workspace
          </h3>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Backup otomatis dibuat sekali sehari (bila ada perubahan) saat perangkat Master membuka aplikasi. Disimpan{' '}
            {LIMITS.autoBackups} backup otomatis dan {LIMITS.manualBackups} backup manual terakhir.
          </p>
        </div>

        <div className="p-5 overflow-y-auto space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-paper-600">
              {backups === null ? 'Memuat…' : `${backups.length} backup (${autoCount} otomatis, ${backups.length - autoCount} manual)`}
            </p>
            <button
              type="button"
              onClick={createNow}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-blueprint-700 hover:bg-blueprint-800 px-3 py-2 rounded-xl disabled:opacity-50"
            >
              {busy === 'create' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              Backup sekarang
            </button>
          </div>

          {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{error}</p>}

          {backups === null && !error ? (
            <p className="text-xs text-paper-500 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Memuat daftar backup…
            </p>
          ) : backups?.length === 0 ? (
            <p className="text-xs text-paper-500 bg-paper-50 border border-paper-200 rounded-xl p-3">
              Belum ada backup. Backup otomatis pertama dibuat dalam beberapa saat, atau tekan &quot;Backup sekarang&quot;.
            </p>
          ) : (
            <ul className="space-y-2">
              {(backups || []).map((backup) => {
                const open = expanded === backup.id;
                return (
                  <li key={backup.id} className="rounded-xl bg-paper-50 border border-paper-200">
                    <div className="flex items-center gap-2 p-2.5">
                      <button
                        type="button"
                        onClick={() => setExpanded(open ? null : backup.id)}
                        className="min-w-0 flex-1 text-left"
                        aria-expanded={open}
                      >
                        <p className="font-semibold text-paper-900 flex items-center gap-1.5">
                          {formatDateTime(backup.at)}
                          <span
                            className={`text-xs font-mono uppercase px-1.5 py-0.5 rounded-full border ${
                              backup.auto ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            }`}
                          >
                            {backup.auto ? 'Otomatis' : 'Manual'}
                          </span>
                          {open ? <ChevronUp className="w-3.5 h-3.5 text-paper-400" /> : <ChevronDown className="w-3.5 h-3.5 text-paper-400" />}
                        </p>
                        <p className="text-xs text-paper-500 truncate">
                          {formatRelativeTime(backup.at)} • {backup.projectCount} proyek • {formatSize(backup.size)}
                          {backup.by ? ` • oleh ${backup.by}` : ''}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => download(backup)}
                        disabled={busy !== null}
                        className="p-2 rounded-lg border border-paper-300 hover:border-emerald-500 hover:bg-emerald-50 text-emerald-700 disabled:opacity-50"
                        title="Unduh backup ini sebagai file JSON"
                        aria-label="Unduh backup"
                      >
                        {busy === `dl:${backup.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(backup)}
                        disabled={busy !== null}
                        className="p-2 rounded-lg border border-paper-300 hover:border-red-400 hover:bg-red-50 text-paper-500 hover:text-red-600 disabled:opacity-50"
                        title="Hapus backup ini"
                        aria-label="Hapus backup"
                      >
                        {busy === `rm:${backup.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {open && (
                      <ul className="border-t border-paper-200 divide-y divide-paper-200">
                        {backup.projects.length === 0 && <li className="p-2.5 text-xs text-paper-500">Backup ini kosong.</li>}
                        {backup.projects.map((project) => {
                          const exists = library.some((entry) => entry.id === project.id);
                          const key = `rs:${backup.id}:${project.id}`;
                          return (
                            <li key={project.id} className="flex items-center gap-2 px-2.5 py-2">
                              <div className="min-w-0 flex-1">
                                <p className="font-medium text-paper-800 truncate">{project.name}</p>
                                <p className="text-xs text-paper-500">
                                  {formatRp(project.grandTotal)}
                                  {!exists && <span className="text-amber-700"> • sudah tidak ada di Library</span>}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => restore(backup, project)}
                                disabled={busy !== null}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blueprint-700 hover:text-blueprint-900 bg-white border border-paper-300 hover:border-blueprint-500 px-2 py-1 rounded-lg disabled:opacity-50"
                              >
                                {busy === key ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : exists ? (
                                  <RotateCcw className="w-3 h-3" />
                                ) : (
                                  <ArchiveRestore className="w-3 h-3" />
                                )}
                                {exists ? 'Pulihkan' : 'Buat kembali'}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-paper-500 leading-relaxed">
            Backup tersimpan di database cloud yang sama dan hanya terbuka untuk Master. Untuk salinan di luar database, unduh
            file JSON secara berkala atau aktifkan backup harian GitHub Actions (lihat DEPLOY.md).
          </p>
        </div>
      </div>
    </div>
  );
}
