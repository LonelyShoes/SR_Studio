import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useBoQ } from '../../context/BoQContext';
import { NotificationBell } from './NotificationBell';
import { GlobalSearch } from './GlobalSearch';
import {
  FileSpreadsheet,
  Layers,
  LayoutGrid,
  SquareAsterisk,
  Building2,
  RotateCcw,
  Download,
  Inbox,
  Boxes,
  Briefcase,
  BookmarkPlus,
  FolderArchive,
  PanelTop,
  Zap,
  Droplets,
  LogOut,
  LayoutDashboard,
  Printer,
  TrendingUp,
  Home,
  DoorOpen,
  Trees,
  MoreVertical,
  ChevronDown,
  X,
  Menu,
  Search,
  Calculator,
  Package,
  PackageCheck,
  Lock,
  Cloud,
  CloudOff,
  HardHat,
  Link2,
  Loader2,
} from 'lucide-react';
import { formatRp } from '../../utils/formatters';
import { exportBoQToExcel } from '../../utils/exportExcel';
import { describeSyncPhase, useCloud } from '../../context/cloudStore';
import { confirmDialog } from '../../utils/confirm';

const SYNC_TONE_STYLES = {
  ok: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/25',
  busy: 'bg-sky-500/15 border-sky-400/40 text-sky-300 hover:bg-sky-500/25',
  warn: 'bg-amber-500/15 border-amber-400/50 text-amber-300 hover:bg-amber-500/25',
  error: 'bg-rose-500/15 border-rose-400/50 text-rose-300 hover:bg-rose-500/25',
};

