import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, BellRing, Check, Loader2, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { engine, getAccess } from '../../context/cloudStore';
import { useAccessRequests } from '../../hooks/useAccessRequests';
import { localStore } from '../../services/storage/localStore';
import { FIELD_ROLE } from '../../services/cloud/identity';
import { ROLE_REQUEST_LABEL, describeProjectRequest, freshItems } from '../../utils/notifications';
import { formatRelativeTime } from '../../utils/activity';

const SYSTEM_KEY = 'sr_notify_system';
const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

async function showSystemNotification(item) {
  try {
    const options = { body: item.body, tag: item.key, icon: './pwa-192.png', badge: './pwa-192.png', data: { kind: item.kind, ref: item.ref } };
    if (item.kind === 'join' || item.kind === 'project') {
      options.actions = [
        { action: 'approve', title: 'Setujui' },
        { action: 'reject', title: 'Tolak' },
      ];
    }
    const registration = await navigator.serviceWorker?.getRegistration?.();
    if (registration?.showNotification) await registration.showNotification(item.title, options);
    else new Notification(item.title, { body: item.body, tag: item.key });
  } catch {
    /* pemberitahuan sistem bersifat tambahan */
  }
}

/**
 * Lonceng pemberitahuan: Master menyetujui permintaan bergabung & akses proyek dengan satu ketukan;
 * anggota meminta akses proyek dan melihat keputusan atas permintaannya.
 */
