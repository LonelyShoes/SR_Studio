import React, { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';
import { BoQOverride, useBoQ } from '../../context/BoQContext';
import { engine } from '../../context/cloudStore';
import { TAB_COMPONENTS, TAB_KEYS_FOR } from '../../config/tabs';
import { CalcReplayContext } from '../../hooks/calcReplay';
import { CalculatorStore, calculatorStore, isLocalOnlyCalculatorKey } from '../../hooks/usePersistentCalculatorState';
import { IGNORE_KEY, calculatorName, matchReplay, newKinds, nextInputs, replayTabs } from '../../utils/calc/planSync';
import { captureInputs, createTrace, traceTotal } from '../../utils/calcTrace';
import { formatNumber, formatRp } from '../../utils/formatters';

const noop = () => {};
const SETTLE_MS = 80;
const TIMEOUT_MS = 20000;
const qty = (value, unit) => `${formatNumber(value, Number.isInteger(value) ? 0 : 2)} ${unit || ''}`.trim();
const same = (a, b) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-6);

class ReplayBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFail();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Kalkulator asli, dirender tersembunyi dengan isian `inputs` yang terpisah dari isian proyek. */
function Replay({ calc, inputs, onDone }) {
  const boq = useBoQ();
  const timer = useRef(0);
  const [store] = useState(() => {
    const own = new CalculatorStore('__hitung_ulang__');
    own.replaceAll(inputs);
    return own;
  });
  const replay = useMemo(() => ({
    store,
    report: (items) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => onDone({ items, snapshot: store.snapshot() }), SETTLE_MS);
    },
  }), [store, onDone]);
  useEffect(() => {
    const limit = setTimeout(() => onDone(null), TIMEOUT_MS);
    return () => {
      clearTimeout(limit);
      clearTimeout(timer.current);
    };
  }, [onDone]);
  const Calculator = TAB_COMPONENTS[calc];
  const { initialMode } = TAB_KEYS_FOR[calc] || {};
  return (
    <BoQOverride value={{ ...boq, activeTab: calc, queueCalculatedItems: noop, showToast: noop, updateClusterUnits: noop }}>
      <CalcReplayContext.Provider value={replay}>
        <Suspense fallback={null}><Calculator {...(initialMode ? { initialMode } : {})} /></Suspense>
      </CalcReplayContext.Provider>
    </BoQOverride>
  );
}

/**
 * Memperbarui item RAB yang ukurannya dari denah. Tiap kiriman dihitung dua kali oleh kalkulatornya sendiri: dengan denah
 * saat dikirim (harus menghasilkan angka yang dulu dikirim) dan dengan denah sekarang. Hanya item yang dicentang berubah.
 */
