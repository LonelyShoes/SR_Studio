import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, KeyRound, Loader2 } from 'lucide-react';
import { authService } from '../../context/cloudStore';

/**
 * Halaman tujuan tautan email Firebase Authentication (`/?mode=…&oobCode=…` — URL aksi template email\n * diarahkan ke akar situs, karena aset dibangun dengan path relatif).
 *
 * Menggantikan halaman bawaan `<proyek>.firebaseapp.com/__/auth/action`: halaman itu memakai
 * `apiKey` dari tautan, yang pada proyek ini ditolak API (401) sehingga verifikasi selalu gagal.
 * Di sini kode diterapkan memakai API key Web app aplikasi.
 */

/** @returns {{ mode: string, code: string } | null} */
export function readAuthAction(location = window.location) {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode');
  const code = params.get('oobCode');
  return mode && code ? { mode, code } : null;
}

const goHome = () => window.location.replace(`${window.location.origin}/`);

const primaryButton =
  'w-full py-3 px-5 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-all disabled:opacity-50';

function Status({ state, message }) {
  if (state === 'working') {
    return (
      <p className="flex items-center gap-2 text-xs text-slate-300" role="status">
        <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
        {message}
      </p>
    );
  }
  const ok = state === 'done';
  return (
    <div
      className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${ok ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200' : 'bg-red-950/60 border-red-800 text-red-200'}`}
      role={ok ? 'status' : 'alert'}
    >
      {ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
      <span className="leading-relaxed">{message}</span>
    </div>
  );
}

function VerifyEmailAction({ code }) {
  const [result, setResult] = useState({ state: 'working', message: 'Memverifikasi email…' });
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return; // StrictMode: kode hanya boleh diterapkan sekali
    ran.current = true;
    authService.applyEmailVerification(code).then((outcome) =>
      setResult(
        outcome.ok
          ? { state: 'done', message: 'Email Anda berhasil diverifikasi. Lanjutkan ke aplikasi untuk masuk / meminta akses.' }
          : { state: 'error', message: outcome.message }
      )
    );
  }, [code]);
  return (
    <div className="space-y-4">
      <h1 className="font-heading text-xl font-bold text-white">Verifikasi email</h1>
      <Status {...result} />
      {result.state !== 'working' && (
        <button type="button" className={primaryButton} onClick={goHome}>
          <ArrowRight className="w-4 h-4" />
          Buka SR Studio
        </button>
      )}
    </div>
  );
}

function ResetPasswordAction({ code }) {
  const [check, setCheck] = useState({ state: 'working', message: 'Memeriksa tautan…', email: '' });
  const [password, setPassword] = useState('');
  const [submit, setSubmit] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    authService.checkPasswordResetCode(code).then((outcome) =>
      setCheck(outcome.ok ? { state: 'ready', message: '', email: outcome.email } : { state: 'error', message: outcome.message })
    );
  }, [code]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    const outcome = await authService.confirmPasswordReset(code, password);
    setBusy(false);
    setSubmit({ state: outcome.ok ? 'done' : 'error', message: outcome.message });
  };

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-xl font-bold text-white flex items-center gap-2">
        <KeyRound className="w-5 h-5 text-amber-400" />
        Atur ulang kata sandi
      </h1>
      {check.state !== 'ready' ? (
        <Status {...check} />
      ) : submit?.state === 'done' ? (
        <Status {...submit} />
      ) : (
        <form onSubmit={save} className="space-y-3">
          <p className="text-xs text-slate-300">
            Akun: <strong className="text-white">{check.email}</strong>
          </p>
          <label htmlFor="new-password" className="block text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Kata sandi baru (minimal 8 karakter)
          </label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="w-full py-2.5 px-4 text-xs rounded-xl border border-slate-700 bg-slate-950/70 text-white focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          {submit?.state === 'error' && <Status {...submit} />}
          <button type="submit" disabled={busy} className={primaryButton}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            Simpan kata sandi baru
          </button>
        </form>
      )}
      {(check.state === 'error' || submit?.state === 'done') && (
        <button type="button" className={primaryButton} onClick={goHome}>
          <ArrowRight className="w-4 h-4" />
          Buka SR Studio
        </button>
      )}
    </div>
  );
}

export function AuthActionPage({ mode, code }) {
  let body;
  if (mode === 'verifyEmail') body = <VerifyEmailAction code={code} />;
  else if (mode === 'resetPassword') body = <ResetPasswordAction code={code} />;
  else {
    body = (
      <div className="space-y-4">
        <Status state="error" message="Jenis tautan ini tidak didukung SR Studio. Hubungi Master workspace." />
        <button type="button" className={primaryButton} onClick={goHome}>
          Buka SR Studio
        </button>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-blueprint-950 text-white flex items-center justify-center px-4 py-10">
      <div className="max-w-md w-full rounded-3xl p-6 sm:p-8 border border-slate-800 bg-slate-900/80 shadow-2xl">
        <div className="flex items-center gap-3 mb-5">
          <img src="/icon.png" alt="" className="w-9 h-9 rounded-xl bg-white/10 p-1" />
          <span className="text-[11px] font-mono uppercase tracking-wider text-amber-300">SR Studio</span>
        </div>
        {body}
      </div>
    </div>
  );
}
