import React, { useEffect, useState } from 'react';
import { Check, Eye, Loader2, PenLine, ShieldCheck, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { getAccess } from '../../context/cloudStore';
import { describeAuthError } from '../../services/cloud/auth';
import { ROLE_LABELS } from '../../services/cloud/identity';
import { formatRelativeTime } from '../../utils/activity';
import { confirmDialog } from '../../utils/confirm';

const ROLE_HELP = {
  master: 'akses penuh & kelola anggota',
  editor: 'menyunting semua proyek (kecuali dibatasi per proyek)',
  viewer: 'hanya melihat (kecuali diberi akses Editor per proyek)',
};

const ROLE_STYLE = {
  master: { Icon: ShieldCheck, className: 'bg-amber-500 text-slate-950' },
  editor: { Icon: PenLine, className: 'bg-sky-600 text-white' },
  viewer: { Icon: Eye, className: 'bg-emerald-700 text-white' },
};

/**
 * Pengelolaan anggota workspace (khusus Master). Peran di sini adalah peran DEFAULT; pengecualian
 * per proyek diatur dari kartu proyek di Library. Semua perubahan ditegakkan Security Rules.
 */
export function MembersPanel({ now }) {
  const { authUser, displayName, showToast, projectAccess } = useBoQ();
  const [members, setMembers] = useState(null);
  const [requests, setRequests] = useState([]);
  const [busyUid, setBusyUid] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stops = [];
    let cancelled = false;
    getAccess()
      .then((access) => {
        if (cancelled) return;
        const onError = (err) => setError(describeAuthError(err));
        stops = [access.watchMembers(setMembers, onError), access.watchRequests(setRequests, onError)];
      })
      .catch((err) => setError(describeAuthError(err)));
    return () => {
      cancelled = true;
      for (const stop of stops) stop();
    };
  }, []);

  const act = async (uid, task, success) => {
    setBusyUid(uid);
    try {
      await task(await getAccess());
      if (success) showToast(success, 'success');
    } catch (err) {
      showToast(`Gagal: ${describeAuthError(err)}`, 'error');
    } finally {
      setBusyUid(null);
    }
  };

  const nameOf = (person) => person.name || person.email;
  const overridesOf = (uid) => Object.keys(projectAccess || {}).filter((projectId) => projectAccess[projectId]?.[uid]);

  const approve = (request, role) =>
    act(request.uid, (access) => access.approve(request, role, displayName), `${nameOf(request)} disetujui sebagai ${ROLE_LABELS[role]}.`);
  const reject = async (request) => {
    if (!(await confirmDialog({ title: `Tolak permintaan akses dari ${request.email}?`, confirmLabel: 'Tolak', danger: true }))) return;
    act(request.uid, (access) => access.reject(request.uid), 'Permintaan ditolak.');
  };
  const changeRole = async (member, role) => {
    if (role === member.role) return;
    if (!(await confirmDialog({ title: `Ubah peran default ${nameOf(member)} menjadi ${ROLE_LABELS[role]}?`, message: ROLE_HELP[role], confirmLabel: 'Ubah peran' }))) return;
    act(member.uid, (access) => access.setRole(member.uid, role), `Peran ${nameOf(member)} kini ${ROLE_LABELS[role]}.`);
  };
  const remove = async (member) => {
    if (!(await confirmDialog({ title: `Cabut akses ${nameOf(member)}?`, message: 'Akun ini tidak akan bisa membuka data workspace lagi.', confirmLabel: 'Cabut akses', danger: true }))) return;
    act(member.uid, (access) => access.removeMember(member.uid, overridesOf(member.uid)), 'Akses anggota dicabut.');
  };

  const button = 'px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 disabled:opacity-50';

  return (
    <section className="rounded-2xl border border-paper-300 bg-paper-50 p-4 space-y-3">
      <header className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-paper-800">
          <Users className="w-4 h-4 text-blueprint-600" />
          Anggota workspace {members ? `(${members.length})` : ''}
        </h4>
        {requests.length > 0 && (
          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500 text-slate-950">{requests.length} permintaan</span>
        )}
      </header>

      {error && <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{error}</p>}

      {requests.length > 0 && (
        <ul className="space-y-1.5">
          {requests.map((request) => {
            const busy = busyUid === request.uid;
            return (
              <li key={request.uid} className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-amber-700 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-paper-900 truncate">{nameOf(request)}</p>
                    <p className="text-xs text-paper-600 truncate">
                      {request.email} • meminta akses {formatRelativeTime(request.at, now)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy} onClick={() => approve(request, 'viewer')} className={`${button} bg-emerald-600 hover:bg-emerald-700 text-white`}>
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    Setujui sebagai Peninjau
                  </button>
                  <button type="button" disabled={busy} onClick={() => approve(request, 'editor')} className={`${button} bg-sky-600 hover:bg-sky-700 text-white`}>
                    <PenLine className="w-3.5 h-3.5" />
                    Sebagai Editor
                  </button>
                  <button type="button" disabled={busy} onClick={() => approve(request, 'master')} className={`${button} bg-white border border-amber-300 hover:bg-amber-100 text-amber-900`}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Sebagai Master
                  </button>
                  <button type="button" disabled={busy} onClick={() => reject(request)} className={`${button} bg-white border border-paper-300 hover:bg-rose-50 text-rose-700`}>
                    <X className="w-3.5 h-3.5" />
                    Tolak
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {members === null ? (
        <p className="text-xs text-paper-500 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Memuat anggota…
        </p>
      ) : (
        <ul className="space-y-1.5">
          {members.map((member) => {
            const self = member.uid === authUser?.uid;
            const style = ROLE_STYLE[member.role] || ROLE_STYLE.viewer;
            const overrides = overridesOf(member.uid).length;
            return (
              <li key={member.uid} className="flex items-center gap-2.5 p-2 rounded-xl bg-white border border-paper-200">
                <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${style.className}`}>
                  <style.Icon className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-paper-900 truncate">
                    {nameOf(member)}
                    {self && <span className="text-paper-500 font-normal"> (Anda)</span>}
                  </p>
                  <p className="text-xs text-paper-500 truncate">
                    {member.email}
                    {overrides > 0 && ` • ${overrides} pengecualian proyek`}
                  </p>
                </div>
                {self ? (
                  <span className="text-xs font-semibold text-paper-600 shrink-0">{ROLE_LABELS[member.role]}</span>
                ) : (
                  <div className="flex items-center gap-1 shrink-0">
                    <label className="sr-only" htmlFor={`role-${member.uid}`}>
                      Peran default {nameOf(member)}
                    </label>
                    <select
                      id={`role-${member.uid}`}
                      value={member.role}
                      disabled={busyUid === member.uid}
                      onChange={(event) => changeRole(member, event.target.value)}
                      className="text-xs rounded-lg border border-paper-300 bg-white py-1 px-1.5 text-paper-800 disabled:opacity-50"
                    >
                      <option value="viewer">Peninjau</option>
                      <option value="editor">Editor</option>
                      <option value="master">Master</option>
                    </select>
                    <button
                      type="button"
                      disabled={busyUid === member.uid}
                      onClick={() => remove(member)}
                      title="Cabut akses"
                      className="p-1.5 rounded-lg border border-paper-300 hover:bg-rose-50 text-rose-700 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="sr-only">Cabut akses</span>
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-paper-500 leading-relaxed">
        Peran di sini adalah peran <strong>default</strong> untuk semua proyek. Untuk memberi/membatasi akses pada satu
        proyek saja, buka Library → tombol <strong>Akses</strong> pada kartu proyek. Pengguna baru mendaftar sendiri di
        halaman masuk lalu muncul di sini sebagai permintaan.
      </p>
    </section>
  );
}