export function PlanSyncModal({ stale, values, onClose }) {
  const { state, canEdit, displayName, setActiveTab, applyPlanSync } = useBoQ();
  // Dibekukan saat dibuka: menerapkan hasil mengubah daftar kiriman yang tertinggal.
  const [input] = useState(() => ({ stale, values, state }));
  const [job, setJob] = useState(null);
  const [result, setResult] = useState(null);
  const [picked, setPicked] = useState({});
  const [hideRest, setHideRest] = useState(false);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    let count = 0;
    const { stale: traces, values: plan, state: boq } = input;
    const run = (calc, inputs) => new Promise((resolve) => {
      if (cancelled) return;
      const onDone = (output) => {
        if (!cancelled) resolve(output);
      };
      setJob({ id: (count += 1), calc, inputs, onDone });
    });
    const items = boq.categories.flatMap((cat) => cat.items.filter((item) => item.trace).map((item) => ({ catId: cat.id, item })));

    /** Hitungan baru satu kiriman: jumlah per item, isian barunya, dan jenis item yang baru muncul. */
    const recount = async ({ id, trace, peers }) => {
      const own = items.filter(({ item }) => id in item.trace);
      const { inputs, blocked } = nextInputs(trace, plan, peers);
      const out = { matches: new Map(), next: null, blocked, added: [] };
      if (blocked) return out;
      for (const tab of replayTabs(trace)) for (const mode of ['pekerjaan', 'bahan']) {
        const open = own.filter(({ item }) => !out.matches.has(item.key));
        if (!open.length) return out;
        const extra = { ...tab, sr_calc_kirim_sebagai: JSON.stringify(mode) };
        const before = await run(trace.calc, { ...trace.inputs, ...extra });
        if (!before || !open.some(({ item }) => matchReplay(item, item.trace[id], before.items, before.items))) continue;
        const after = await run(trace.calc, { ...inputs, ...extra });
        if (!after) continue;
        for (const { item } of open) {
          const match = matchReplay(item, item.trace[id], before.items, after.items);
          if (match) out.matches.set(item.key, match);
        }
        if (!out.next) {
          out.next = createTrace({ calc: trace.calc, by: displayName, inputs: captureInputs(after.snapshot, trace.calc, isLocalOnlyCalculatorKey) });
          out.added = newKinds(before.items, after.items);
        }
      }
      return out;
    };

    (async () => {
      if (boq.project?.priceList) await engine.loadPriceList(boq.project.priceList).catch(noop);
      const done = new Map();
      for (const entry of traces) done.set(entry.id, await recount(entry));
      if (cancelled) return;
      const rows = items.filter(({ item }) => Object.keys(item.trace).some((id) => done.has(id))).map(({ catId, item }) => {
        const ids = Object.keys(item.trace).filter((id) => done.has(id));
        const failed = ids.find((id) => !done.get(id).matches.has(item.key));
        const volume = Number(item.volume) || 0;
        const calc = boq.traces[failed || ids[0]].calc;
        const row = { key: item.key, catId, uraian: item.uraian, satuan: item.satuan, volume, ids, calc };
        if (failed) return { ...row, failed: done.get(failed).blocked ? 'blocked' : 'unmatched' };
        const matches = ids.map((id) => done.get(id).matches.get(item.key));
        const trace = Object.fromEntries(Object.entries(item.trace).flatMap(([id, amount]) => {
          const found = done.get(id);
          const value = found ? found.matches.get(item.key).amount : amount;
          return value > 0 ? [[found ? found.next.id : id, value]] : [];
        }));
        const next = +Object.values(trace).reduce((sum, value) => sum + value, 0).toFixed(6);
        const edited = !same(volume, traceTotal(item));
        const measured = matches.find((match) => match.measured)?.measured || null;
        const renamed = matches.length === 1 && matches[0].from === item.uraian ? matches[0].label : item.uraian;
        return { ...row, trace, next, edited, measured, harga: Number(item.harga) || 0, label: renamed, unchanged: !edited && !measured && same(volume, next) };
      });
      setPicked(Object.fromEntries(rows.filter((row) => !row.failed && !row.unchanged).map((row) => [row.key, !row.edited && row.next > 0])));
      setResult({ rows, traces: [...done.values()].map((entry) => entry.next).filter(Boolean), added: [...done].flatMap(([id, entry]) => entry.added.map((item) => ({ ...item, calc: boq.traces[id].calc }))) });
      setJob(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [input, displayName]);

  const changed = result?.rows.filter((row) => !row.failed && !row.unchanged) || [];
  const failed = result?.rows.filter((row) => row.failed) || [];
  const unchanged = result?.rows.filter((row) => row.unchanged) || [];
  const chosen = changed.filter((row) => picked[row.key]);
  const left = [...changed.filter((row) => !picked[row.key]), ...failed];
  const difference = chosen.reduce((sum, row) => sum + row.next * (row.measured?.harga ?? row.harga) - row.volume * row.harga, 0);

  const apply = () => {
    applyPlanSync({
      traces: result.traces,
      items: [
        ...chosen.map((row) => ({ catId: row.catId, itemKey: row.key, trace: row.trace, patch: { volume: row.next, uraian: row.label, ...(row.measured || {}) } })),
        // Volumenya sama: hanya denah acuannya yang diperbarui.
        ...unchanged.map((row) => ({ catId: row.catId, itemKey: row.key, trace: row.trace, patch: {} })),
      ],
    }, chosen.length);
    if (hideRest && left.length) {
      const marks = Object.fromEntries(input.stale.map((entry) => [entry.id, entry.mark]));
      calculatorStore.set(IGNORE_KEY, JSON.stringify(Object.fromEntries([...new Set(left.flatMap((row) => row.ids))].map((id) => [id, marks[id]]))));
    }
    onClose();
  };
  const canApply = canEdit && result && (chosen.length > 0 || unchanged.length > 0 || (hideRest && left.length > 0));
  const reason = { blocked: 'Dikirim sebelum pembaruan otomatis tersedia, atau sebagian elemennya sudah dihapus dari daftar.', unmatched: 'Hitungan lamanya tidak menghasilkan angka yang dulu dikirim, misalnya karena jumlah unit sudah berubah.' };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="plan-sync-title" className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-paper-300 bg-white text-paper-900 shadow-2xl">
        <div className="relative shrink-0 bg-slate-900 p-4 text-white sm:p-5">
          <button type="button" onClick={onClose} className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Tutup"><X className="h-5 w-5" /></button>
          <h3 id="plan-sync-title" className="pr-10 font-heading text-lg font-bold">Perbarui volume dari denah</h3>
          <p className="mt-1 text-xs text-slate-300">Volume baru dihitung dengan isian kalkulator saat item dikirim dan denah sekarang.</p>
        </div>

        <div className="space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
          {!result && (
            <p role="status" className="flex items-center gap-2 py-6 text-paper-700"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> {job ? `Menghitung ulang ${calculatorName(job.calc)}…` : 'Menyiapkan hitungan…'}</p>
          )}
          {changed.length > 0 && (
            <ul data-sync-changed aria-label="Item yang berubah" className="divide-y divide-paper-300 rounded-2xl border border-paper-300">
              {changed.map((row) => (
                <li key={row.key}>
                  <label className="flex min-h-[44px] cursor-pointer items-start gap-3 p-3">
                    <input type="checkbox" checked={Boolean(picked[row.key])} disabled={!canEdit} onChange={(e) => setPicked((prev) => ({ ...prev, [row.key]: e.target.checked }))} className="mt-0.5 h-4 w-4 shrink-0 accent-blueprint-600" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold">{row.uraian}</span>
                      <span className="mt-0.5 block text-paper-700">{calculatorName(row.calc)}{row.edited && '. Volume di RAB pernah diubah manual'}{row.next <= 0 && '. Tidak ada lagi di denah'}{row.measured && `. Harga satuan ${formatRp(row.harga)} → ${formatRp(row.measured.harga)} mengikuti kabel per titik`}</span>
                    </span>
                    <span className="shrink-0 text-right font-mono">
                      <span className="block text-paper-600">{qty(row.volume, row.satuan)}</span>
                      <b data-sync-next className="block">{qty(row.next, row.satuan)}</b>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {result && changed.length === 0 && failed.length === 0 && <p data-sync-same className="py-2 text-paper-800">Denahnya berubah, tetapi volume semua item tetap sama.</p>}
          {unchanged.length > 0 && changed.length + failed.length > 0 && <p className="text-paper-700">{unchanged.length} item lain volumenya tetap sama.</p>}
          {failed.length > 0 && (
            <div data-sync-failed className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-amber-950">
              <p className="font-bold">{failed.length} item perlu dikirim ulang dari kalkulatornya</p>
              <ul className="space-y-2">
                {[...new Set(failed.map((row) => `${row.calc}|${row.failed}`))].map((group) => {
                  const [calc, why] = group.split('|');
                  return (
                    <li key={group}>
                      <p>{failed.filter((row) => `${row.calc}|${row.failed}` === group).map((row) => row.uraian).join(', ')}. {reason[why]}</p>
                      <button type="button" onClick={() => { setActiveTab(calc); onClose(); }} className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 font-bold underline sm:min-h-0"><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Buka kalkulator {calculatorName(calc)}</button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {result?.added.length > 0 && <p data-sync-added className="text-paper-700">Baru muncul di denah dan belum ada di RAB: {result.added.map((item) => `${item.label} ${qty(Number(item.jumlah), item.satuan)}`).join(', ')}. Kirim dari kalkulatornya bila diperlukan.</p>}
          {result && left.length > 0 && canEdit && (
            <label className="flex min-h-[44px] items-center gap-2 text-paper-800">
              <input type="checkbox" checked={hideRest} onChange={(e) => setHideRest(e.target.checked)} className="h-4 w-4 accent-blueprint-600" />
              Biarkan {left.length} item sisanya dan jangan ingatkan sampai denah berubah lagi
            </label>
          )}
        </div>

        {result && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-paper-300 bg-paper-50 p-4">
            <p className="text-xs text-paper-800">{chosen.length > 0 && <>Biaya langsung {difference < 0 ? 'turun' : 'naik'} <b className="font-mono">{formatRp(Math.abs(difference))}</b></>}</p>
            <button type="button" onClick={apply} disabled={!canApply} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blueprint-600 px-4 text-xs font-bold text-white hover:bg-blueprint-700 disabled:opacity-40">
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> {chosen.length > 0 ? `Perbarui ${chosen.length} item` : 'Selesai diperiksa'}
            </button>
          </div>
        )}
      </div>
      {job && (
        <div hidden aria-hidden="true" data-calc-replay>
          <ReplayBoundary key={job.id} onFail={() => job.onDone(null)}><Replay calc={job.calc} inputs={job.inputs} onDone={job.onDone} /></ReplayBoundary>
        </div>
      )}
    </div>,
    document.body,
  );
}