export function NotificationBell() {
  const { authUser, isMaster, displayName, sessionRole, roleFor, activeLibraryId, activeProject, showToast } = useBoQ();
  const uid = authUser?.uid || null;
  const { joins, projects, own, loaded } = useAccessRequests({ uid, isMaster, enabled: Boolean(sessionRole) });
  const pendingProjects = useMemo(() => projects.filter((request) => request.status === 'pending'), [projects]);
  const decidedOwn = useMemo(() => own.filter((request) => request.status !== 'pending'), [own]);
  const count = isMaster ? joins.length + pendingProjects.length : decidedOwn.length;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [joinRoles, setJoinRoles] = useState({});
  const [systemOn, setSystemOn] = useState(() => localStore.getRaw(SYSTEM_KEY) === '1' && canNotify() && Notification.permission === 'granted');
  const panelRef = useRef(null);
  const buttonRef = useRef(null);

  const run = useCallback(
    async (key, task, success) => {
      setBusy(key);
      try {
        await task();
        if (success) showToast(success, 'success');
      } catch (error) {
        const message = String(error?.message || error);
        showToast(/PERMISSION_DENIED/i.test(message) ? 'Ditolak server.' : message, 'error');
      } finally {
        setBusy('');
      }
    },
    [showToast]
  );

  const approveJoin = useCallback(
    (request, role = 'viewer') =>
      run(`join:${request.uid}`, async () => (await getAccess()).approve(request, role, displayName), `${request.name || request.email} disetujui sebagai ${role === 'editor' ? 'Editor' : 'Peninjau'}.`),
    [run, displayName]
  );
  const rejectJoin = useCallback((request) => run(`join:${request.uid}`, async () => (await getAccess()).reject(request.uid), 'Permintaan bergabung ditolak.'), [run]);
  const approveProject = useCallback(
    (request) =>
      run(
        `proj:${request.key}`,
        async () => {
          await (await getAccess()).approveProjectRequest(request, displayName);
          engine.logActivity({ type: 'access.approve', projectId: request.projectId, projectName: request.projectName || undefined, detail: `${request.name} → ${ROLE_REQUEST_LABEL[request.role]}` });
        },
        `${request.name} kini ${ROLE_REQUEST_LABEL[request.role]} di "${request.projectName}".`
      ),
    [run, displayName]
  );
  const rejectProject = useCallback((request) => run(`proj:${request.key}`, async () => (await getAccess()).rejectProjectRequest(request, displayName), 'Permintaan akses ditolak.'), [run, displayName]);

  // Pemberitahuan item baru: toast di aplikasi + pemberitahuan sistem bila aplikasi di latar belakang.
  const seen = useRef(null);
  const items = useMemo(
    () =>
      isMaster
        ? [
            ...joins.map((request) => ({ key: `join:${request.uid}`, kind: 'join', ref: request.uid, title: 'Permintaan bergabung', body: `${request.name || request.email} ingin bergabung ke workspace.` })),
            ...pendingProjects.map((request) => ({ key: `proj:${request.key}`, kind: 'project', ref: request.key, title: 'Permintaan akses proyek', body: `${describeProjectRequest(request)}.` })),
          ]
        : decidedOwn.map((request) => ({
            key: `own:${request.key}:${request.status}`,
            kind: 'own',
            ref: request.key,
            title: request.status === 'approved' ? 'Akses disetujui' : 'Permintaan ditolak',
            body:
              request.status === 'approved'
                ? `Anda kini ${ROLE_REQUEST_LABEL[request.role]} di "${request.projectName}".`
                : `Permintaan akses ${ROLE_REQUEST_LABEL[request.role]} di "${request.projectName}" ditolak.`,
            approved: request.status === 'approved',
          })),
    [isMaster, joins, pendingProjects, decidedOwn]
  );
  useEffect(() => {
    // Patokan diambil dari daftar pertama yang benar-benar dimuat: permintaan lama tidak diumumkan ulang.
    if (!uid || !loaded) return;
    const result = freshItems(seen.current, items);
    seen.current = result.seen;
    for (const item of result.fresh) {
      showToast(item.body, item.kind === 'own' ? (item.approved ? 'success' : 'info') : 'info');
      if (systemOn && document.visibilityState === 'hidden') showSystemNotification(item);
    }
  }, [items, uid, loaded, systemOn, showToast]);

  // Tombol pada pemberitahuan sistem (Setujui/Tolak) diteruskan service worker ke halaman ini.
  const latest = useRef({});
  latest.current = { joins, pendingProjects, approveJoin, rejectJoin, approveProject, rejectProject };
  useEffect(() => {
    const container = navigator.serviceWorker;
    if (!container) return undefined;
    const onMessage = (event) => {
      const data = event.data;
      if (!data || data.type !== 'sr-notification') return;
      const current = latest.current;
      if (data.action === 'approve' || data.action === 'reject') {
        if (data.kind === 'join') {
          const request = current.joins.find((entry) => entry.uid === data.ref);
          if (request) (data.action === 'approve' ? current.approveJoin : current.rejectJoin)(request);
          return;
        }
        if (data.kind === 'project') {
          const request = current.pendingProjects.find((entry) => entry.key === data.ref);
          if (request) (data.action === 'approve' ? current.approveProject : current.rejectProject)(request);
          return;
        }
      }
      setOpen(true);
    };
    container.addEventListener('message', onMessage);
    return () => container.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onDown = (event) => {
      if (panelRef.current?.contains(event.target) || buttonRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const toggleSystem = async () => {
    if (systemOn) {
      localStore.setRaw(SYSTEM_KEY, '0');
      setSystemOn(false);
      return;
    }
    if (!canNotify()) {
      showToast('Peramban ini tidak mendukung pemberitahuan sistem.', 'error');
      return;
    }
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (permission !== 'granted') {
      showToast('Izin pemberitahuan tidak diberikan peramban.', 'error');
      return;
    }
    localStore.setRaw(SYSTEM_KEY, '1');
    setSystemOn(true);
    showToast('Pemberitahuan sistem aktif selama aplikasi terbuka (termasuk di latar belakang).', 'success');
  };

  // Permintaan untuk proyek yang sedang dibuka (anggota non-Master).
  const projectRole = activeLibraryId ? roleFor(activeLibraryId) : null;
  const canAsk = !isMaster && activeProject && activeProject.status !== 'draft' && (projectRole === 'viewer' || projectRole === FIELD_ROLE);
  const pendingHere = own.find((request) => request.projectId === activeLibraryId && request.status === 'pending');
  const ask = (role) =>
    run(
      `ask:${role}`,
      async () =>
        (await getAccess()).requestProjectAccess({
          uid,
          email: authUser?.email || '',
          name: displayName,
          projectId: activeLibraryId,
          projectName: activeProject?.name || '',
          role,
        }),
      `Permintaan akses ${ROLE_REQUEST_LABEL[role]} dikirim ke Master.`
    );

  if (!uid || !sessionRole) return null;
  const Icon = count > 0 ? BellRing : Bell;
  const small = 'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold disabled:opacity-50';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={`relative p-2 rounded-xl border transition-colors ${count > 0 ? 'bg-amber-500/15 border-amber-400/50 text-amber-300' : 'bg-slate-900/90 border-slate-700/80 text-slate-300 hover:text-white'}`}
        aria-label={`Pemberitahuan${count ? ` (${count})` : ''}`}
        aria-expanded={open}
      >
        <Icon className="w-4 h-4" />
        {count > 0 && <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-4 text-center">{count}</span>}
      </button>
      {open &&
        createPortal(
          <div ref={panelRef} className="fixed z-[60] top-16 right-2 sm:right-4 w-[min(94vw,380px)] max-h-[75vh] overflow-y-auto rounded-2xl bg-white border border-paper-300 shadow-2xl text-paper-900 text-xs" role="dialog" aria-label="Pemberitahuan">
            <div className="flex items-center justify-between px-4 py-3 border-b border-paper-200">
              <p className="font-heading font-bold text-sm">Pemberitahuan</p>
              <button type="button" onClick={() => setOpen(false)} className="p-1 rounded-lg hover:bg-paper-100" aria-label="Tutup pemberitahuan">
                <X className="w-4 h-4" />
              </button>
            </div>

            {isMaster ? (
              <div className="divide-y divide-paper-100">
                {joins.length === 0 && pendingProjects.length === 0 && <p className="px-4 py-6 text-center text-paper-500">Tidak ada permintaan yang menunggu.</p>}
                {joins.map((request) => (
                  <div key={request.uid} className="px-4 py-3 space-y-2">
                    <p>
                      <strong>{request.name || request.email}</strong> ingin bergabung ke workspace
                      <span className="block text-[10.5px] text-paper-500">
                        {request.email} · {formatRelativeTime(request.at)}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        value={joinRoles[request.uid] || 'viewer'}
                        onChange={(event) => setJoinRoles((value) => ({ ...value, [request.uid]: event.target.value }))}
                        className="rounded-lg border border-paper-300 py-1 px-1.5 text-[11px]"
                        aria-label={`Peran untuk ${request.name || request.email}`}
                      >
                        <option value="viewer">Peninjau</option>
                        <option value="editor">Editor</option>
                      </select>
                      <button type="button" disabled={busy === `join:${request.uid}`} onClick={() => approveJoin(request, joinRoles[request.uid] || 'viewer')} className={`${small} bg-emerald-600 text-white hover:bg-emerald-700`}>
                        {busy === `join:${request.uid}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Setujui
                      </button>
                      <button type="button" disabled={busy === `join:${request.uid}`} onClick={() => rejectJoin(request)} className={`${small} border border-paper-300 hover:bg-paper-50`}>
                        Tolak
                      </button>
                    </div>
                  </div>
                ))}
                {pendingProjects.map((request) => (
                  <div key={request.key} className="px-4 py-3 space-y-2">
                    <p>
                      {describeProjectRequest(request)}
                      <span className="block text-[10.5px] text-paper-500">{formatRelativeTime(request.at)}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button type="button" disabled={busy === `proj:${request.key}`} onClick={() => approveProject(request)} className={`${small} bg-emerald-600 text-white hover:bg-emerald-700`} aria-label={`Setujui ${request.name} di ${request.projectName}`}>
                        {busy === `proj:${request.key}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Setujui
                      </button>
                      <button type="button" disabled={busy === `proj:${request.key}`} onClick={() => rejectProject(request)} className={`${small} border border-paper-300 hover:bg-paper-50`} aria-label={`Tolak ${request.name} di ${request.projectName}`}>
                        Tolak
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-paper-100">
                {canAsk && (
                  <div className="px-4 py-3 space-y-2 bg-paper-50">
                    <p>
                      Peran Anda di <strong>{activeProject.name}</strong>: {projectRole === FIELD_ROLE ? 'Tim Lapangan' : 'Peninjau'}.
                    </p>
                    {pendingHere ? (
                      <p className="text-amber-800">Permintaan akses {ROLE_REQUEST_LABEL[pendingHere.role]} menunggu persetujuan Master.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" disabled={busy === 'ask:editor'} onClick={() => ask('editor')} className={`${small} bg-blueprint-700 text-white hover:bg-blueprint-800`}>
                          Minta akses Editor
                        </button>
                        {projectRole === 'viewer' && (
                          <button type="button" disabled={busy === 'ask:lapangan'} onClick={() => ask('lapangan')} className={`${small} border border-paper-300 hover:bg-white`}>
                            Minta peran Tim Lapangan
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {own.length === 0 && !canAsk && <p className="px-4 py-6 text-center text-paper-500">Belum ada pemberitahuan.</p>}
                {own.map((request) => (
                  <div key={request.key} className="px-4 py-3 flex items-start justify-between gap-2">
                    <p>
                      Akses {ROLE_REQUEST_LABEL[request.role]} di <strong>{request.projectName || 'proyek'}</strong>
                      <span
                        className={`ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${request.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : request.status === 'rejected' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}
                      >
                        {request.status === 'approved' ? 'disetujui' : request.status === 'rejected' ? 'ditolak' : 'menunggu'}
                      </span>
                      <span className="block text-[10.5px] text-paper-500">{formatRelativeTime(request.decidedAt || request.at)}</span>
                    </p>
                    <button
                      type="button"
                      disabled={busy === `clear:${request.key}`}
                      onClick={() => run(`clear:${request.key}`, async () => (await getAccess()).clearProjectRequest(uid, request.projectId))}
                      className={`${small} border border-paper-300 hover:bg-paper-50 shrink-0`}
                    >
                      {request.status === 'pending' ? 'Batalkan' : 'Tutup'}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {isMaster && (
              <div className="px-4 py-3 border-t border-paper-200 flex items-center justify-between gap-2 bg-paper-50">
                <p className="text-[10.5px] text-paper-600">Pemberitahuan sistem saat aplikasi di latar belakang</p>
                <button type="button" onClick={toggleSystem} className={`${small} ${systemOn ? 'bg-emerald-600 text-white' : 'border border-paper-300 bg-white'}`} aria-pressed={systemOn}>
                  {systemOn ? 'Aktif' : 'Aktifkan'}
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
