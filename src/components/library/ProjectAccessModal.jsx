import React, { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, Users, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { engine, getAccess } from '../../context/cloudStore';
import { describeAuthError } from '../../services/cloud/auth';
import { effectiveProjectRole, ROLE_LABELS } from '../../services/cloud/identity';

/**
 * Master mengatur pengecualian peran anggota pada SATU proyek (`projectAccess/<proyek>/<uid>`).
 * "Ikut peran default" menghapus pengecualian sehingga peran workspace yang berlaku.
 */
export function ProjectAccessModal({ project, onClose }) {
  const { projectAccess, showToast } = useBoQ();
  const [members, setMembers] = useState(null);
  const [busyUid, setBusyUid] = useState(null);
  const [error, setError] = useState('');
  const overrides = projectAccess?.[project.id] || {};

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    getAccess()
      .then((access) => {
        if (!cancelled) stop = access.watchMembers(setMembers, (err) => setError(describeAuthError(err)));
      })
      .catch((err) => setError(describeAuthError(err)));
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      stop();
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const change = async (member, value) => {
    setBusyUid(member.uid);
    try {
      await engine.setProjectAccess(project.id, member.uid, value === 'default' ? null : value);
      const result = effectiveProjectRole(member.role, value === 'default' ? undefined : value);
      showToast(`${member.name || member.email} kini ${ROLE_LABELS[result]} di "${project.name}".`, 'success');
    } catch (err) {
      showToast(`Gagal mengubah akses: ${describeAuthError(err)}`, 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const others = (members || []).filter((member) => member.role !== 'master');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-lg w-full overflow-hidden text-paper-900 flex flex-col max-h-[90vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-access-title"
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
          <h3 id="project-access-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <Users className="w-5 h-5 text-amber-400" />
            Akses proyek
          </h3>
          <p className="text-xs text-slate-300 truncate">{project.name}</p>
        </div>

        <div className="p-5 overflow-y-auto space-y-3 text-xs">
          <p className="text-[11px] text-paper-600 leading-relaxed">
            Secara default setiap anggota memakai peran workspace-nya. Di sini Anda bisa memberi akses <strong>Editor</strong>{' '}
            kepada Peninjau untuk proyek ini saja, atau membatasi Editor menjadi <strong>Peninjau</strong> di proyek ini.{' '}
            <strong>Tim Lapangan</strong> melihat proyek dan mengirim laporan lapangan (harian, mingguan, foto, opname) tanpa bisa
            mengubah RAB. Master selalu punya akses penuh.
          </p>
          {error && <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{error}</p>}

          {members === null ? (
            <p className="text-[11px] text-paper-500 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Memuat anggota…
            </p>
          ) : others.length === 0 ? (
            <p className="text-[11px] text-paper-500">Belum ada anggota selain Master. Setujui anggota baru dari Pusat Sinkronisasi.</p>
          ) : (
            <ul className="space-y-1.5">
              {others.map((member) => {
                const override = overrides[member.uid];
                const result = effectiveProjectRole(member.role, override);
                return (
                  <li key={member.uid} className="flex items-center gap-2.5 p-2 rounded-xl bg-paper-50 border border-paper-200">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-paper-900 truncate">{member.name || member.email}</p>
                      <p className="text-[10px] text-paper-500 truncate">
                        Default: {ROLE_LABELS[member.role]} • di proyek ini: <strong>{ROLE_LABELS[result]}</strong>
                      </p>
                    </div>
                    <label className="sr-only" htmlFor={`access-${member.uid}`}>
                      Akses {member.name || member.email} di proyek ini
                    </label>
                    <select
                      id={`access-${member.uid}`}
                      value={override || 'default'}
                      disabled={busyUid === member.uid}
                      onChange={(event) => change(member, event.target.value)}
                      className="text-[11px] rounded-lg border border-paper-300 bg-white py-1 px-1.5 text-paper-800 disabled:opacity-50 shrink-0"
                    >
                      <option value="default">Ikut default ({ROLE_LABELS[member.role]})</option>
                      <option value="editor">Editor</option>
                      <option value="viewer">Peninjau</option>
                      <option value="lapangan">Tim Lapangan</option>
                    </select>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-[10px] text-paper-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
            Perubahan berlaku seketika dan ditegakkan oleh server.
          </p>
        </div>
      </div>
    </div>
  );
}
