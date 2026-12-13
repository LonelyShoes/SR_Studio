import React, { useEffect, useState } from 'react';
import { Check, Loader2, ShieldCheck, Smartphone, Trash2, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { getAccess } from '../../context/cloudStore';
import { describeAuthError } from '../../services/cloud/auth';
import { formatRelativeTime } from '../../utils/activity';

const roleLabel = (role) => (role === 'master' ? 'Master' : 'Klien');

/** Pengelolaan anggota workspace (khusus Master). Semua perubahan ditegakkan Security Rules. */
export function MembersPanel({ now }) {
  const { authUser, displayName, showToast } = useBoQ();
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

  const approve = (request, role) =>
    act(request.uid, (access) => access.approve(request, role, displayName), `${request.name || request.email} disetujui sebagai ${roleLabel(role)}.`);
  const reject = (request) => {
    if (!window.confirm(`Tolak permintaan akses dari ${request.email}?`)) return;
    act(request.uid, (access) => access.reject(request.uid), 'Permintaan ditolak.');
  };
  const toggleRole = (member) => {
    const next = member.role === 'master' ? 'client' : 'master';
    if (!window.confirm(`Ubah peran ${member.name || member.email} menjadi ${roleLabel(next)}?`)) return;
    act(member.uid, (access) => access.setRole(member.uid, next), `Peran ${member.name || member.email} kini ${roleLabel(next)}.`);
  };
  const remove = (member) => {
    if (!window.confirm(`Cabut akses ${member.name || member.email}? Akun ini tidak akan bisa membuka data workspace lagi.`)) return;
    act(member.uid, (access) => access.removeMember(member.uid), 'Akses anggota dicabut.');
  };

  return (
    <section className="rounded-2xl border border-paper-300 bg-paper-50 p-4 space-y-3">
      <header className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-paper-800">
          <Users className="w-4 h-4 text-blueprint-600" />
          Anggota workspace {members ? `(${members.length})` : ''}
        </h4>
        {requests.length > 0 && (
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500 text-slate-950">{requests.length} permintaan</span>
        )}
      </header>

      {error && <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">{error}</p>}

      {requests.length > 0 && (
        <ul className="space-y-1.5">
          {requests.map((request) => (
            <li key={request.uid} className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-amber-700 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-paper-900 truncate">{request.name || request.email}</p>
                  <p className="text-[10px] text-paper-600 truncate">
                    {request.email} • meminta akses {formatRelativeTime(request.at, now)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busyUid === request.uid}
                  onClick={() => approve(request, 'client')}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  {busyUid === request.uid ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Setujui sebagai Klien
                </button>
                <button
                  type="button"
                  disabled={busyUid === request.uid}
                  onClick={() => approve(request, 'master')}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Sebagai Master
                </button>
                <button
                  type="button"
                  disabled={busyUid === request.uid}
                  onClick={() => reject(request)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-paper-300 hover:bg-rose-50 text-rose-700 text-[11px] font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                  Tolak
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {members === null ? (
        <p className="text-[11px] text-paper-500 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Memuat anggota…
        </p>
      ) : (
        <ul className="space-y-1.5">
          {members.map((member) => {
            const self = member.uid === authUser?.uid;
            return (
              <li key={member.uid} className="flex items-center gap-2.5 p-2 rounded-xl bg-white border border-paper-200">
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                    member.role === 'master' ? 'bg-amber-500 text-slate-950' : 'bg-emerald-600 text-white'
                  }`}
                >
                  {member.role === 'master' ? <ShieldCheck className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-paper-900 truncate">
                    {member.name || member.email}
                    {self && <span className="text-paper-500 font-normal"> (Anda)</span>}
                  </p>
                  <p className="text-[10px] text-paper-500 truncate">
                    {roleLabel(member.role)} • {member.email}
                  </p>
                </div>
                {!self && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busyUid === member.uid}
                      onClick={() => toggleRole(member)}
                      title={member.role === 'master' ? 'Jadikan Klien' : 'Jadikan Master'}
                      className="p-1.5 rounded-lg border border-paper-300 hover:bg-paper-100 text-paper-700 disabled:opacity-50"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span className="sr-only">{member.role === 'master' ? 'Jadikan Klien' : 'Jadikan Master'}</span>
                    </button>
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
      <p className="text-[10px] text-paper-500 leading-relaxed">
        Pengguna baru mendaftar sendiri di halaman masuk (email wajib terverifikasi), lalu muncul di sini sebagai permintaan.
      </p>
    </section>
  );
}
