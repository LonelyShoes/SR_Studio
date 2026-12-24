import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  blankState,
  calcTotals,
  DEFAULT_SCHEDULE_WEEKS,
  ensureOrder,
  getDefaultCategorySchedules,
  normalizeLibrary,
  normalizeLibraryProject,
  normalizeSchedule,
  normalizeState,
} from '../utils/normalize';
import * as actions from './boqActions';
import { authService, engine, engineBridge, useAuth, useCloud } from './cloudStore';
import { MASTER_EMAIL, STORAGE_KEYS } from '../services/cloud/config';
import {
  clearLegacyRole,
  defaultDisplayName,
  getClientId,
  getSessionId,
  getStoredDisplayName,
  canEditRole,
  effectiveProjectRole,
  FIELD_ROLE,
  normalizeRole,
  ROLE_LABELS,
  ROLES,
  setStoredDisplayName,
} from '../services/cloud/identity';
import { localStore } from '../services/storage/localStore';
import { UndoHistory, applyDocPatch, treeOf } from './undoHistory';
import { useUrlRoute } from '../hooks/useUrlRoute';
import { useRemoteChanges } from '../hooks/useRemoteChanges';
import { describeRemote, summarizeRemote } from '../utils/collab';
import { buildRoute, pageTitle, shareUrl } from '../utils/routes';
import { describeRecords, revertPatch } from '../services/cloud/changes';
import { applyPriceListPlan, planPriceListApply, refreshAnalysesFromList } from '../utils/priceList';
import { mergeRabImport } from '../utils/importRab';
import { CALCULATORS, PLAN_KEYS, captureInputs, createTrace, restoredInputs } from '../utils/calcTrace';
import { calculatorStore, isLocalOnlyCalculatorKey } from '../hooks/usePersistentCalculatorState';
import { confirmDialog, copyDialog } from '../utils/confirm';

const BoQContext = createContext(null);

// Re-export agar import lama (`from '../context/BoQContext'`) tetap berfungsi.
export { getDefaultCategorySchedules, normalizeState, normalizeLibraryProject, normalizeLibrary };

/** Tab yang selalu bisa dibuka Peninjau (hanya melihat). Tab lain butuh peran Editor/Master. */
export const VIEWER_TABS = Object.freeze(['dashboard', 'schedule', 'reports', 'procurement', 'library']);
/** @deprecated nama lama, dipertahankan untuk komponen yang belum diperbarui. */
export const CLIENT_FREE_TABS = VIEWER_TABS;

const TAB_LABELS = {
  boq: 'BoQ (Rencana Anggaran Biaya)',
  concrete: 'Kalkulator Beton',
  rebar: 'Kalkulator Pembesian (BBS)',
  floor: 'Kalkulator Lantai & Keramik',
  wall: 'Kalkulator Pasangan Dinding & Plesteran',
  plafond: 'Kalkulator Plafond & Rangka',
  mep: 'Kalkulator MEP',
  sanitasi: 'Kalkulator Sanitasi & Plumbing',
  foundation: 'Kalkulator Pondasi & Galian',
  roof: 'Kalkulator Atap & Baja Ringan',
  doors: 'Kalkulator Kusen, Pintu & Jendela',
  infrastructure: 'Kalkulator Infrastruktur & Kawasan',
};

const todayIso = () => new Date().toISOString().slice(0, 10);
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/* ------------------------------------------------------------------ State awal (dari perangkat) */

function loadInitialState() {
  const saved = localStore.get(STORAGE_KEYS.boqState);
  return saved && (saved.categories || saved.project) ? normalizeState(saved) : blankState();
}

/** Jadwal bawaan versi lama (tidak pernah diubah pengguna) diperlakukan sebagai "belum diatur". */
function isUntouchedSchedule(schedule, categories) {
  if (schedule.durationWeeks !== DEFAULT_SCHEDULE_WEEKS || Object.keys(schedule.actualProgress).length > 0) return false;
  const matches = (defaults) =>
    Object.keys(schedule.categorySchedules).every((catId) => {
      const expected = defaults[catId];
      const actual = schedule.categorySchedules[catId];
      return expected && expected.startWeek === actual.startWeek && expected.endWeek === actual.endWeek;
    });
  return (
    matches(getDefaultCategorySchedules(DEFAULT_SCHEDULE_WEEKS)) ||
    matches(getDefaultCategorySchedules(DEFAULT_SCHEDULE_WEEKS, categories))
  );
}

function loadInitialSchedule(state) {
  const saved = normalizeSchedule(localStore.get(STORAGE_KEYS.schedule));
  return saved && !isUntouchedSchedule(saved, state.categories) ? saved : null;
}

const loadInitialDocId = () => localStore.getRaw(STORAGE_KEYS.activeDocId) || null;