/** Indikator sinkronisasi realtime + jumlah pengguna online. Klik → Pusat Sinkronisasi. */
function SyncStatusPill({ onClick }) {
  const phase = useCloud((snapshot) => snapshot.phase);
  const pending = useCloud((snapshot) => snapshot.pending);
  const presence = useCloud((snapshot) => snapshot.presence);
  const status = describeSyncPhase(phase, pending);
  const onlineCount = presence.filter((session) => session.role !== 'guest').length;
  const Icon = status.tone === 'busy' ? Loader2 : status.tone === 'ok' ? Cloud : CloudOff;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-semibold transition-all ${SYNC_TONE_STYLES[status.tone]}`}
      title={`${status.label} — ${status.detail}. Klik untuk membuka Pusat Sinkronisasi.`}
      aria-label={`Status sinkronisasi: ${status.label}. ${onlineCount} pengguna online.`}
    >
      <Icon className={`w-3.5 h-3.5 ${status.tone === 'busy' ? 'animate-spin' : ''}`} />
      <span className="hidden lg:inline max-w-[8rem] truncate">{status.label}</span>
      {onlineCount > 0 && (
        <span className="flex items-center gap-1 pl-1.5 border-l border-white/20 font-mono">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
          {onlineCount}
        </span>
      )}
    </button>
  );
}

export function Navbar() {
  const {
    state,
    activeTab,
    setActiveTab,
    grandTotal,
    filledItemsCount,
    resetProject,
    library,
    setSaveModalOpen,
    setDocumentModalOpen,
    setMaterialTakeoffModalOpen,
    scheduleConfig,
    cloudConfig,
    sessionRole,
    setCloudModalOpen,
    logoutToLandingPage,
    isTabLockedForClient,
    activeProject,
    showToast,
    copyProjectLink,
  } = useBoQ();

  // State menu popup & drawer
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [moduleDrawerOpen, setModuleDrawerOpen] = useState(false);
  const [moduleFilter, setModuleFilter] = useState('all');
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const moduleListRef = useRef(null);

  useEffect(() => {
    if (moduleDrawerOpen) {
      setModuleFilter('all');
      setTimeout(() => {
        if (moduleListRef.current) {
          moduleListRef.current.scrollTop = 0;
        }
      }, 10);
    }
  }, [moduleDrawerOpen]);

  // Menu "Kalkulator" di desktop
  const [calcMenuOpen, setCalcMenuOpen] = useState(false);

  // Keyboard shortcut Ctrl+K / Cmd+K untuk pencarian cepat modul
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setSearchModalOpen(prev => !prev);
      }
      if (e.key === 'Escape') {
        setSearchModalOpen(false);
        setMoreMenuOpen(false);
        setCalcMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const navItems = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      desc: 'Analitik & Finansial Visual',
      group: 'main',
      icon: LayoutDashboard,
      activeColor: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-900/40 ring-1 ring-blue-400/40',
      hoverColor: 'hover:bg-blue-950/70 hover:text-blue-200'
    },
    {
      id: 'boq',
      label: 'BoQ / RAB',
      desc: 'Master WBS & Anggaran Biaya',
      group: 'main',
      icon: FileSpreadsheet,
      badge: filledItemsCount > 0 ? `${filledItemsCount}` : null,
      activeColor: 'bg-blue-600 text-white shadow-md shadow-blue-900/40 ring-1 ring-blue-400/40',
      hoverColor: 'hover:bg-blue-950/70 hover:text-blue-200'
    },
    {
      id: 'schedule',
      label: 'Kurva S',
      desc: 'Time Schedule & Progres Proyek',
      group: 'main',
      icon: TrendingUp,
      activeColor: 'bg-emerald-700 text-white shadow-md shadow-emerald-900/40 ring-1 ring-emerald-400/40',
      hoverColor: 'hover:bg-emerald-950/70 hover:text-emerald-200'
    },
    {
      id: 'reports',
      label: 'Laporan',
      desc: 'Laporan Harian & Mingguan Lapangan',
      group: 'main',
      icon: HardHat,
      activeColor: 'bg-orange-700 text-white shadow-md shadow-orange-900/40 ring-1 ring-orange-400/40',
      hoverColor: 'hover:bg-orange-950/70 hover:text-orange-200'
    },
    {
      id: 'procurement',
      label: 'Pengadaan',
      desc: 'Penawaran, Pesanan & Penerimaan Material',
      group: 'main',
      icon: PackageCheck,
      activeColor: 'bg-teal-700 text-white shadow-md shadow-teal-900/40 ring-1 ring-teal-400/40',
      hoverColor: 'hover:bg-teal-950/70 hover:text-teal-200'
    },
    {
      id: 'library',
      label: 'Library RAB',
      desc: 'Arsip & Riwayat Proyek',
      group: 'main',
      icon: FolderArchive,
      badge: library.length > 0 ? `${library.length}` : null,
      activeColor: 'bg-amber-700 text-white shadow-md shadow-amber-900/40 ring-1 ring-amber-400/40',
      hoverColor: 'hover:bg-amber-950/70 hover:text-amber-200'
    },
    {
      id: 'foundation',
      label: 'Pondasi',
      desc: 'Batu Kali, Footplat & Galian',
      group: 'structure',
      icon: Building2,
      activeColor: 'bg-emerald-700 text-white shadow-md shadow-emerald-900/40 ring-1 ring-emerald-400/40',
      hoverColor: 'hover:bg-emerald-950/70 hover:text-emerald-200'
    },
    {
      id: 'concrete',
      label: 'Cor Beton',
      desc: 'Sloof, Kolom, Balok & Plat',
      group: 'structure',
      icon: Layers,
      activeColor: 'bg-cyan-700 text-white shadow-md shadow-cyan-900/40 ring-1 ring-cyan-400/40',
      hoverColor: 'hover:bg-cyan-950/70 hover:text-cyan-200'
    },
    {
      id: 'rebar',
      label: 'Tulangan Besi',
      desc: 'Besi Pokok & Sengkang Begel',
      group: 'structure',
      icon: Boxes,
      activeColor: 'bg-indigo-600 text-white shadow-md shadow-indigo-900/40 ring-1 ring-indigo-400/40',
      hoverColor: 'hover:bg-indigo-950/70 hover:text-indigo-200'
    },
    {
      id: 'roof',
      label: 'Rangka Atap',
      desc: 'Baja Ringan, Genteng & Nok',
      group: 'structure',
      icon: Home,
      activeColor: 'bg-amber-700 text-white shadow-md shadow-amber-900/40 ring-1 ring-amber-400/40',
      hoverColor: 'hover:bg-amber-950/70 hover:text-amber-200'
    },
    {
      id: 'wall',
      label: 'Dinding & Plester',
      desc: 'Bata Merah/Hebel & Acian',
      group: 'architecture',
      icon: SquareAsterisk,
      activeColor: 'bg-terracotta-600 text-white shadow-md shadow-terracotta-900/40 ring-1 ring-terracotta-400/40',
      hoverColor: 'hover:bg-terracotta-950/70 hover:text-terracotta-200'
    },
    {
      id: 'floor',
      label: 'Lantai Keramik',
      desc: 'Keramik, Plint & Waterproofing',
      group: 'architecture',
      icon: LayoutGrid,
      activeColor: 'bg-amber-700 text-white shadow-md shadow-amber-900/40 ring-1 ring-amber-400/40',
      hoverColor: 'hover:bg-amber-950/70 hover:text-amber-200'
    },
    {
      id: 'plafond',
      label: 'Plafond & Lis',
      desc: 'Gypsum, Rangka Hollow & Lis',
      group: 'architecture',
      icon: PanelTop,
      activeColor: 'bg-teal-700 text-white shadow-md shadow-teal-900/40 ring-1 ring-teal-400/40',
      hoverColor: 'hover:bg-teal-950/70 hover:text-teal-200'
    },
    {
      id: 'doors',
      label: 'Kusen & Pintu',
      desc: 'Aluminium/Kayu, Kaca & Kunci',
      group: 'architecture',
      icon: DoorOpen,
      activeColor: 'bg-sky-700 text-white shadow-md shadow-sky-900/40 ring-1 ring-sky-400/40',
      hoverColor: 'hover:bg-sky-950/70 hover:text-sky-200'
    },
    {
      id: 'mep',
      label: 'Elektrikal',
      desc: 'Kabel, Titik Lampu & Saklar',
      group: 'mep_infra',
      icon: Zap,
      activeColor: 'bg-amber-700 text-white shadow-md shadow-amber-900/40 ring-1 ring-amber-400/40',
      hoverColor: 'hover:bg-amber-950/70 hover:text-amber-200'
    },
    {
      id: 'sanitasi',
      label: 'Sanitasi',
      desc: 'Pipa Air Bersih/Kotor & Kloset',
      group: 'mep_infra',
      icon: Droplets,
      activeColor: 'bg-sky-700 text-white shadow-md shadow-sky-900/40 ring-1 ring-sky-400/40',
      hoverColor: 'hover:bg-sky-950/70 hover:text-sky-200'
    },
    {
      id: 'infrastructure',
      label: 'Infrastruktur',
      desc: 'Paving Jalan, U-Ditch & Pagar',
      group: 'mep_infra',
      icon: Trees,
      activeColor: 'bg-emerald-700 text-white shadow-md shadow-emerald-900/40 ring-1 ring-emerald-400/40',
      hoverColor: 'hover:bg-emerald-950/70 hover:text-emerald-200'
    }
  ];

  const handleExport = async () => {
    setMoreMenuOpen(false);
    try {
      await exportBoQToExcel(state, { scheduleConfig, notify: showToast });
    } catch (error) {
      showToast(`Gagal mengekspor Excel: ${error?.message || error}`, 'error');
    }
  };

  const handleReset = async () => {
    setMoreMenuOpen(false);
    if (await confirmDialog({ title: 'Mulai proyek baru?', message: 'Area kerja dikosongkan. Proyek yang sudah ada di Library tetap aman.', confirmLabel: 'Mulai baru' })) {
      resetProject();
    }
  };

  const handleSelectTab = (id) => {
    setActiveTab(id);
    setCalcMenuOpen(false);
    setModuleDrawerOpen(false);
    setSearchModalOpen(false);
  };

  const pendingCount = state.pendingQueue?.length || 0;
  const projectName = state.project?.name?.trim() || 'Proyek Konstruksi Baru';
  const projectStatusLabel = activeProject ? (activeProject.status === 'draft' ? 'Draf' : 'Live') : null;

  const activeCalculator = navItems.find((item) => item.id === activeTab && item.group !== 'main');

  // Format ringkas angka untuk mobile (misal: Rp 1,47 M atau Rp 850 Jt)
  const formatCompactRp = (val) => {
    if (!val || val <= 0) return 'Rp 0';
    if (val >= 1000000000) {
      return `Rp ${(val / 1000000000).toFixed(2).replace('.', ',')} M`;
    }
    if (val >= 1000000) {
      return `Rp ${(val / 1000000).toFixed(1).replace('.', ',')} Jt`;
    }
    return formatRp(val);
  };

  // Kelompok kalkulator di menu desktop
  const categoryGroups = [
    {
      key: 'structure',
      label: 'Struktur',
      icon: Building2,
      ids: ['foundation', 'concrete', 'rebar', 'roof']
    },
    {
      key: 'architecture',
      label: 'Arsitektur',
      icon: LayoutGrid,
      ids: ['wall', 'floor', 'plafond', 'doors']
    },
    {
      key: 'mep_infra',
      label: 'MEP & Fasum',
      icon: Zap,
      ids: ['mep', 'sanitasi', 'infrastructure']
    }
  ];


  return (
    <header className="sticky top-0 z-40 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 backdrop-blur-lg border-b border-slate-800/80 shadow-2xl text-white no-print">

      {/* ==================== TIER 1: EXECUTIVE COMMAND & ACTION BAR ==================== */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 border-b border-slate-800/60">
        <div data-header-row className="flex items-center justify-between h-14 sm:h-15 gap-2 sm:gap-4">

          {/* Logo & Project Identity */}
          <div
            className="flex items-center gap-2 sm:gap-3 cursor-pointer select-none group min-w-0 sm:flex-1"
            onClick={() => setActiveTab('dashboard')}
          >
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-slate-900 p-1 shadow-md flex items-center justify-center ring-2 ring-amber-400/40 group-hover:ring-amber-300 transition-all shrink-0 border border-white/15">
              <img src="/icon.png" alt="SR Studio" className="w-6 h-6 object-contain" />
            </div>

            <div className="min-w-0 flex-1 hidden sm:block">
              <div className="flex items-center gap-1.5">
                <span className="font-heading font-black text-xs sm:text-sm md:text-base tracking-wider text-white truncate">
                  SR STUDIO
                </span>
                <span className="hidden xl:inline text-xs uppercase font-mono tracking-widest px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-bold shrink-0">
                  TA 2026
                </span>
              </div>
              <div className="flex items-center gap-1 text-xs text-slate-400 font-sans min-w-0">
                <Briefcase className="w-3 h-3 text-slate-500 shrink-0" />
                <span className="truncate min-w-0 font-medium text-slate-300" title={projectName}>
                  {projectName}
                </span>
                {projectStatusLabel && (
                  <span
                    className={`hidden lg:inline shrink-0 px-1.5 rounded text-xs font-mono font-bold uppercase border ${
                      projectStatusLabel === 'Draf'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    }`}
                    title={
                      projectStatusLabel === 'Draf'
                        ? 'Draf: tersinkron realtime, belum disimpan sebagai proyek resmi di Library'
                        : 'Proyek Library: setiap perubahan tersinkron realtime ke semua pengguna'
                    }
                  >
                    {projectStatusLabel}
                  </span>
                )}
                {activeProject && activeProject.status !== 'draft' && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      copyProjectLink(activeProject.id, activeTab);
                    }}
                    className="shrink-0 p-0.5 rounded text-slate-400 hover:text-white hover:bg-white/10"
                    title="Salin tautan halaman ini (proyek & tab)"
                    aria-label="Salin tautan halaman ini"
                  >
                    <Link2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Action Bar (Clean & Balanced for Desktop & Mobile) */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">

            <NotificationBell />

            <SyncStatusPill onClick={() => setCloudModalOpen(true)} />

            {/* Total RAB. Di HP disembunyikan bila bilah bawah RAB sudah menampilkannya, atau bila tempatnya dipakai antrean. */}
            <button
              type="button"
              onClick={() => setActiveTab('boq')}
              className={`${activeTab === 'boq' || pendingCount > 0 ? 'hidden sm:flex' : 'flex'} items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-mono whitespace-nowrap transition-all group`}
              title="Klik untuk membuka Rincian WBS BoQ / RAB"
            >
              <span className="text-slate-400 text-xs uppercase tracking-wider font-sans hidden xl:inline">TOTAL RAB:</span>
              <span className="font-bold text-amber-300 text-xs hidden lg:inline">
                {formatRp(grandTotal)}
              </span>
              <span className="font-bold text-amber-300 text-xs lg:hidden">
                {formatCompactRp(grandTotal)}
              </span>
            </button>

            {/* Simpan ke Library Button */}
            <button
              type="button"
              onClick={() => setSaveModalOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 text-xs font-semibold font-display shadow-md shadow-amber-950/40 border border-amber-300/40 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
              title="Simpan atau Perbarui Proyek RAB ke Library"
              aria-label="Simpan"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-slate-950" />
              <span className="font-bold hidden md:inline">Simpan</span>
            </button>

            {/* Cetak SPH / PDF Button */}
            <button
              type="button"
              onClick={() => setDocumentModalOpen(true)}
              className="hidden min-[360px]:inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 via-blue-700 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-semibold font-display shadow-md shadow-blue-950/40 border border-blue-400/40 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
              title="Cetak Surat Penawaran Harga (SPH) & Format Dokumen Resmi"
              aria-label="Cetak SPH"
            >
              <Printer className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="font-bold hidden md:inline">Cetak SPH</span>
            </button>

            {/* Pending Queue Indicator (if any) */}
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('boq')}
                className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-300 text-xs font-mono font-semibold transition-all animate-pulse"
                title={`${pendingCount} usulan dari kalkulator siap dimasukkan ke BoQ`}
              >
                <Inbox className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Antrian:</span>
                <b>{pendingCount}</b>
              </button>
            )}

            {/* Device & User Actions Popover Menu (...) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen(prev => !prev)}
                className={`p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl text-slate-300 hover:text-white border transition-all flex items-center gap-1.5 text-xs font-mono ${
                  moreMenuOpen ? 'bg-slate-800 border-slate-600 text-white' : 'bg-slate-900 border-slate-800 hover:bg-slate-800'
                }`}
                title="Menu Pengaturan & Perangkat"
              >
                {cloudConfig.isMasterDevice ? (
                  <span className="hidden lg:inline text-amber-400 font-semibold">👑 Master</span>
                ) : (
                  <span className="hidden lg:inline text-emerald-400 font-semibold">{sessionRole === 'editor' ? '✏️ Editor' : '👁️ Peninjau'}</span>
                )}
                <MoreVertical className="w-4 h-4" />
              </button>

              {/* Floating Dropdown Card */}
              {moreMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-black/40 backdrop-blur-xs"
                    onClick={() => setMoreMenuOpen(false)}
                  />

                  <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-2.5 z-50 text-xs space-y-1 animate-fadeIn font-sans">

                    <div className="p-2.5 rounded-xl bg-slate-800/90 border border-slate-700 text-slate-300 mb-1">
                      <div className="flex items-center justify-between text-xs font-semibold text-white">
                        <span>Peran Akun:</span>
                        {cloudConfig.isMasterDevice ? (
                          <span className="text-amber-400 font-mono flex items-center gap-1">👑 Master</span>
                        ) : (
                          <span className="text-emerald-400 font-mono flex items-center gap-1">{sessionRole === 'editor' ? '✏️ Editor' : '👁️ Peninjau'}</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 mt-1">
                        {cloudConfig.isMasterDevice
                          ? 'Akses penuh. Setiap input tersinkron realtime ke semua pengguna.'
                          : sessionRole === 'editor'
                            ? 'Menyunting proyek (kecuali proyek yang dibatasi Master). Tersinkron realtime.'
                            : 'Melihat data secara realtime. Akses Editor per proyek diberikan oleh Master.'}
                      </p>
                    </div>

                    {/* Simpan: hanya HP, karena tombolnya tersembunyi di header */}
                    <button
                      type="button"
                      onClick={() => { setSaveModalOpen(true); setMoreMenuOpen(false); }}
                      className="w-full sm:hidden flex items-center gap-2.5 p-2 rounded-xl text-amber-300 hover:bg-amber-500/20 font-semibold transition-colors"
                    >
                      <BookmarkPlus className="w-4 h-4 text-amber-400" />
                      <span>Simpan ke Library Proyek</span>
                    </button>

                    {/* Cetak: hanya layar < 360 px, karena tombolnya tersembunyi di header */}
                    <button
                      type="button"
                      onClick={() => { setDocumentModalOpen(true); setMoreMenuOpen(false); }}
                      className="w-full min-[360px]:hidden flex items-center gap-2.5 p-2 rounded-xl text-blue-300 hover:bg-blue-500/20 font-semibold transition-colors"
                    >
                      <Printer className="w-4 h-4 text-blue-300" />
                      <span>Cetak SPH</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExport}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl text-emerald-300 hover:bg-emerald-500/20 font-semibold transition-colors"
                    >
                      <Download className="w-4 h-4 text-emerald-400" />
                      <span>Download File Excel (.xlsx)</span>
                    </button>

                    {/* BOM Rekap Material for menu popup */}
                    <button
                      type="button"
                      onClick={() => { setMaterialTakeoffModalOpen(true); setMoreMenuOpen(false); }}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl text-teal-300 hover:bg-teal-500/20 font-semibold transition-colors"
                    >
                      <Package className="w-4 h-4 text-teal-400" />
                      <span>Rekap Belanja Material (BOM)</span>
                    </button>

                    {/* Pusat Sinkronisasi (semua peran) */}
                    <button
                      type="button"
                      onClick={() => { setCloudModalOpen(true); setMoreMenuOpen(false); }}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Cloud className="w-4 h-4 text-amber-400" />
                      <span>{cloudConfig.isMasterDevice ? 'Sinkronisasi & Anggota' : 'Pusat Sinkronisasi & Aktivitas'}</span>
                    </button>

                    {/* Keluar akun */}
                    <button
                      type="button"
                      onClick={() => { logoutToLandingPage(); setMoreMenuOpen(false); }}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <LogOut className="w-4 h-4 text-slate-400" />
                      <span>Keluar dari Akun</span>
                    </button>

                    <div className="pt-1 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={handleReset}
                        className="w-full flex items-center gap-2.5 p-2 rounded-xl text-rose-400 hover:bg-rose-500/15 font-semibold transition-colors"
                      >
                        <RotateCcw className="w-4 h-4 text-rose-400" />
                        <span>Reset Proyek (Mulai Baru)</span>
                      </button>
                    </div>

                  </div>
                </>
              )}
            </div>

          </div>

        </div>
        {/* HP: nama proyek di baris sendiri agar terbaca utuh */}
        <p className="sm:hidden truncate pb-1.5 text-xs font-medium text-slate-300">{projectName}</p>
      </div>

      {/* ==================== TIER 2: DESKTOP CLEAN GROUPED NAVIGATION ==================== */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-1.5">

        {/* MOBILE VIEW NAVIGATION */}
        <div className="lg:hidden flex items-center gap-2">
          <button
            type="button"
            onClick={() => setModuleDrawerOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold border border-slate-700 shrink-0 shadow-sm"
          >
            <Menu className="w-3.5 h-3.5 text-amber-400" />
            <span className="font-bold">Modul ({navItems.length})</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {/* Quick horizontal scroll of main tabs */}
          <nav className="flex-1 flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5 scroll-smooth">
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const isLocked = isTabLockedForClient(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                    isActive ? item.activeColor : 'text-slate-300 bg-slate-900/80 border border-slate-800/80'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                  {isLocked && (
                    <Lock className="w-3 h-3 text-amber-400 shrink-0" title="Khusus Editor — minta akses dari Master" />
                  )}
                  {item.badge && !isLocked && (
                    <span className="px-1.5 py-0.2 rounded-full text-xs font-mono bg-emerald-700 text-white font-bold">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* DESKTOP: satu baris — halaman utama, menu Kalkulator, pencarian */}
        <div className="hidden lg:flex items-center gap-1.5">
          {navItems.filter((item) => item.group === 'main').map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isLocked = isTabLockedForClient(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={`${item.label} — ${item.desc}${isLocked ? ' (khusus Editor)' : ''}`}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                  isActive ? item.activeColor : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                <span>{item.label}</span>
                {isLocked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                {item.badge && !isLocked && (
                  <span className="px-1.5 rounded-full text-xs font-mono bg-emerald-700 text-white font-bold">{item.badge}</span>
                )}
              </button>
            );
          })}

          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => setCalcMenuOpen((open) => !open)}
              aria-expanded={calcMenuOpen}
              aria-controls="menu-kalkulator"
              aria-label={activeCalculator ? `Kalkulator: ${activeCalculator.label}` : 'Kalkulator'}
              className={`flex max-w-full items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                activeCalculator ? 'bg-slate-800 text-white ring-1 ring-amber-400/60' : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Calculator className={`w-3.5 h-3.5 shrink-0 ${activeCalculator ? 'text-amber-400' : 'text-slate-400'}`} />
              <span className="truncate">
                {activeCalculator ? (
                  <>
                    <span className="hidden xl:inline">Kalkulator: </span>
                    <b className="text-amber-300">{activeCalculator.label}</b>
                  </>
                ) : (
                  'Kalkulator'
                )}
              </span>
              <ChevronDown className={`w-3 h-3 shrink-0 text-slate-400 transition-transform ${calcMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {calcMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setCalcMenuOpen(false)} />
                <div
                  id="menu-kalkulator"
                  className="absolute right-0 top-full mt-2 z-50 w-[44rem] grid grid-cols-3 gap-3 rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl p-3"
                >
                  {categoryGroups.map((group) => (
                    <div key={group.key} role="group" aria-label={group.label} className="space-y-1">
                      <p className="px-2 pb-1 text-xs font-bold text-slate-400">{group.label}</p>
                      {group.ids.map((id) => {
                        const item = navItems.find((entry) => entry.id === id);
                        const ItemIcon = item.icon;
                        const isCurrent = activeTab === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => handleSelectTab(id)}
                            aria-current={isCurrent ? 'page' : undefined}
                            className={`w-full flex items-start gap-2 p-2 rounded-lg text-left ${isCurrent ? item.activeColor : 'text-slate-200 hover:bg-slate-800'}`}
                          >
                            <ItemIcon className="w-4 h-4 mt-0.5 shrink-0" />
                            <span className="min-w-0 flex-1 text-xs">
                              <span className="block font-bold">{item.label}</span>
                              <span className={`block ${isCurrent ? 'text-white' : 'text-slate-400'}`}>{item.desc}</span>
                            </span>
                            {isTabLockedForClient(id) && <Lock className="w-3 h-3 mt-0.5 shrink-0 text-amber-400" aria-label="Khusus Editor" />}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSearchModalOpen(true)}
            aria-label="Cari proyek, item, atau modul"
            className="ml-auto shrink-0 flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white text-xs"
            title="Cari proyek, item, atau modul (Ctrl + K)"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Cari</span>
            <kbd className="px-1.5 rounded bg-slate-800 border border-slate-700 text-xs font-mono">Ctrl K</kbd>
          </button>
        </div>

      </div>

      {/* ==================== PENCARIAN GLOBAL (CTRL/⌘ + K): modul, proyek, item lintas proyek ==================== */}
      {searchModalOpen && (
        <GlobalSearch
          navItems={navItems}
          activeTab={activeTab}
          isTabLocked={isTabLockedForClient}
          onSelectTab={handleSelectTab}
          onClose={() => setSearchModalOpen(false)}
        />
      )}

      {/* ==================== MODULE CATALOG MODAL (CENTERED & FILTERABLE VIA PORTAL) ==================== */}
      {moduleDrawerOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-sm animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModuleDrawerOpen(false);
          }}
        >
          <div className="relative w-full max-w-2xl bg-slate-900 rounded-3xl border border-slate-700/80 shadow-2xl overflow-hidden flex flex-col max-h-[82vh] animate-scaleUp">

            {/* Modal Header */}
            <div className="p-4 sm:p-4.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 shrink-0 rounded-xl bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center font-bold">
                  <LayoutGrid className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-heading font-black text-sm text-white uppercase tracking-wide">
                    Pilih Modul Pekerjaan
                  </h3>
                  <p className="text-xs text-slate-400">15 modul perhitungan & manajemen konstruksi terstandar.</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setModuleDrawerOpen(false)}
                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors border border-slate-700"
                title="Tutup (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Category Filter Pills */}
            <div className="px-4 py-2.5 bg-slate-950/60 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto custom-scrollbar shrink-0">
              <button
                type="button"
                onClick={() => setModuleFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  moduleFilter === 'all'
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-xs'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                Semua (15)
              </button>
              <button
                type="button"
                onClick={() => setModuleFilter('main')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  moduleFilter === 'main'
                    ? 'bg-blue-600 text-white font-bold shadow-xs'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                📋 Manajemen (4)
              </button>
              <button
                type="button"
                onClick={() => setModuleFilter('structure')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  moduleFilter === 'structure'
                    ? 'bg-emerald-700 text-white font-bold shadow-xs'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                🏗️ Struktur (4)
              </button>
              <button
                type="button"
                onClick={() => setModuleFilter('architecture')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  moduleFilter === 'architecture'
                    ? 'bg-amber-700 text-white font-bold shadow-xs'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                🎨 Arsitektur (4)
              </button>
              <button
                type="button"
                onClick={() => setModuleFilter('mep_infra')}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                  moduleFilter === 'mep_infra'
                    ? 'bg-sky-700 text-white font-bold shadow-xs'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                ⚡ MEP & Fasum (3)
              </button>
            </div>

            {/* Modal Body with Internal Scrolling */}
            <div
              ref={moduleListRef}
              className="p-4 sm:p-5 overflow-y-auto custom-scrollbar space-y-4 text-xs flex-1 min-h-0 bg-slate-900"
            >

              {/* Group 1: Modul Utama */}
              {(moduleFilter === 'all' || moduleFilter === 'main') && (
                <div>
                  <span className="text-xs font-mono uppercase font-bold text-slate-400 tracking-wider block mb-2">
                    📋 1. Manajemen RAB & Proyek
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {navItems.filter(i => i.group === 'main').map(item => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      const isLocked = isTabLockedForClient(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTab(item.id)}
                          className={`p-2.5 rounded-2xl border text-left flex items-start gap-2.5 transition-all ${
                            isActive
                              ? 'bg-blue-600 text-white border-blue-400 shadow-md font-bold'
                              : 'bg-slate-800/80 hover:bg-slate-800 text-slate-200 border-slate-700/80 hover:border-slate-600'
                          }`}
                        >
                          <div className={`p-2 rounded-xl shrink-0 ${isActive ? 'bg-white/20 text-white' : 'bg-slate-900 text-slate-400'}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="overflow-hidden min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-xs truncate">{item.label}</p>
                              {isLocked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                            </div>
                            <p className={`text-xs truncate ${isActive ? 'text-blue-100' : 'text-slate-400'}`}>{item.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Group 2: Struktur & Pondasi */}
              {(moduleFilter === 'all' || moduleFilter === 'structure') && (
                <div>
                  <span className="text-xs font-mono uppercase font-bold text-slate-400 tracking-wider block mb-2">
                    🏗️ 2. Substruktur & Struktur Beton / Baja
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {navItems.filter(i => i.group === 'structure').map(item => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      const isLocked = isTabLockedForClient(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTab(item.id)}
                          className={`p-2.5 rounded-2xl border text-left flex items-start gap-2.5 transition-all ${
                            isActive
                              ? 'bg-emerald-700 text-white border-emerald-400 shadow-md font-bold'
                              : 'bg-slate-800/80 hover:bg-slate-800 text-slate-200 border-slate-700/80 hover:border-slate-600'
                          }`}
                        >
                          <div className={`p-2 rounded-xl shrink-0 ${isActive ? 'bg-white/20 text-white' : 'bg-slate-900 text-slate-400'}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="overflow-hidden min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-xs truncate">{item.label}</p>
                              {isLocked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                            </div>
                            <p className={`text-xs truncate ${isActive ? 'text-emerald-100' : 'text-slate-400'}`}>{item.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Group 3: Arsitektur */}
              {(moduleFilter === 'all' || moduleFilter === 'architecture') && (
                <div>
                  <span className="text-xs font-mono uppercase font-bold text-slate-400 tracking-wider block mb-2">
                    🎨 3. Arsitektur & Interior
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {navItems.filter(i => i.group === 'architecture').map(item => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      const isLocked = isTabLockedForClient(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTab(item.id)}
                          className={`p-2.5 rounded-2xl border text-left flex items-start gap-2.5 transition-all ${
                            isActive
                              ? 'bg-amber-700 text-white border-amber-400 shadow-md font-bold'
                              : 'bg-slate-800/80 hover:bg-slate-800 text-slate-200 border-slate-700/80 hover:border-slate-600'
                          }`}
                        >
                          <div className={`p-2 rounded-xl shrink-0 ${isActive ? 'bg-white/20 text-white' : 'bg-slate-900 text-slate-400'}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="overflow-hidden min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-xs truncate">{item.label}</p>
                              {isLocked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                            </div>
                            <p className={`text-xs truncate ${isActive ? 'text-amber-100' : 'text-slate-400'}`}>{item.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Group 4: MEP & Infrastruktur */}
              {(moduleFilter === 'all' || moduleFilter === 'mep_infra') && (
                <div>
                  <span className="text-xs font-mono uppercase font-bold text-slate-400 tracking-wider block mb-2">
                    ⚡ 4. MEP, Sanitasi & Fasum Kawasan
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {navItems.filter(i => i.group === 'mep_infra').map(item => {
                      const Icon = item.icon;
                      const isActive = activeTab === item.id;
                      const isLocked = isTabLockedForClient(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTab(item.id)}
                          className={`p-2.5 rounded-2xl border text-left flex items-start gap-2.5 transition-all ${
                            isActive
                              ? 'bg-sky-700 text-white border-sky-400 shadow-md font-bold'
                              : 'bg-slate-800/80 hover:bg-slate-800 text-slate-200 border-slate-700/80 hover:border-slate-600'
                          }`}
                        >
                          <div className={`p-2 rounded-xl shrink-0 ${isActive ? 'bg-white/20 text-white' : 'bg-slate-900 text-slate-400'}`}>
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="overflow-hidden min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="font-bold text-xs truncate">{item.label}</p>
                              {isLocked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                            </div>
                            <p className={`text-xs truncate ${isActive ? 'text-sky-100' : 'text-slate-400'}`}>{item.desc}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            </div>

          </div>
        </div>,
        document.body
      )}

    </header>
  );
}
