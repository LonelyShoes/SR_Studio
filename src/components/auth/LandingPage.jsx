import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calculator,
  Check,
  Cloud,
  FileSpreadsheet,
  Hourglass,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
  UserRound,
} from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { authService, useAuth } from '../../context/cloudStore';
import { parseEmailLink } from '../../services/cloud/auth';
import { MASTER_EMAIL } from '../../services/cloud/config';

const inputClass =
  'w-full py-2.5 px-4 text-xs rounded-xl border border-slate-700 bg-slate-950/70 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400';
const primaryButton =
  'w-full py-3 px-5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-display font-bold text-xs shadow-lg shadow-amber-950/40 flex items-center justify-center gap-2 transition-all disabled:opacity-50';
const secondaryButton =
  'py-2.5 px-4 rounded-xl border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-50';

function Notice({ tone = 'error', children }) {
  const styles =
    tone === 'error'
      ? 'bg-red-950/60 border-red-800 text-red-300'
      : tone === 'ok'
        ? 'bg-emerald-950/60 border-emerald-800 text-emerald-300'
        : 'bg-slate-800/70 border-slate-700 text-slate-300';
  return (
    <div
      className={`p-2.5 rounded-lg border text-[11px] flex items-start gap-2 ${styles}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {tone === 'ok' ? (
        <Check className="w-4 h-4 shrink-0" />
      ) : (
        <AlertCircle className="w-4 h-4 shrink-0" />
      )}
      <span className="leading-relaxed">{children}</span>
    </div>
  );
}

/** Menjalankan aksi AuthService dan menampilkan hasilnya. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const run = async (task) => {
    setBusy(true);
    setResult(null);
    try {
      const outcome = await task();
      setResult(outcome?.message ? outcome : null);
      return outcome;
    } finally {
      setBusy(false);
    }
  };
  return { busy, result, setResult, run };
}

function ResultNotice({ result }) {
  if (!result?.message) return null;
  return <Notice tone={result.ok ? 'ok' : 'error'}>{result.message}</Notice>;
}

/* ------------------------------------------------------------------ Tempel tautan email */

/**
 * Halaman bawaan Firebase untuk tautan email gagal di proyek ini (apiKey di tautan ditolak API) dan
 * URL aksi template tidak bisa diubah. Pengguna menyalin tautan dari email ke sini; kodenya lalu
 * diterapkan oleh halaman aksi aplikasi sendiri (`AuthActionPage`).
 */
function PasteEmailLink({ hint }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const submit = (event) => {
    event.preventDefault();
    const link = parseEmailLink(text);
    if (!link) {
      setError(
        'Tautan tidak dikenali. Salin seluruh tautan dari email (diawali https://sr-tool-94937.firebaseapp.com/…).'
      );
      return;
    }
    const query = new URLSearchParams({ mode: link.mode, oobCode: link.code });
    window.location.assign(`${window.location.origin}/?${query}`);
  };
  return (
    <form
      onSubmit={submit}
      className="space-y-2 p-3 rounded-xl border border-amber-500/30 bg-amber-500/5"
    >
      <label htmlFor="email-link" className="block text-[11px] font-semibold text-amber-200">
        Tempel tautan dari email
      </label>
      <p className="text-[10px] text-slate-400 leading-relaxed">{hint}</p>
      <div className="flex gap-2">
        <input
          id="email-link"
          type="text"
          inputMode="url"
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError('');
          }}
          placeholder="https://sr-tool-94937.firebaseapp.com/__/auth/action?mode=…"
          className={`${inputClass} min-w-0`}
        />
        <button
          type="submit"
          className="px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0"
        >
          Proses
        </button>
      </div>
      {error && <Notice>{error}</Notice>}
    </form>
  );
}

/* ------------------------------------------------------------------ Masuk / daftar */

function SignInForm() {
  const { displayName, setDisplayName } = useBoQ();
  const [mode, setMode] = useState('signin'); // signin | signup | reset
  const [name, setName] = useState(() =>
    /^(Master|Klien) [0-9A-F]{4}$/.test(displayName) ? '' : displayName
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, result, setResult, run } = useAction();

  const switchMode = (next) => {
    setMode(next);
    setResult(null);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (mode === 'signin') await run(() => authService.signIn(email, password));
    else if (mode === 'reset') await run(() => authService.resetPassword(email));
    else {
      setDisplayName(name);
      await run(() => authService.signUp({ name, email, password }));
    }
  };

  const title =
    mode === 'signup'
      ? 'Buat akun'
      : mode === 'reset'
        ? 'Atur ulang kata sandi'
        : 'Masuk ke SR Studio';

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <h2 className="font-heading text-xl font-bold text-white flex items-center gap-2">
          {mode === 'signup' ? (
            <UserPlus className="w-5 h-5 text-amber-400" />
          ) : (
            <KeyRound className="w-5 h-5 text-amber-400" />
          )}
          {title}
        </h2>

        {mode === 'signup' && (
          <div>
            <label
              htmlFor="auth-name"
              className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1"
            >
              Nama (terlihat oleh pengguna lain)
            </label>
            <input
              id="auth-name"
              type="text"
              maxLength={40}
              autoComplete="name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="mis. Budi — Pelaksana Lapangan"
              className={inputClass}
            />
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1"
          >
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="nama@contoh.com"
            className={inputClass}
          />
        </div>

        {mode !== 'reset' && (
          <div>
            <label
              htmlFor="auth-password"
              className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1"
            >
              Kata sandi{mode === 'signup' ? ' (minimal 8 karakter)' : ''}
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              required
              minLength={mode === 'signup' ? 8 : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={inputClass}
            />
          </div>
        )}

        <ResultNotice result={result} />

        <button type="submit" disabled={busy} className={primaryButton}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
          <span>
            {mode === 'signup'
              ? 'Daftar & kirim email verifikasi'
              : mode === 'reset'
                ? 'Kirim tautan atur ulang'
                : 'Masuk'}
          </span>
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
          {mode === 'signin' ? (
            <>
              <button
                type="button"
                className="underline underline-offset-4 hover:text-white"
                onClick={() => switchMode('signup')}
              >
                Belum punya akun? Daftar
              </button>
              <button
                type="button"
                className="underline underline-offset-4 hover:text-white"
                onClick={() => switchMode('reset')}
              >
                Lupa kata sandi?
              </button>
            </>
          ) : (
            <button
              type="button"
              className="underline underline-offset-4 hover:text-white"
              onClick={() => switchMode('signin')}
            >
              Kembali ke halaman masuk
            </button>
          )}
        </div>
      </form>
      {mode === 'reset' && result?.ok && (
        <PasteEmailLink hint="Jangan klik tautan di email — salin tautannya (klik kanan → Salin alamat link), tempel di sini, lalu isi kata sandi baru." />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Verifikasi email */

function VerifyEmail({ user }) {
  const { busy, result, run } = useAction();
  return (
    <div className="space-y-3">
      <h2 className="font-heading text-xl font-bold text-white flex items-center gap-2">
        <MailCheck className="w-5 h-5 text-amber-400" />
        Verifikasi email Anda
      </h2>
      <p className="text-xs text-slate-300 leading-relaxed">
        Tautan verifikasi sudah dikirim ke <strong className="text-white">{user.email}</strong>.
        Verifikasi memastikan hanya pemilik email asli yang bisa meminta akses.
      </p>
      <PasteEmailLink hint="Buka email dari noreply@sr-tool-94937.firebaseapp.com, JANGAN klik tautannya — salin tautannya (klik kanan / tekan lama → Salin alamat link), tempel di sini, lalu tekan Proses. Hanya tautan di email terbaru yang berlaku." />
      <ResultNotice result={result} />
      <button
        type="button"
        disabled={busy}
        className={primaryButton}
        onClick={() => run(() => authService.refreshVerification())}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        <span>Saya sudah memverifikasi</span>
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={busy}
          className={secondaryButton}
          onClick={() => run(() => authService.resendVerification())}
        >
          <Mail className="w-4 h-4" />
          Kirim ulang
        </button>
        <SignOutButton />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Belum anggota */

function NoAccess({ user, request, isOwner }) {
  const { displayName } = useBoQ();
  const [name, setName] = useState(
    () => user.displayName || (/^(Master|Klien) [0-9A-F]{4}$/.test(displayName) ? '' : displayName)
  );
  const { busy, result, run } = useAction();

  if (isOwner) {
    return (
      <div className="space-y-3">
        <h2 className="font-heading text-xl font-bold text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-amber-400" />
          Aktifkan akun pemilik
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          <strong className="text-white">{user.email}</strong> adalah email pemilik workspace.
          Aktifkan akun ini sebagai
          <strong className="text-amber-300"> Master</strong>, lalu setujui anggota lain dari Pusat
          Sinkronisasi.
        </p>
        <ResultNotice result={result} />
        <button
          type="button"
          disabled={busy}
          className={primaryButton}
          onClick={() => run(() => authService.claimOwnership(name))}
        >
          {busy ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ShieldCheck className="w-4 h-4" />
          )}
          <span>Aktifkan sebagai Master</span>
        </button>
        <SignOutButton full />
      </div>
    );
  }

  if (request) {
    return (
      <div className="space-y-3">
        <h2 className="font-heading text-xl font-bold text-white flex items-center gap-2">
          <Hourglass className="w-5 h-5 text-amber-400" />
          Menunggu persetujuan
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          Permintaan akses untuk <strong className="text-white">{request.email}</strong> sudah
          terkirim. Halaman ini terbuka otomatis begitu Master ({MASTER_EMAIL}) menyetujuinya.
        </p>
        <ResultNotice result={result} />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            className={secondaryButton}
            onClick={() => run(() => authService.cancelRequest())}
          >
            Batalkan permintaan
          </button>
          <SignOutButton />
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => authService.requestAccess(name));
      }}
    >
      <h2 className="font-heading text-xl font-bold text-white flex items-center gap-2">
        <Lock className="w-5 h-5 text-amber-400" />
        Minta akses workspace
      </h2>
      <p className="text-xs text-slate-300 leading-relaxed">
        Akun <strong className="text-white">{user.email}</strong> belum terdaftar sebagai anggota.
        Kirim permintaan; Master akan menyetujui Anda sebagai Peninjau (melihat), Editor
        (menyunting), atau Master.
      </p>
      <div>
        <label
          htmlFor="request-name"
          className="block text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-1"
        >
          Nama Anda
        </label>
        <input
          id="request-name"
          type="text"
          maxLength={40}
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={inputClass}
        />
      </div>
      <ResultNotice result={result} />
      <button type="submit" disabled={busy || !name.trim()} className={primaryButton}>
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
        <span>Kirim permintaan akses</span>
      </button>
      <SignOutButton full />
    </form>
  );
}

function SignOutButton({ full = false }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={`${secondaryButton} ${full ? 'w-full' : ''}`}
      onClick={async () => {
        setBusy(true);
        try {
          await authService.signOut();
        } finally {
          setBusy(false);
        }
      }}
    >
      <LogOut className="w-4 h-4" />
      Keluar
    </button>
  );
}

/* ------------------------------------------------------------------ Halaman */

function GateBody() {
  const auth = useAuth();

  switch (auth.status) {
    case 'unconfigured':
      return (
        <Notice>
          Login belum dikonfigurasi: isi <code>VITE_FIREBASE_API_KEY</code> (Firebase Console →
          Project settings → Web app) lalu build ulang aplikasi. Lihat DEPLOY.md.
        </Notice>
      );
    case 'signedOut':
      return <SignInForm />;
    case 'unverified':
      return <VerifyEmail user={auth.user} />;
    case 'noAccess':
      return <NoAccess user={auth.user} request={auth.request} isOwner={auth.isOwner} />;
    case 'error':
      return (
        <div className="space-y-3">
          <Notice>{auth.error || 'Terjadi kesalahan.'}</Notice>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className={secondaryButton}
              onClick={() => window.location.reload()}
            >
              <RefreshCw className="w-4 h-4" />
              Muat ulang
            </button>
            {auth.user ? <SignOutButton /> : <span />}
          </div>
        </div>
      );
    default:
      return (
        <div
          className="flex items-center justify-center gap-2 py-8 text-xs text-slate-300"
          role="status"
        >
          <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
          {auth.status === 'checking' ? 'Memeriksa akses workspace…' : 'Memuat sesi…'}
        </div>
      );
  }
}

export function LandingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-blueprint-950 text-white flex flex-col justify-between selection:bg-amber-500 selection:text-slate-950 relative overflow-hidden">
      <div
        className="absolute inset-0 opacity-10 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.2) 1px, transparent 0)',
          backgroundSize: '32px 32px',
        }}
      />
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-amber-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-blueprint-500/15 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 max-w-5xl mx-auto px-4 py-8 sm:py-12 w-full flex-1 flex flex-col justify-center">
        <div className="text-center space-y-4 mb-8 flex flex-col items-center">
          <div className="w-16 h-16 rounded-2xl bg-white/10 p-2.5 border border-white/20 shadow-2xl backdrop-blur-md flex items-center justify-center">
            <img src="/icon.png" alt="SR Studio Logo" className="w-full h-full object-contain" />
          </div>
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/15 backdrop-blur-md text-amber-300 text-[11px] font-mono tracking-wider uppercase shadow-inner">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>SR Studio Architecture & Engineering Suite</span>
          </div>
          <h1 className="font-heading text-3xl sm:text-5xl font-black tracking-tight text-white drop-shadow-sm">
            Portal Estimator &{' '}
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500">
              BoQ Tools
            </span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto font-sans leading-relaxed">
            Masuk dengan akun Anda. Data proyek hanya terbuka bagi anggota workspace yang disetujui
            Master.
          </p>
        </div>

        <div className="max-w-md mx-auto w-full rounded-3xl p-6 sm:p-8 border border-slate-800 bg-slate-900/80 shadow-2xl backdrop-blur-xl">
          <GateBody />
        </div>

        <div className="mt-6 max-w-md mx-auto w-full grid grid-cols-2 gap-3 text-[11px] text-slate-400">
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong className="text-slate-200">Master</strong>: akses penuh, kelola anggota & akses
              proyek. <strong className="text-slate-200">Editor</strong>: menyunting proyek.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <UserRound className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              <strong className="text-slate-200">Peninjau</strong>: melihat realtime; akses Editor
              per proyek dari Master.
            </span>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-slate-800/80 grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
          {[
            {
              Icon: Calculator,
              color: 'text-amber-400',
              title: '11 Kalkulator',
              text: 'Beton, Besi, MEP, Dinding',
            },
            {
              Icon: Cloud,
              color: 'text-blue-400',
              title: 'Cloud Realtime',
              text: 'Input langsung terlihat semua perangkat',
            },
            {
              Icon: Lock,
              color: 'text-emerald-400',
              title: 'Akun & Izin',
              text: 'Ditegakkan langsung oleh database',
            },
            {
              Icon: FileSpreadsheet,
              color: 'text-green-400',
              title: 'Export Excel',
              text: 'Standar Format Tender',
            },
          ].map(({ Icon, color, title, text }) => (
            <div key={title} className="p-3 rounded-2xl bg-white/5 border border-white/5">
              <Icon className={`w-5 h-5 ${color} mx-auto mb-1.5`} />
              <p className="text-[11px] font-bold text-slate-200">{title}</p>
              <p className="text-[10px] text-slate-400">{text}</p>
            </div>
          ))}
        </div>
      </div>

      <footer className="py-4 text-center text-xs text-slate-500 border-t border-slate-900 bg-slate-950/60 font-mono">
        SR Studio BoQ Suite © 2026 • Kontak Master: {MASTER_EMAIL}
      </footer>
    </div>
  );
}