export function downloadJson(filename, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ Provider */

export function BoQProvider({ children }) {
  // Dokumen kerja (RAB + jadwal). `scheduleConfig === null` berarti jadwal bawaan.
  const [state, setStateRaw] = useState(loadInitialState);
  const [scheduleConfig, setScheduleRaw] = useState(() => loadInitialSchedule(state));
  const [activeDocId, setActiveDocId] = useState(loadInitialDocId);

  // Sesi pengguna: akun Firebase Auth + peran dari `members/<uid>` (ditegakkan Security Rules).
  const auth = useAuth();
  const authUser = auth.user;
  const sessionRole = auth.status === 'member' ? normalizeRole(auth.member?.role) : null;
  const [displayName, setDisplayNameState] = useState(getStoredDisplayName);

  // UI
  const [activeTab, setActiveTabState] = useState('dashboard');
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [documentModalOpen, setDocumentModalOpen] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [materialTakeoffModalOpen, setMaterialTakeoffModalOpen] = useState(false);
  const [cloudModalOpen, setCloudModalOpen] = useState(false);
  const [modalPendingData, setModalPendingData] = useState(null); // { isOpen, items, resetFn }
  const [toastMessage, setToastMessage] = useState(null); // { text, type }

  const cloudLibrary = useCloud((snapshot) => snapshot.library);
  const cloudReady = useCloud((snapshot) => snapshot.ready);
  const isDocLoading = useCloud((snapshot) => snapshot.docLoading);
  const projectAccess = useCloud((snapshot) => snapshot.projectAccess);

  const isMaster = sessionRole === ROLES.master;
  const uid = authUser?.uid || null;
  /** Peran efektif akun ini pada sebuah proyek (tanpa proyek → peran default workspace). */
  const roleFor = useCallback(
    (docId) => (docId ? effectiveProjectRole(sessionRole, projectAccess?.[docId]?.[uid]) : sessionRole),
    [sessionRole, projectAccess, uid]
  );
  const activeRole = roleFor(activeDocId);
  /** Boleh menyunting dokumen yang sedang terbuka (atau area kerja baru bila belum ada dokumen). */
  const canEdit = canEditRole(activeRole);
  /** Boleh membuat proyek baru, menduplikasi, dan mengimpor (butuh peran default Editor/Master). */
  const canCreate = canEditRole(sessionRole);
  const effectiveName = displayName || authUser?.displayName || defaultDisplayName(sessionRole || ROLES.viewer);

  /* ---------------------------------------------------------------- Toast */

  const toastTimer = useRef(null);
  const showToast = useCallback((text, type = 'success') => {
    clearTimeout(toastTimer.current);
    setToastMessage({ text, type });
    toastTimer.current = setTimeout(() => setToastMessage(null), type === 'error' ? 6000 : 4000);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  /* ---------------------------------------------------------------- Jembatan ke SyncEngine */

  const stateRef = useRef(state);
  const docIdRef = useRef(activeDocId);
  stateRef.current = state;
  docIdRef.current = activeDocId;

  // Undo/redo: hanya edit lokal lewat `mutate` yang dicatat (data dari server & pergantian dokumen
  // tidak), sehingga undo membatalkan pekerjaan pengguna ini sendiri. Lihat undoHistory.js.
  const [undoHistory] = useState(() => new UndoHistory());
  const txCounter = useRef(0);

  const mutate = useCallback(
    (producer) => {
      const tx = ++txCounter.current;
      setStateRaw((prev) => {
        const next = ensureOrder(producer(prev));
        if (next !== prev) undoHistory.record(tx, treeOf(prev), treeOf(next));
        return next;
      });
    },
    [undoHistory]
  );

  /** Mengubah state sekaligus mencerminkannya ke engine saat itu juga (dipakai sebelum operasi cloud). */
  const mutateNow = useCallback(
    (producer) => {
      const prev = stateRef.current;
      const next = ensureOrder(producer(prev));
      if (next !== prev) undoHistory.record(++txCounter.current, treeOf(prev), treeOf(next));
      stateRef.current = next;
      setStateRaw(next);
      engine.setLocalBoq(next, docIdRef.current);
    },
    [undoHistory]
  );

  const handleDocChange = useCallback(
    (docId, info) => {
      setActiveDocId(docId);
      docIdRef.current = docId;
      const linkTo = (id) => (prev) => ({ ...prev, project: { ...prev.project, libraryId: id } });

      // Riwayat undo milik dokumen sebelumnya tidak berlaku lagi untuk isi yang baru dimuat.
      if (info.reason === 'open' || info.reason === 'reset' || (info.reason === 'deleted' && !info.keepLocal)) {
        undoHistory.clear();
      }

      switch (info.reason) {
        case 'open': {
          const next = info.state ? linkTo(docId)(info.state) : linkTo(docId)(blankState());
          setStateRaw(next);
          setScheduleRaw(info.schedule || null);
          break;
        }
        case 'create':
          setStateRaw((prev) => {
            const linked = linkTo(docId)(prev);
            return info.name ? { ...linked, project: { ...linked.project, name: info.name } } : linked;
          });
          break;
        case 'relink':
          // Area kerja lama ternyata identik dengan proyek tersimpan → cukup ditautkan kembali.
          setStateRaw(linkTo(docId));
          showToast(`Area kerja tersambung kembali ke proyek "${info.name || 'Library'}" (isi identik).`, 'info');
          break;
        case 'reset':
          setStateRaw(blankState());
          setScheduleRaw(null);
          break;
        case 'deleted':
          if (info.keepLocal) {
            setStateRaw(linkTo(null));
            showToast(
              `Proyek "${info.name || 'ini'}" sudah tidak ada di Library. Isinya tetap ada di perangkat ini sebagai draf.`,
              'info'
            );
          } else {
            setStateRaw(blankState());
            setScheduleRaw(null);
            showToast(`Proyek "${info.name || 'ini'}" telah dihapus dari Library oleh pengguna lain.`, 'info');
          }
          break;
        case 'diverged':
          setStateRaw(linkTo(null));
          showToast(
            `Perubahan lokal pada "${info.name || 'proyek'}" yang belum pernah disimpan dijadikan draf terpisah. ` +
              'Tekan Simpan untuk memperbarui proyek aslinya.',
            'info'
          );
          break;
        default:
          setStateRaw(linkTo(null));
      }
    },
    [showToast, undoHistory]
  );

  // Jembatan dipasang saat render agar engine selalu memanggil versi terbaru.
  engineBridge.applyBoq = (updater) => setStateRaw((prev) => ensureOrder(updater(prev)));
  engineBridge.applySchedule = (updater) => setScheduleRaw((prev) => updater(prev));
  engineBridge.onDocChange = handleDocChange;
  engineBridge.notify = showToast;
  engineBridge.identity = {
    id: getClientId(),
    uid: authUser?.uid || null,
    sessionId: getSessionId(),
    name: effectiveName,
    role: sessionRole || 'guest',
  };

  // Sesi dokumen dilanjutkan sekali, sebelum efek sinkronisasi pertama berjalan.
  const resumed = useRef(false);
  if (!resumed.current) {
    resumed.current = true;
    clearLegacyRole();
    engine.resume(activeDocId, { state, schedule: scheduleConfig });
  }

  useEffect(() => {
    authService.start();
  }, []);

  // Engine (koneksi data) baru berjalan setelah akun terbukti anggota workspace. Bila akses
  // dicabut atau akun keluar saat engine berjalan, halaman dimuat ulang agar tidak ada sesi data
  // yang tertinggal atas nama akun sebelumnya.
  const engineStarted = useRef(false);
  useEffect(() => {
    if (sessionRole) {
      engineStarted.current = true;
      engine.start();
    } else if (engineStarted.current && auth.status !== 'loading' && auth.status !== 'checking') {
      engine.commit();
      window.location.reload();
    }
  }, [sessionRole, auth.status]);


  useEffect(() => {
    engine.setLocalBoq(state, activeDocId);
  }, [state, activeDocId]);

  useEffect(() => {
    engine.setLocalSchedule(scheduleConfig, activeDocId);
  }, [scheduleConfig, activeDocId]);

  useEffect(() => {
    engine.setCanWrite(Boolean(sessionRole) && canEdit);
  }, [sessionRole, canEdit]);

  // Proyek aktif ternyata hanya boleh ditinjau (berpindah proyek / peran diturunkan Master) →
  // keluar dari tab yang menyunting agar tidak ada input yang tertahan di perangkat.
  useEffect(() => {
    if (!sessionRole || canEdit || VIEWER_TABS.includes(activeTab)) return;
    setActiveTabState('dashboard');
    showToast(`Peran Anda di proyek ini: ${ROLE_LABELS[activeRole] || 'Peninjau'} (hanya melihat).`, 'info');
  }, [sessionRole, canEdit, activeTab, activeRole, showToast]);

  useEffect(() => {
    engine.identityChanged();
  }, [sessionRole, effectiveName]);

  useEffect(() => {
    engine.setPresence({ tab: activeTab });
    if (activeTab === 'library') engine.refreshStaleSnapshots();
  }, [activeTab]);

  // Simpan seketika saat tab disembunyikan/ditutup agar tidak ada ketikan yang tertinggal.
  useEffect(() => {
    const flush = () => engine.commit();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  /* ---------------------------------------------------------------- Peran & otorisasi */

  /** Keluar dari akun. Perubahan yang belum terkirim tetap tersimpan di perangkat (outbox). */
  const signOut = useCallback(async () => {
    const pending = engine.getSnapshot().pending;
    if (
      pending > 0 &&
      !(await confirmDialog({
        title: 'Tetap keluar?',
        message: `${pending} perubahan belum terkirim ke cloud. Perubahan itu tetap tersimpan di perangkat ini dan dikirim saat akun anggota masuk lagi.`,
        confirmLabel: 'Keluar',
      }))
    ) {
      return;
    }
    setCloudModalOpen(false);
    engine.commit();
    try {
      await authService.signOut();
    } finally {
      window.location.reload();
    }
  }, []);

  const setDisplayName = useCallback((name) => {
    const clean = setStoredDisplayName(name);
    setDisplayNameState(clean);
    if (clean) authService.updateDisplayName(clean);
  }, []);

  /**
   * Menjalankan aksi bila peran mengizinkan; selain itu menjelaskan alasannya.
   * Server (Security Rules) tetap menjadi penentu akhir — ini hanya mencegah percobaan yang pasti ditolak.
   * @param {() => void} action
   * @param {{ docId?: string|null, create?: boolean, label?: string }} [scope]
   */
  const requireEditAccess = useCallback(
    (action, { docId = activeDocId, create = false, label = 'melakukan tindakan ini' } = {}) => {
      const allowed = create ? canCreate : canEditRole(roleFor(docId));
      if (allowed) {
        action();
        return true;
      }
      showToast(
        create
          ? `Peran Anda (${ROLE_LABELS[sessionRole] || 'Peninjau'}) tidak dapat ${label}. Minta Master menjadikan Anda Editor.`
          : `Anda Peninjau di proyek ini sehingga tidak dapat ${label}. Minta Master memberi akses Editor.`,
        'error'
      );
      return false;
    },
    [activeDocId, canCreate, roleFor, sessionRole, showToast]
  );

  const isTabLocked = useCallback((tabId) => !canEdit && !VIEWER_TABS.includes(tabId), [canEdit]);

  const setActiveTab = useCallback(
    (tabId) => {
      if (!isTabLocked(tabId)) {
        setActiveTabState(tabId);
        return;
      }
      const label = TAB_LABELS[tabId] || 'fitur ini';
      showToast(
        activeDocId
          ? `${label} hanya untuk Editor. Peran Anda di proyek ini: Peninjau — minta Master memberi akses Editor.`
          : `${label} hanya untuk Editor. Buka proyek yang Anda sunting dari Library, atau minta Master menjadikan Anda Editor.`,
        'info'
      );
    },
    [isTabLocked, activeDocId, showToast]
  );

  /* ---------------------------------------------------------------- Proyek & kategori */

  const updateProjectField = (field, value) => mutate((prev) => actions.setProjectField(prev, field, value));
  const updateClusterUnits = (units) => updateProjectField('clusterUnits', Math.max(1, Math.min(500, parseInt(units, 10) || 1)));
  const updateClusterTypology = (typology) => updateProjectField('clusterTypology', typology === 'shared' ? 'shared' : 'double');
  const updateClusterRowUnits = (units) => updateProjectField('clusterRowUnits', Math.max(2, Math.min(50, parseInt(units, 10) || 2)));
  const togglePpn = () => mutate(actions.togglePpn);
  const toggleCategoryExpand = (catId) => mutate((prev) => actions.toggleCategoryExpand(prev, catId));
  const expandAllCategories = (expand = true) => mutate((prev) => actions.expandAllCategories(prev, expand));
  const addCustomCategory = (name) => mutate((prev) => actions.addCategory(prev, name));

  const isStandardCategory = (catId) => {
    const category = state.categories.find((cat) => cat.id === catId);
    return Boolean(category && !category.custom);
  };

  const updateCategoryName = (catId, newName) => {
    if (!isMaster && isStandardCategory(catId)) {
      showToast('Nama kategori standar hanya dapat diubah oleh Master.', 'info');
      return;
    }
    mutate((prev) => actions.renameCategory(prev, catId, newName));
  };

  const deleteCategory = (catId) => {
    if (!isMaster && isStandardCategory(catId)) {
      showToast('Kategori standar hanya dapat dihapus oleh Master.', 'error');
      return;
    }
    mutate((prev) => actions.removeCategory(prev, catId));
  };

  /* ---------------------------------------------------------------- Item */

  const addCustomItem = (catId, uraianOrObject, satuan, harga, volume = 0) => {
    const input = actions.normalizeCustomItemInput(uraianOrObject, satuan, harga, volume);
    mutate((prev) => actions.addCustomItem(prev, catId, input));
  };

  const applyLaborTakeoff = (laborItems, targetCategoryId = 'upah_tenaga') => {
    if (!Array.isArray(laborItems) || laborItems.length === 0) return 0;
    mutate((prev) => actions.applyLaborTakeoff(prev, laborItems, targetCategoryId));
    return laborItems.length;
  };

  const updateItemVolume = (catId, itemKey, value) => mutate((prev) => actions.setItemVolume(prev, catId, itemKey, value));

  const updateItemPrice = (catId, itemKey, value) => {
    if (!isMaster) {
      const item = state.categories.find((cat) => cat.id === catId)?.items.find((it) => it.key === itemKey);
      if (item && !item.custom) {
        showToast('Harga satuan standar hanya dapat diubah oleh Master Studio.', 'error');
        return;
      }
    }
    mutate((prev) => actions.setItemPrice(prev, catId, itemKey, value));
  };

  const updateCustomItem = (catId, itemKey, uraianOrObject, maybeSatuan, maybeHarga) =>
    mutate((prev) => actions.updateCustomItem(prev, catId, itemKey, uraianOrObject, maybeSatuan, maybeHarga));

  const deleteOrResetItem = (catId, itemKey) => mutate((prev) => actions.deleteOrResetItem(prev, catId, itemKey));

  /** Menerapkan perbaikan dari Pemeriksa RAB (utils/audit.js) lewat aksi biasa — tercatat di undo & riwayat. */
  const applyAuditFix = (finding) => {
    const fix = finding?.fix;
    if (!fix) return false;
    const { catId, itemKey } = finding;
    const producers = {
      price: (prev) => actions.patchItem(prev, catId, itemKey, { harga: fix.harga, hargaDefault: fix.harga }),
      analysis: (prev) => actions.setItemAnalysis(prev, catId, itemKey, fix.analysis),
      merge: (prev) => actions.mergeItems(prev, { catId, itemKey }, { catId: fix.intoCatId, itemKey: fix.intoKey }),
      delete: (prev) => actions.deleteOrResetItem(prev, catId, itemKey),
      'delete-category': (prev) => actions.removeCategory(prev, catId),
    };
    const producer = producers[fix.type];
    if (!producer) return false;
    return requireEditAccess(() => mutate(producer), { label: 'memperbaiki RAB' });
  };

  const applySharedWallReduction = (itemKeyMap, reductionPercent = 25) => {
    const { count } = actions.applySharedWallReduction(state, itemKeyMap, reductionPercent);
    mutate((prev) => actions.applySharedWallReduction(prev, itemKeyMap, reductionPercent).state);
    showToast(`Efisiensi dinding bersama (-${reductionPercent}%) diterapkan ke ${count} item BoQ.`, 'success');
  };

  const revertSharedWallReduction = (itemKeys = null) => {
    const { count } = actions.revertSharedWallReduction(state, itemKeys);
    mutate((prev) => actions.revertSharedWallReduction(prev, itemKeys).state);
    showToast(`Volume ${count} item BoQ dikembalikan ke volume penuh.`, 'info');
  };

  /* ---------------------------------------------------------------- Analisa harga satuan (AHSP) */

  /**
   * Menambah item pekerjaan beranalisa ke kategori. Mengembalikan key item baru (untuk langsung
   * membuka editor analisanya), atau null bila tidak diizinkan.
   */
  const addAhspItem = (catId, { uraian, satuan, code, source, analysis, volume = 0 }) => {
    const key = `ahsp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const allowed = requireEditAccess(
      () => mutate((prev) => actions.addAnalysisItem(prev, catId, { key, uraian, satuan, code, source, analysis, volume })),
      { label: 'menambah item pekerjaan' }
    );
    return allowed ? key : null;
  };

  /** Menyimpan analisa item (harga satuan dihitung ulang); `null` melepas analisa. */
  const updateItemAnalysis = (catId, itemKey, analysis) =>
    requireEditAccess(() => mutate((prev) => actions.setItemAnalysis(prev, catId, itemKey, analysis)), {
      label: 'mengubah analisa harga',
    });

  /* ---------------------------------------------------------------- Daftar harga */

  /**
   * Menerapkan daftar harga ke RAB aktif: harga item standar diselaraskan (lihat planPriceListApply),
   * opsional menambah item yang belum ada & memperbarui harga dasar analisa AHSP. Satu langkah undo.
   * Mengubah harga standar adalah hak Master (sama seperti menyunting harga standar manual).
   */
  const applyPriceList = (list, options = {}) => {
    if (!isMaster) {
      showToast('Menerapkan daftar harga ke harga standar hanya dapat dilakukan Master Studio.', 'error');
      return false;
    }
    return requireEditAccess(
      () => {
        mutate((prev) => {
          let next = applyPriceListPlan(prev, planPriceListApply(prev, list, options), list);
          if (options.refreshAhsp) next = refreshAnalysesFromList(next, list).state;
          return next;
        });
        engine.logActivity({ type: 'pricelist.apply', projectId: activeDocId || undefined, projectName: state.project?.name || undefined, detail: list.name });
      },
      { label: 'menerapkan daftar harga' }
    );
  };

  /* ---------------------------------------------------------------- Komponen biaya */

  /** Biaya umum & keuntungan, kontingensi, diskon, tarif PPN & pembulatan proyek (satu langkah undo). */
  const updateCosts = (costs, ppn) =>
    requireEditAccess(() => mutate((prev) => actions.setCosts(prev, costs, ppn === undefined ? prev.ppn : ppn)), {
      label: 'mengubah komponen biaya',
    });

  /* ---------------------------------------------------------------- Impor RAB dari Excel */

  /**
   * Mengimpor RAB hasil `parseRabRows`. `mode`: 'merge' ke RAB yang sedang dibuka, atau 'new' (area kerja
   * dikosongkan dulu → menjadi draf baru). Harga item standar dari berkas hanya dipakai untuk Master.
   */
  const importRab = (parsed, { mode = 'merge', resetVolumes = false, usePrices = true } = {}) => {
    const run = () => {
      if (mode === 'new') {
        engine.closeDoc({ reset: true });
        setActiveDocId(null);
      }
      mutate((prev) => {
        const { state: next } = mergeRabImport(prev, parsed, {
          resetVolumes: mode === 'merge' && resetVolumes,
          usePrices,
          canEditStandardPrices: isMaster,
        });
        if (mode !== 'new') return next;
        const info = {};
        for (const field of ['name', 'location', 'client', 'date']) if (parsed.project?.[field]) info[field] = parsed.project[field];
        // Nama yang sudah dipakai di Library diberi akhiran agar selalu menjadi draf BARU — tanpa ini engine
        // menyambungkan area kerja yang isinya identik (mis. hasil ekspor) ke proyek aslinya.
        if (info.name && library.some((entry) => sameName(entry.name, info.name))) info.name = `${info.name} (impor)`;
        return { ...next, project: { ...next.project, ...info } };
      });
    };
    return mode === 'new'
      ? requireEditAccess(run, { create: true, label: 'membuat proyek dari berkas Excel' })
      : requireEditAccess(run, { label: 'mengimpor RAB dari Excel' });
  };

  /* ---------------------------------------------------------------- Undo / redo & riwayat */

  const canEditRef = useRef(canEdit);
  canEditRef.current = canEdit;

  const stepHistory = useCallback(
    (direction) => {
      if (!canEditRef.current) return;
      const result =
        direction === 'undo' ? undoHistory.takeUndo(treeOf(stateRef.current)) : undoHistory.takeRedo(treeOf(stateRef.current));
      if (!result) return;
      setStateRaw((prev) => applyDocPatch(prev, result.patch));
      const verb = direction === 'undo' ? 'Dibatalkan' : 'Diulang';
      if (result.skipped > 0) {
        const all = result.skipped === result.total;
        const detail = all
          ? 'Tidak ada yang diubah karena'
          : `${result.skipped} dari ${result.total} perubahan dilewati karena`;
        showToast(`${verb}: ${result.label}. ${detail} sudah diubah pengguna lain sesudahnya.`, 'info');
      } else {
        showToast(`${verb}: ${result.label}`, 'info');
      }
    },
    [undoHistory, showToast]
  );
  const undo = useCallback(() => stepHistory('undo'), [stepHistory]);
  const redo = useCallback(() => stepHistory('redo'), [stepHistory]);

  /**
   * Mengembalikan satu entri riwayat perubahan (cloud) — berlaku seperti edit biasa, jadi bisa
   * dibatalkan lagi dengan undo. Aturan yang sama dengan edit manual tetap berlaku (harga satuan
   * item standar & kategori standar hanya untuk Master).
   */
  const revertChange = (entry) =>
    requireEditAccess(
      () => {
        const current = treeOf(stateRef.current);
        let record = entry;
        if (!isMaster && entry.kind === 'item' && entry.op === 'update' && (entry.changes?.harga || entry.changes?.hargaDefault)) {
          const item = stateRef.current.categories.flatMap((cat) => cat.items).find((it) => it.key === entry.itemKey);
          if (item && !item.custom) {
            const { harga, hargaDefault, ...rest } = entry.changes;
            void harga;
            void hargaDefault;
            if (Object.keys(rest).length === 0) {
              showToast('Harga satuan standar hanya dapat diubah oleh Master Studio.', 'error');
              return;
            }
            record = { ...entry, changes: rest };
          }
        }
        if (!isMaster && entry.kind === 'category' && entry.op === 'add' && entry.snapshot?.custom !== true) {
          showToast('Kategori standar hanya dapat dihapus oleh Master.', 'error');
          return;
        }
        const result = revertPatch(record, current);
        if (!result?.patch) {
          showToast(result?.reason || 'Perubahan ini tidak dapat dikembalikan.', 'info');
          return;
        }
        mutate((prev) => applyDocPatch(prev, result.patch));
        showToast(`Dikembalikan: ${describeRecords([record])}`, 'success');
      },
      { label: 'mengembalikan perubahan' }
    );

  /* ---------------------------------------------------------------- Antrian kalkulator */

  const queueCalculatedItems = (items, resetFormFn = null) => {
    if (!Array.isArray(items) || items.length === 0) {
      showToast('Tidak ada item yang dipilih untuk dikirim.', 'warning');
      return;
    }
    // Jejak: isian kalkulator saat ini dicatat sekali per kiriman (dirujuk antrean & item RAB).
    const trace = CALCULATORS[activeTab]
      ? createTrace({ calc: activeTab, by: displayName, inputs: captureInputs(calculatorStore.snapshot(), activeTab, isLocalOnlyCalculatorKey) })
      : null;
    const queueItems = actions.formatQueueItems(items, { trace });
    mutate((prev) => actions.enqueueItems(prev, queueItems, trace));
    setModalPendingData({ isOpen: true, items: queueItems, resetFn: resetFormFn });
    showToast(`${queueItems.length} usulan masuk ke antrian BoQ.`, 'success');
  };

  const closePendingModal = () => setModalPendingData(null);

  /**
   * Memulihkan isian kalkulator dari sebuah kiriman (jejak item RAB), lalu membuka kalkulatornya. Kunci isian kalkulator
   * itu yang tidak ada di kiriman dikosongkan agar hasilnya persis seperti saat dikirim.
   */
  const restoreTraceInputs = (traceId) => {
    const trace = state.traces?.[traceId];
    const calc = trace && CALCULATORS[trace.calc];
    if (!calc) return false;
    return requireEditAccess(
      () => {
        const before = calculatorStore.snapshot();
        for (const key of Object.keys(before)) {
          // Denah dipakai semua kalkulator: tidak pernah dikosongkan karena jejak lama belum memuatnya.
          if (isLocalOnlyCalculatorKey(key) || PLAN_KEYS.includes(key) || !calc.prefixes.some((prefix) => key.startsWith(prefix))) continue;
          if (!(key in trace.inputs)) calculatorStore.set(key, undefined);
        }
        for (const [key, raw] of Object.entries(restoredInputs(trace, before))) calculatorStore.set(key, raw);
        setActiveTab(trace.calc);
        showToast(`Isian kalkulator ${trace.name} dipulihkan seperti saat dikirim.`, 'success');
      },
      { label: 'memulihkan isian kalkulator' }
    );
  };

  const applyPendingItem = (queueId, target = '__new__') => {
    mutate((prev) => actions.applyPendingItem(prev, queueId, target));
    showToast('Usulan diterapkan ke BoQ.', 'success');
  };

  const applyPlanSync = (payload, updated) =>
    requireEditAccess(
      () => {
        mutate((prev) => actions.applyPlanSync(prev, payload));
        showToast(updated > 0 ? `${updated} item diperbarui dari denah.` : 'Item sudah dicocokkan dengan denah sekarang.', 'success');
      },
      { label: 'memperbarui volume dari denah' }
    );

  const applyAllPendingItems = (targetMap = {}) => {
    mutate((prev) => actions.applyAllPendingItems(prev, targetMap));
    showToast('Semua usulan diterapkan ke BoQ.', 'success');
  };

  const dismissPendingItem = (queueId) => {
    mutate((prev) => actions.dismissPendingItem(prev, queueId));
    showToast('Item usulan dihapus dari antrian.', 'info');
  };

  const clearAllPendingItems = () => {
    mutate(actions.clearPendingItems);
    showToast('Antrian kalkulator dikosongkan.', 'info');
  };

  /* ---------------------------------------------------------------- Jadwal / Kurva S */

  const effectiveSchedule = useMemo(
    () =>
      scheduleConfig || {
        durationWeeks: DEFAULT_SCHEDULE_WEEKS,
        startDate: state.project?.date || todayIso(),
        categorySchedules: getDefaultCategorySchedules(DEFAULT_SCHEDULE_WEEKS, state.categories),
        actualProgress: {},
      },
    [scheduleConfig, state.categories, state.project?.date]
  );
  const scheduleRef = useRef(effectiveSchedule);
  scheduleRef.current = effectiveSchedule;

  /**
   * Jadwal proyek di Library adalah data bersama: Peninjau boleh melihat, mengubahnya butuh
   * peran Editor di proyek itu. Area kerja tanpa dokumen cloud tetap bebas (hanya lokal).
   */
  const mutateSchedule = (producer) => {
    const apply = () => setScheduleRaw((prev) => producer(prev || scheduleRef.current));
    if (!activeDocId) {
      apply();
      return;
    }
    requireEditAccess(apply, { label: 'mengubah jadwal & progres Kurva S' });
  };

  const updateScheduleDuration = (weeks) => {
    const duration = Math.max(2, Math.min(52, parseInt(weeks, 10) || DEFAULT_SCHEDULE_WEEKS));
    mutateSchedule((prev) => ({
      ...prev,
      durationWeeks: duration,
      categorySchedules: getDefaultCategorySchedules(duration, state.categories),
    }));
    showToast(`Durasi jadwal diatur ke ${duration} Minggu`, 'info');
  };

  const updateScheduleStartDate = (startDate) => mutateSchedule((prev) => ({ ...prev, startDate }));

  const updateCategorySchedule = (catId, startWeek, endWeek) =>
    mutateSchedule((prev) => {
      const start = Math.max(1, Math.min(prev.durationWeeks, parseInt(startWeek, 10) || 1));
      const end = Math.max(start, Math.min(prev.durationWeeks, parseInt(endWeek, 10) || 1));
      return { ...prev, categorySchedules: { ...prev.categorySchedules, [catId]: { startWeek: start, endWeek: end } } };
    });

  const updateActualProgress = (weekIdx, value) =>
    mutateSchedule((prev) => ({
      ...prev,
      actualProgress: { ...prev.actualProgress, [weekIdx]: Math.max(0, Math.min(100, parseFloat(value) || 0)) },
    }));

  const resetScheduleToDefault = () => {
    mutateSchedule((prev) => ({
      ...prev,
      categorySchedules: getDefaultCategorySchedules(prev.durationWeeks, state.categories),
      actualProgress: {},
    }));
    showToast('Jadwal & Kurva S di-reset ke rekomendasi urutan standar konstruksi.', 'info');
  };

  /* ---------------------------------------------------------------- Total & Library */

  const totals = useMemo(
    () => calcTotals(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.categories, state.ppn, state.costs]
  );
  const { subtotal, ppnAmount, grandTotal, filledItemsCount } = totals;

  /** Daftar Library: entri dokumen aktif selalu mencerminkan isi yang sedang tampil di layar. */
  const library = useMemo(
    () =>
      cloudLibrary.map((cloudEntry) => {
        // `myRole`: peran efektif akun ini di proyek tersebut (untuk lencana & tombol di Library).
        const entry = { ...cloudEntry, myRole: roleFor(cloudEntry.id) };
        return entry.id !== activeDocId
          ? entry
          : {
              ...entry,
              name: state.project?.name?.trim() || entry.name,
              client: state.project?.client?.trim() || entry.client,
              location: state.project?.location?.trim() || entry.location,
              subtotal,
              ppn: state.ppn,
              ppnAmount,
              grandTotal,
              filledItemsCount,
              categoriesCount: state.categories.length,
              stateSnapshot: state,
              scheduleSnapshot: scheduleConfig,
            };
      }),
    [cloudLibrary, activeDocId, state, scheduleConfig, subtotal, ppnAmount, grandTotal, filledItemsCount, roleFor]
  );

  const activeProject = useMemo(() => library.find((entry) => entry.id === activeDocId) || null, [library, activeDocId]);

  /** Menjalankan operasi cloud async dengan pelaporan hasil yang konsisten. */
  const runCloudTask = async (task, { success, failure = 'Operasi cloud gagal' } = {}) => {
    try {
      const result = await task();
      if (success) showToast(typeof success === 'function' ? success(result) : success, 'success');
      return result;
    } catch (error) {
      console.error('[SR Studio]', failure, error);
      showToast(`${failure}: ${error?.message || error}`, 'error');
      return undefined;
    }
  };

  const executeSaveToLibrary = async (customTitle, isNewCopy, revisionNote) => {
    const title = String(customTitle || state.project.name || 'Proyek RAB Baru').trim();
    setSaveModalOpen(false);
    if (!cloudReady) {
      if (title !== state.project.name) mutate((prev) => actions.setProjectField(prev, 'name', title));
      showToast(
        'Belum terhubung ke cloud. Data tetap aman di perangkat ini dan otomatis tersinkron saat online.',
        'info'
      );
      return;
    }

    await runCloudTask(
      async () => {
        const isSavedProject = Boolean(activeProject && activeProject.status !== 'draft');
        if (isSavedProject && isNewCopy) {
          await engine.saveAsNew({ name: title });
          return `Salinan "${title}" dibuat sebagai proyek baru di Library.`;
        }
        if (title !== state.project.name) mutateNow((prev) => actions.setProjectField(prev, 'name', title));
        if (isSavedProject) {
          await engine.checkpoint(activeDocId, { note: revisionNote || undefined });
          return `Versi "${title}" disimpan ke Riwayat. Perubahan Anda sudah tersinkron realtime.`;
        }

        // Draf / area kerja lokal: perbarui proyek tersimpan bernama sama, atau jadikan proyek baru.
        const twin = isNewCopy
          ? null
          : library.find((entry) => entry.status !== 'draft' && entry.id !== activeDocId && sameName(entry.name, title));
        if (twin) {
          await engine.mergeIntoProject(twin.id, { note: revisionNote || undefined });
          return `Proyek "${title}" diperbarui. Versi sebelumnya dicadangkan di Riwayat.`;
        }
        if (!activeDocId) engine.createFromLocal({ status: 'saved', name: title });
        else await engine.promoteDraft(activeDocId, { note: revisionNote || undefined });
        return `Proyek "${title}" tersimpan di Library & tersinkron realtime.`;
      },
      { success: (message) => message, failure: 'Gagal menyimpan ke Library' }
    );
  };

  // Menyalin / membuat proyek baru butuh peran default Editor; menyimpan versi proyek butuh Editor proyek.
  const saveToLibrary = (customTitle = null, isNewCopy = false, revisionNote = null) =>
    requireEditAccess(() => executeSaveToLibrary(customTitle, isNewCopy, revisionNote), {
      create: isNewCopy || !activeDocId,
      label: isNewCopy ? 'menyimpan proyek baru ke Library' : 'menyimpan proyek ke Library',
    });

  /** Membuka proyek dari Library; `quiet` (navigasi Back/Forward) tanpa toast. */
  const loadFromLibrary = (projectId, { quiet = false } = {}) => {
    const entry = library.find((project) => project.id === projectId);
    if (!entry) {
      showToast('Proyek tidak ditemukan di Library.', 'error');
      return;
    }
    engine.openProject(projectId);
    const role = roleFor(projectId);
    const say = (text) => !quiet && showToast(text, 'info');
    if (canEditRole(role)) {
      setActiveTabState('boq');
      say(`Proyek "${entry.name}" dibuka. Semua perubahan tersimpan & tersinkron otomatis.`);
    } else if (role === FIELD_ROLE) {
      setActiveTabState('reports');
      say(`Proyek "${entry.name}" dibuka sebagai Tim Lapangan — kirim laporan harian/mingguan dari tab Laporan.`);
    } else {
      setActiveTabState('dashboard');
      say(`Proyek "${entry.name}" dibuka untuk ditinjau (peran Anda: Peninjau).`);
    }
  };

  // Tautan langsung & tombol Back peramban (#/proyek/<id>/<tab>).
  const libraryReady = useCloud((snapshot) => snapshot.libraryReady);
  const projectAccessReady = useCloud((snapshot) => snapshot.projectAccessReady);
  useUrlRoute({
    ready: Boolean(sessionRole) && libraryReady && projectAccessReady,
    projectId: activeDocId,
    tab: activeTab,
    hasProject: (id) => library.some((project) => project.id === id),
    openProject: (id) => loadFromLibrary(id, { quiet: true }),
    canOpenTab: (tabId, projectId) => canEditRole(roleFor(projectId)) || VIEWER_TABS.includes(tabId),
    showTab: setActiveTabState,
    notify: showToast,
  });

  const activeProjectName = activeDocId ? state.project?.name || '' : '';
  useEffect(() => {
    document.title = pageTitle(activeProjectName, activeTab);
  }, [activeProjectName, activeTab]);

  // Perubahan RAB dari orang lain: baris disorot sebentar + toast (maks. sekali per 30 detik per orang).
  const [remoteRows, setRemoteRows] = useState(() => new Map());
  const remoteToastAt = useRef(new Map());
  useRemoteChanges({
    docId: activeDocId,
    onChanges: (entries) => {
      const { authors, rows } = summarizeRemote(entries);
      if (rows.size) {
        const expires = Date.now() + 8000;
        setRemoteRows((current) => {
          const next = new Map(current);
          for (const [key, info] of rows) next.set(key, { ...info, expires });
          return next;
        });
      }
      const now = Date.now();
      for (const author of authors) {
        if (now - (remoteToastAt.current.get(author.name) || 0) < 30000) continue;
        remoteToastAt.current.set(author.name, now);
        showToast(describeRemote(author), 'info');
      }
    },
  });
  useEffect(() => {
    if (!remoteRows.size) return undefined;
    // Sapu tepat saat sorotan paling awal kedaluwarsa (setiap sapuan mengubah state → dijadwalkan lagi).
    const earliest = Math.min(...[...remoteRows.values()].map((info) => info.expires));
    const timer = setTimeout(() => {
      setRemoteRows((current) => {
        const now = Date.now();
        return new Map([...current].filter(([, info]) => info.expires > now));
      });
    }, Math.max(100, earliest - Date.now() + 50));
    return () => clearTimeout(timer);
  }, [remoteRows]);

  /**
   * Hasil pencarian global → buka proyeknya, tab RAB (bila boleh menyunting), lalu BoQView menyorot baris itu.
   * @param {{ projectId: string, catId: string, itemKey: string, label?: string }} target
   */
  const [focusTarget, setFocusTarget] = useState(null);
  const goToItem = (target) => {
    if (target.projectId !== activeDocId) loadFromLibrary(target.projectId, { quiet: true });
    if (canEditRole(roleFor(target.projectId))) {
      setActiveTabState('boq');
      setFocusTarget({ ...target, nonce: Date.now() });
    } else {
      showToast(`"${target.label || 'Item'}" ada di RAB proyek ini — tab RAB khusus Editor, proyek dibuka untuk ditinjau.`, 'info');
    }
  };
  const clearFocusTarget = useCallback(() => setFocusTarget(null), []);

  /** Salin tautan proyek (dan tab) ke papan klip. */
  const copyProjectLink = async (projectId = activeDocId, tab) => {
    const url = shareUrl(window.location, { projectId, tab });
    try {
      await navigator.clipboard.writeText(url);
      showToast('Tautan disalin. Penerima perlu login & punya akses ke proyek ini.', 'success');
    } catch {
      await copyDialog({ title: 'Salin tautan ini', value: url });
    }
    return url;
  };

  const deleteFromLibrary = (projectId) => {
    if (!isMaster) {
      showToast('Akses ditolak: hanya Master yang berhak menghapus proyek dari Library.', 'error');
      return;
    }
    runCloudTask(() => engine.deleteProject(projectId), {
      success: (name) => `Proyek "${name}" dipindahkan ke Sampah (dapat dipulihkan selama 30 hari).`,
      failure: 'Gagal menghapus proyek',
    });
  };

  const duplicateLibraryProject = (projectId) =>
    requireEditAccess(
      () =>
        runCloudTask(() => engine.duplicateProject(projectId), {
          success: (copy) => `Salinan "${copy.name}" ditambahkan ke Library.`,
          failure: 'Gagal menduplikasi proyek',
        }),
      { create: true, label: 'menduplikasi proyek di Library' }
    );

  const restoreProjectRevision = (projectId, revisionId) =>
    requireEditAccess(
      () =>
        runCloudTask(() => engine.restoreRevision(projectId, revisionId), {
          success: 'Snapshot revisi dipulihkan (rollback). Versi sebelumnya dicadangkan otomatis.',
          failure: 'Gagal memulihkan revisi',
        }),
      { docId: projectId, label: 'memulihkan (rollback) snapshot revisi proyek' }
    );

  const createProjectSnapshot = (projectId, customNote = null) =>
    requireEditAccess(
      () =>
        runCloudTask(() => engine.checkpoint(projectId, { note: customNote || undefined }), {
          success: 'Snapshot cadangan berhasil disimpan.',
          failure: 'Gagal membuat snapshot',
        }),
      { docId: projectId, label: 'membuat snapshot cadangan manual' }
    );

  const deleteProjectRevision = (projectId, revisionId) =>
    requireEditAccess(
      () =>
        runCloudTask(() => engine.deleteRevision(projectId, revisionId), {
          success: 'Snapshot revisi dihapus.',
          failure: 'Gagal menghapus snapshot',
        }),
      { docId: projectId, label: 'menghapus snapshot revisi proyek' }
    );

  const loadProjectRevisions = useCallback((projectId) => engine.loadRevisions(projectId), []);
  const ensureProjectSnapshot = useCallback((projectId) => engine.ensureSnapshot(projectId), []);

  const restoreTrashedProject = (projectId) =>
    runCloudTask(() => engine.restoreFromTrash(projectId), {
      success: (name) => `Proyek "${name}" dipulihkan ke Library.`,
      failure: 'Gagal memulihkan proyek',
    });

  const purgeTrashedProject = (projectId) =>
    runCloudTask(() => engine.purgeTrash(projectId), {
      success: 'Proyek dihapus permanen dari Sampah.',
      failure: 'Gagal menghapus permanen',
    });

  /** Mengosongkan area kerja (Proyek Baru). Proyek di Library tidak terpengaruh. */
  const resetProject = () => {
    const draft = activeProject;
    engine.closeDoc({ reset: true });
    setActiveDocId(null);
    // Draf kosong milik perangkat ini tidak perlu ditinggalkan di Library.
    if (draft && draft.status === 'draft' && draft.owner?.id === getClientId() && draft.filledItemsCount === 0 && cloudReady) {
      engine.deleteProject(draft.id).catch(() => {});
    }
    showToast('Area kerja dikosongkan. Proyek yang tersimpan di Library tetap aman.', 'info');
  };

  const exportLibraryBackup = async () => {
    if (library.length === 0) {
      showToast('Library masih kosong, tidak ada data untuk diekspor.', 'info');
      return;
    }
    const data = await runCloudTask(() => engine.exportBackup(), { failure: 'Gagal menyiapkan file backup' });
    if (!data) return;
    downloadJson(`sr-studio-library-backup-${todayIso()}.json`, data);
    showToast(`File backup Library (${data.length} proyek) berhasil diunduh.`, 'success');
  };

  const importLibraryFromJson = (jsonData) =>
    requireEditAccess(async () => {
      let parsed;
      try {
        parsed = typeof jsonData === 'string' ? JSON.parse(jsonData) : jsonData;
      } catch (error) {
        showToast(`Gagal membaca file JSON: ${error.message}`, 'error');
        return;
      }
      await runCloudTask(() => engine.importBackup(parsed), {
        success: (report) =>
          `Impor selesai: ${report.created.length} proyek baru, ${report.updated.length} diperbarui, ${report.unchanged.length} sudah terbaru.`,
        failure: 'Gagal mengimpor Library',
      });
    }, { create: true, label: 'mengimpor file backup ke Library' });

  /* ---------------------------------------------------------------- Nilai context */

  const contextValue = {
    // Dokumen kerja
    state,
    subtotal,
    ppnAmount,
    grandTotal,
    filledItemsCount,
    activeLibraryId: activeDocId,
    copyProjectLink,
    remoteRows,
    goToItem,
    focusTarget,
    clearFocusTarget,
    projectRoute: buildRoute({ projectId: activeDocId, tab: activeTab }),
    activeProject,
    isDocLoading,
    updateProjectField,
    clusterUnits: state.project?.clusterUnits || 1,
    updateClusterUnits,
    clusterTypology: state.project?.clusterTypology || 'double',
    updateClusterTypology,
    clusterRowUnits: state.project?.clusterRowUnits || state.project?.clusterUnits || 4,
    updateClusterRowUnits,
    togglePpn,
    toggleCategoryExpand,
    expandAllCategories,
    updateCategoryName,
    addCustomCategory,
    deleteCategory,
    addCustomItem,
    applyLaborTakeoff,
    updateItemVolume,
    updateItemPrice,
    updateCustomItem,
    deleteOrResetItem,
    applyAuditFix,
    restoreTraceInputs,
    applyPlanSync,
    addAhspItem,
    updateItemAnalysis,
    applyPriceList,
    importRab,
    totals,
    updateCosts,
    undo,
    redo,
    undoHistory,
    revertChange,
    applySharedWallReduction,
    revertSharedWallReduction,
    queueCalculatedItems,
    modalPendingData,
    closePendingModal,
    applyPendingItem,
    applyAllPendingItems,
    dismissPendingItem,
    clearAllPendingItems,
    resetProject,
    // Jadwal
    scheduleConfig: effectiveSchedule,
    updateScheduleDuration,
    updateScheduleStartDate,
    updateCategorySchedule,
    updateActualProgress,
    resetScheduleToDefault,
    // Library
    library,
    saveToLibrary,
    loadFromLibrary,
    deleteFromLibrary,
    duplicateLibraryProject,
    restoreProjectRevision,
    createProjectSnapshot,
    deleteProjectRevision,
    loadProjectRevisions,
    ensureProjectSnapshot,
    restoreTrashedProject,
    purgeTrashedProject,
    exportLibraryBackup,
    importLibraryFromJson,
    // Navigasi & modal
    activeTab,
    setActiveTab,
    saveModalOpen,
    setSaveModalOpen,
    documentModalOpen,
    setDocumentModalOpen,
    scheduleModalOpen,
    setScheduleModalOpen,
    materialTakeoffModalOpen,
    setMaterialTakeoffModalOpen,
    cloudModalOpen,
    setCloudModalOpen,
    toastMessage,
    showToast,
    // Sesi & otorisasi
    sessionRole,
    authUser,
    isMaster,
    canEdit,
    canCreate,
    activeRole,
    roleFor,
    projectAccess,
    displayName: effectiveName,
    setDisplayName,
    signOut,
    logoutToLandingPage: signOut,
    isTabLocked,
    isTabLockedForClient: isTabLocked,
    VIEWER_TABS,
    CLIENT_FREE_TABS,
    requireEditAccess,
    // Kompatibilitas komponen lama
    cloudConfig: { isCloudEnabled: true, masterEmail: MASTER_EMAIL, isMasterDevice: isMaster },
  };

  return <BoQContext.Provider value={contextValue}>{children}</BoQContext.Provider>;
}

/** Konteks yang sama dengan sebagian nilai diganti (kalkulator yang dihitung ulang di latar). */
export const BoQOverride = BoQContext.Provider;

/** Keadaan tombol undo/redo (berlangganan riwayat undo dokumen aktif). */
export function useUndoState() {
  const { undoHistory } = useBoQ();
  return useSyncExternalStore(undoHistory.subscribe, undoHistory.getSnapshot);
}

export function useBoQ() {
  const context = useContext(BoQContext);
  if (!context) throw new Error('useBoQ must be used within a BoQProvider');
  return context;
}
