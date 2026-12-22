import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Circle, Loader2, PackageCheck, Trash2, X } from 'lucide-react';
import { engine } from '../../context/cloudStore';
import { DecimalInput } from '../common/DecimalInput';
import { PROCUREMENT_STATUS, fromBase, priceFromBase, priceToBase, toBase } from '../../utils/procurement';
import { todayIso } from '../reports/reportFormat';
import { baseQtyText, deltaText, deltaTone, formatNumber, formatRupiah, priceText, qtyText, shortDate } from './procurementFormat';

const field = 'w-full rounded-lg border border-paper-300 bg-white py-1.5 px-2 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/40';
const smallButton = 'inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50';

function Bar({ value, total, tone }) {
  const pct = total > 0 ? Math.min(100, (value / total) * 100) : 0;
  return (
    <div className="h-2 rounded-full bg-paper-100 overflow-hidden" aria-hidden="true">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Section({ title, count, children }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <h4 className="font-heading font-bold text-paper-900 text-sm">
        {title} {count !== undefined && <span className="font-sans font-normal text-paper-500 text-xs">({count})</span>}
      </h4>
      {children}
    </section>
  );
}

/**
 * Pengadaan satu material: perbandingan penawaran pemasok, pesanan, dan penerimaan.
 * Editor/Master mengelola semuanya; Tim Lapangan hanya mencatat penerimaan (miliknya).
 */
export function MaterialProcurementModal({ docId, row, suppliers, canEdit, canReceive, uid, onClose, showToast }) {
  const info = { name: row.name, unit: row.unit };
  const buy = row.buy;
  const unitLabel = buy ? buy.unit : row.unit;
  const reference = row.chosen || row.best;
  const [busy, setBusy] = useState('');
  const [quote, setQuote] = useState({ supplier: '', price: null, date: todayIso(), note: '' });
  const [order, setOrder] = useState(() => ({
    supplier: reference?.supplier || '',
    qty: row.remaining > 0 ? Math.round(fromBase(row.remaining, buy) * 100) / 100 : null,
    price: reference ? Math.round(priceFromBase(reference.price, buy) * 100) / 100 : null,
    date: todayIso(),
    eta: '',
    ref: '',
  }));
  const [receipt, setReceipt] = useState({ qty: null, date: todayIso(), ref: '', note: '' });

  // Pemasok terpilih/termurah berubah → isian pesanan ikut, kecuali sudah diubah pengguna.
  const refSupplier = reference?.supplier || '';
  const refPrice = reference ? Math.round(priceFromBase(reference.price, buy) * 100) / 100 : null;
  const autoFill = useRef({ supplier: refSupplier, price: refPrice });
  useEffect(() => {
    const previous = autoFill.current;
    if (previous.supplier === refSupplier && previous.price === refPrice) return;
    setOrder((current) => ({
      ...current,
      supplier: !current.supplier || current.supplier === previous.supplier ? refSupplier : current.supplier,
      price: current.price === null || current.price === previous.price ? refPrice : current.price,
    }));
    autoFill.current = { supplier: refSupplier, price: refPrice };
  }, [refSupplier, refPrice]);
  const [buyDraft, setBuyDraft] = useState({ unit: buy?.unit || '', factor: buy?.factor ?? null });

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (key, task, success) => {
    setBusy(key);
    try {
      await task();
      if (success) showToast(success, 'success');
      return true;
    } catch (error) {
      const message = String(error?.message || error);
      showToast(/PERMISSION_DENIED/i.test(message) ? 'Ditolak server: peran Anda tidak mengizinkan perubahan ini.' : message, 'error');
      return false;
    } finally {
      setBusy('');
    }
  };

  const addQuote = () =>
    run(
      'quote',
      () => engine.procurementOp('addQuote', docId, row.key, info, { ...quote, price: priceToBase(quote.price ?? 0, buy) }),
      `Penawaran ${quote.supplier.trim()} dicatat.`
    ).then((ok) => ok && setQuote({ supplier: '', price: null, date: quote.date, note: '' }));

  const addOrder = () =>
    run(
      'order',
      () => engine.procurementOp('addOrder', docId, row.key, info, { ...order, qty: toBase(order.qty ?? 0, buy), price: priceToBase(order.price ?? 0, buy) }),
      'Pesanan dicatat.'
    ).then((ok) => ok && setOrder((current) => ({ ...current, qty: null, ref: '', eta: '' })));

  const addReceipt = () =>
    run('receipt', () => engine.procurementOp('addReceipt', docId, row.key, info, { ...receipt, qty: toBase(receipt.qty ?? 0, buy) }), 'Penerimaan dicatat.').then(
      (ok) => ok && setReceipt((current) => ({ ...current, qty: null, ref: '', note: '' }))
    );

  const saveBuy = () =>
    run(
      'buy',
      () => engine.procurementOp('setBuyUnit', docId, row.key, info, buyDraft.unit.trim() && buyDraft.factor > 0 ? buyDraft : null),
      buyDraft.unit.trim() && buyDraft.factor > 0 ? `Satuan beli: 1 ${buyDraft.unit.trim()} = ${formatNumber(buyDraft.factor, 4)} ${row.unit}.` : 'Satuan beli dihapus.'
    );

  const status = PROCUREMENT_STATUS[row.status];

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="bg-white sm:rounded-3xl shadow-2xl border border-paper-300 w-full sm:max-w-3xl overflow-hidden text-paper-900 flex flex-col max-h-full sm:max-h-[92vh]" role="dialog" aria-modal="true" aria-labelledby="procurement-modal-title">
        <div className="bg-slate-900 px-5 py-4 text-white relative shrink-0">
          <button type="button" onClick={onClose} className="absolute top-3.5 right-4 text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10" aria-label="Tutup">
            <X className="w-5 h-5" />
          </button>
          <h3 id="procurement-modal-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <PackageCheck className="w-5 h-5 text-teal-300" />
            {row.name}
          </h3>
          <p className="text-[11px] text-slate-300 flex flex-wrap items-center gap-2">
            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${status.className}`}>{status.label}</span>
            {row.orphan ? 'Tidak lagi ada di BOM — catatan lama tetap disimpan.' : row.note}
          </p>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-5 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-paper-200 p-2.5">
              <p className="text-[10px] uppercase text-paper-500">Kebutuhan BOM</p>
              <p className="font-bold text-sm">{qtyText(row.need, row)}</p>
              <p className="text-[10px] text-paper-500">{baseQtyText(row.need, row)}</p>
            </div>
            <div className="rounded-xl border border-paper-200 p-2.5">
              <p className="text-[10px] uppercase text-paper-500">Harga RAB</p>
              <p className="font-bold text-sm">{row.budgetPrice > 0 ? priceText(row.budgetPrice, row) : '—'}</p>
              <p className="text-[10px] text-paper-500">Anggaran {formatRupiah(row.budget)}</p>
            </div>
            <div className="rounded-xl border border-paper-200 p-2.5 space-y-1">
              <p className="text-[10px] uppercase text-paper-500">Dipesan</p>
              <p className="font-bold text-sm">{qtyText(row.ordered, row)}</p>
              <Bar value={row.ordered} total={row.need || row.ordered} tone="bg-sky-500" />
            </div>
            <div className="rounded-xl border border-paper-200 p-2.5 space-y-1">
              <p className="text-[10px] uppercase text-paper-500">Diterima</p>
              <p className="font-bold text-sm">{qtyText(row.received, row)}</p>
              <Bar value={row.received} total={row.need || row.ordered} tone="bg-emerald-500" />
            </div>
          </div>

          {canEdit && (
            <details className="rounded-xl bg-paper-50 border border-paper-200" open={Boolean(row.buy)}>
              <summary className="cursor-pointer select-none px-2.5 py-2 text-[11px] font-semibold text-paper-700">
                Satuan beli {row.buy ? `: 1 ${row.buy.unit} = ${formatNumber(row.buy.factor, 4)} ${row.unit}` : '(opsional)'}
              </summary>
            <div className="flex flex-wrap items-end gap-2 px-2.5 pb-2.5">
              <p className="w-full text-[11px] text-paper-600">
                Jumlah & harga diisi per satuan beli, tersimpan dalam satuan BOM ({row.unit}).
                {!row.buyStored && row.buy && ' Saran otomatis — simpan untuk menetapkan.'}
              </p>
              <label className="space-y-0.5">
                <span className="text-[10px] text-paper-500">1 satuan beli</span>
                <input value={buyDraft.unit} onChange={(event) => setBuyDraft((current) => ({ ...current, unit: event.target.value.slice(0, 20) }))} placeholder="mis. sak" className={`${field} w-24`} aria-label="Nama satuan beli" />
              </label>
              <span className="pb-2">=</span>
              <label className="space-y-0.5">
                <span className="text-[10px] text-paper-500">{row.unit}</span>
                <DecimalInput value={buyDraft.factor ?? ''} onValue={(value) => setBuyDraft((current) => ({ ...current, factor: value }))} emptyValue={null} maxDigits={4} className={`${field} w-24 text-right font-mono`} aria-label="Isi satuan beli dalam satuan BOM" />
              </label>
              <button type="button" onClick={saveBuy} disabled={busy === 'buy'} className={`${smallButton} border border-paper-300 bg-white hover:bg-paper-100`}>
                Simpan satuan
              </button>
            </div>
            </details>
          )}

          <Section title="Penawaran pemasok" count={row.quotes.length}>
            {row.quotes.length === 0 ? (
              <p className="text-paper-500">Belum ada penawaran. Catat harga dari beberapa toko untuk dibandingkan.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-paper-200">
                <table className="w-full min-w-[560px] text-[11px]">
                  <thead className="bg-paper-50 text-paper-600">
                    <tr>
                      <th className="text-left font-semibold px-2.5 py-1.5">Pemasok</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Harga</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Total kebutuhan</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">vs RAB</th>
                      <th className="text-left font-semibold px-2.5 py-1.5">Tanggal</th>
                      <th className="px-2.5 py-1.5" aria-label="Aksi" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-paper-100">
                    {row.quotes.map((q, index) => {
                      const isChosen = row.chosen?.id === q.id;
                      const delta = row.budgetPrice > 0 ? (q.price - row.budgetPrice) / row.budgetPrice : null;
                      return (
                        <tr key={q.id} className={isChosen ? 'bg-teal-50/70' : ''}>
                          <td className="px-2.5 py-1.5">
                            <span className="font-semibold">{q.supplier}</span>
                            {index === 0 && row.quotes.length > 1 && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9.5px] font-bold">termurah</span>}
                            {q.note && <span className="block text-[10px] text-paper-500">{q.note}</span>}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono">{priceText(q.price, row)}</td>
                          <td className="px-2.5 py-1.5 text-right font-mono">{formatRupiah(q.price * row.need)}</td>
                          <td className={`px-2.5 py-1.5 text-right font-mono ${deltaTone(delta)}`}>{deltaText(delta)}</td>
                          <td className="px-2.5 py-1.5 text-paper-600 whitespace-nowrap">{shortDate(q.date)}</td>
                          <td className="px-2.5 py-1 text-right whitespace-nowrap">
                            {canEdit ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => run('choose', () => engine.procurementOp('choose', docId, row.key, info, isChosen ? null : q.id), isChosen ? 'Pilihan pemasok dibatalkan.' : `${q.supplier} dipilih.`)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-semibold ${isChosen ? 'text-teal-800' : 'text-paper-600 hover:bg-paper-100'}`}
                                  aria-pressed={isChosen}
                                  aria-label={`Pilih ${q.supplier}`}
                                >
                                  {isChosen ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5" />} {isChosen ? 'Dipilih' : 'Pilih'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => run('remove', () => engine.procurementOp('removeQuote', docId, row.key, q.id, { wasChosen: isChosen }), 'Penawaran dihapus.')}
                                  className="p-1 rounded-lg text-rose-700 hover:bg-rose-50"
                                  aria-label={`Hapus penawaran ${q.supplier}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            ) : (
                              isChosen && <span className="text-teal-800 font-semibold">Dipilih</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {canEdit && (
              <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr_1.4fr_auto] gap-2 items-end">
                <label className="space-y-0.5 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-paper-500">Pemasok</span>
                  <input value={quote.supplier} onChange={(event) => setQuote((current) => ({ ...current, supplier: event.target.value.slice(0, 80) }))} list="procurement-suppliers" placeholder="mis. TB Sumber Rejeki" className={field} aria-label="Nama pemasok penawaran" />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Harga / {unitLabel}</span>
                  <DecimalInput value={quote.price ?? ''} onValue={(value) => setQuote((current) => ({ ...current, price: value }))} emptyValue={null} maxDigits={2} className={`${field} text-right font-mono`} aria-label={`Harga penawaran per ${unitLabel}`} />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Tanggal</span>
                  <input type="date" value={quote.date} onChange={(event) => setQuote((current) => ({ ...current, date: event.target.value }))} className={field} aria-label="Tanggal penawaran" />
                </label>
                <label className="space-y-0.5 col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-paper-500">Catatan</span>
                  <input value={quote.note} onChange={(event) => setQuote((current) => ({ ...current, note: event.target.value.slice(0, 200) }))} placeholder="mis. franco lokasi, berlaku 7 hari" className={field} aria-label="Catatan penawaran" />
                </label>
                <button type="button" onClick={addQuote} disabled={!quote.supplier.trim() || !(quote.price > 0) || busy === 'quote'} className={`${smallButton} bg-teal-700 text-white hover:bg-teal-800 col-span-2 sm:col-span-1 justify-center`}>
                  {busy === 'quote' && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Tambah penawaran
                </button>
              </div>
            )}
          </Section>

          <Section title="Pesanan" count={row.orders.length}>
            {row.orders.length === 0 ? (
              <p className="text-paper-500">Belum ada pesanan.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-paper-200">
                <table className="w-full min-w-[560px] text-[11px]">
                  <thead className="bg-paper-50 text-paper-600">
                    <tr>
                      <th className="text-left font-semibold px-2.5 py-1.5">Tanggal</th>
                      <th className="text-left font-semibold px-2.5 py-1.5">Pemasok</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Jumlah</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Harga</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Nilai</th>
                      <th className="text-left font-semibold px-2.5 py-1.5">No. PO / nota</th>
                      <th className="px-2.5 py-1.5" aria-label="Aksi" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-paper-100">
                    {row.orders.map((o) => (
                      <tr key={o.id}>
                        <td className="px-2.5 py-1.5">
                          <span className="whitespace-nowrap">{shortDate(o.date)}</span>
                          {o.eta && <span className="block text-[10px] text-paper-500 whitespace-nowrap">tiba ±{shortDate(o.eta)}</span>}
                        </td>
                        <td className="px-2.5 py-1.5 font-semibold">{o.supplier || '—'}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{qtyText(o.qty, row)}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{priceText(o.price, row)}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{formatRupiah(o.qty * o.price)}</td>
                        <td className="px-2.5 py-1.5 text-paper-600">{o.ref || '—'}</td>
                        <td className="px-2.5 py-1 text-right">
                          {canEdit && (
                            <button type="button" onClick={() => run('remove', () => engine.procurementOp('removeOrder', docId, row.key, o.id), 'Pesanan dihapus.')} className="p-1 rounded-lg text-rose-700 hover:bg-rose-50" aria-label={`Hapus pesanan ${o.date}`}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canEdit && (
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                <label className="space-y-0.5 col-span-2">
                  <span className="text-[10px] text-paper-500">Pemasok</span>
                  <input value={order.supplier} onChange={(event) => setOrder((current) => ({ ...current, supplier: event.target.value.slice(0, 80) }))} list="procurement-suppliers" className={field} aria-label="Pemasok pesanan" />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Jumlah ({unitLabel})</span>
                  <DecimalInput value={order.qty ?? ''} onValue={(value) => setOrder((current) => ({ ...current, qty: value }))} emptyValue={null} maxDigits={2} className={`${field} text-right font-mono`} aria-label={`Jumlah pesanan (${unitLabel})`} />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Harga / {unitLabel}</span>
                  <DecimalInput value={order.price ?? ''} onValue={(value) => setOrder((current) => ({ ...current, price: value }))} emptyValue={null} maxDigits={2} className={`${field} text-right font-mono`} aria-label={`Harga pesanan per ${unitLabel}`} />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Tanggal pesan</span>
                  <input type="date" value={order.date} onChange={(event) => setOrder((current) => ({ ...current, date: event.target.value }))} className={field} aria-label="Tanggal pesanan" />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Perkiraan tiba</span>
                  <input type="date" value={order.eta} onChange={(event) => setOrder((current) => ({ ...current, eta: event.target.value }))} className={field} aria-label="Perkiraan tiba" />
                </label>
                <label className="space-y-0.5 col-span-2 sm:col-span-4">
                  <span className="text-[10px] text-paper-500">No. PO / nota</span>
                  <input value={order.ref} onChange={(event) => setOrder((current) => ({ ...current, ref: event.target.value.slice(0, 60) }))} className={field} aria-label="Nomor PO atau nota" />
                </label>
                <button type="button" onClick={addOrder} disabled={!(order.qty > 0) || !order.date || busy === 'order'} className={`${smallButton} bg-sky-700 text-white hover:bg-sky-800 col-span-2 justify-center`}>
                  {busy === 'order' && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Catat pesanan
                </button>
              </div>
            )}
          </Section>

          <Section title="Penerimaan di lokasi" count={row.receipts.length}>
            {row.receipts.length === 0 ? (
              <p className="text-paper-500">Belum ada material diterima.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-paper-200">
                <table className="w-full min-w-[480px] text-[11px]">
                  <thead className="bg-paper-50 text-paper-600">
                    <tr>
                      <th className="text-left font-semibold px-2.5 py-1.5">Tanggal</th>
                      <th className="text-right font-semibold px-2.5 py-1.5">Jumlah</th>
                      <th className="text-left font-semibold px-2.5 py-1.5">Surat jalan</th>
                      <th className="text-left font-semibold px-2.5 py-1.5">Dicatat</th>
                      <th className="px-2.5 py-1.5" aria-label="Aksi" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-paper-100">
                    {row.receipts.map((r) => (
                      <tr key={r.id}>
                        <td className="px-2.5 py-1.5 whitespace-nowrap">{shortDate(r.date)}</td>
                        <td className="px-2.5 py-1.5 text-right font-mono">{qtyText(r.qty, row)}</td>
                        <td className="px-2.5 py-1.5">
                          {r.ref || '—'}
                          {r.note && <span className="block text-[10px] text-paper-500">{r.note}</span>}
                        </td>
                        <td className="px-2.5 py-1.5 text-paper-600">{r.by.name || '—'}</td>
                        <td className="px-2.5 py-1 text-right">
                          {(canEdit || (uid && r.by.uid === uid)) && (
                            <button type="button" onClick={() => run('remove', () => engine.procurementOp('removeReceipt', docId, row.key, r.id), 'Penerimaan dihapus.')} className="p-1 rounded-lg text-rose-700 hover:bg-rose-50" aria-label={`Hapus penerimaan ${r.date}`}>
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canReceive && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Jumlah ({unitLabel})</span>
                  <DecimalInput value={receipt.qty ?? ''} onValue={(value) => setReceipt((current) => ({ ...current, qty: value }))} emptyValue={null} maxDigits={2} className={`${field} text-right font-mono`} aria-label={`Jumlah diterima (${unitLabel})`} />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Tanggal terima</span>
                  <input type="date" value={receipt.date} onChange={(event) => setReceipt((current) => ({ ...current, date: event.target.value }))} className={field} aria-label="Tanggal penerimaan" />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">No. surat jalan</span>
                  <input value={receipt.ref} onChange={(event) => setReceipt((current) => ({ ...current, ref: event.target.value.slice(0, 60) }))} className={field} aria-label="Nomor surat jalan" />
                </label>
                <label className="space-y-0.5">
                  <span className="text-[10px] text-paper-500">Catatan</span>
                  <input value={receipt.note} onChange={(event) => setReceipt((current) => ({ ...current, note: event.target.value.slice(0, 200) }))} placeholder="mis. 2 sak rusak" className={field} aria-label="Catatan penerimaan" />
                </label>
                <button type="button" onClick={addReceipt} disabled={!(receipt.qty > 0) || !receipt.date || busy === 'receipt'} className={`${smallButton} bg-emerald-700 text-white hover:bg-emerald-800 col-span-2 sm:col-span-1 justify-center`}>
                  {busy === 'receipt' && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Catat penerimaan
                </button>
              </div>
            )}
          </Section>
          <datalist id="procurement-suppliers">
            {suppliers.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
      </div>
    </div>,
    document.body
  );
}
