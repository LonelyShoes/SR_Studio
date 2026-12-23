import React, { useEffect, useMemo, useState } from 'react';
import { History, Loader2, RotateCcw, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { engine } from '../../context/cloudStore';
import { treeOf } from '../../context/undoHistory';
import { FIELD_LABELS, MONEY_FIELDS, fieldValue, valueAtPath } from '../../services/cloud/changes';
import { encodeKey } from '../../services/cloud/keys';
import { formatNumber, formatRp } from '../../utils/formatters';
import { formatRelativeTime, initialsOf } from '../../utils/activity';
import { describeAnalysisChange } from '../../utils/ahsp';
import { confirmDialog } from '../../utils/confirm';

const FILTERS = [
  { id: 'all', label: 'Semua' },
  { id: 'item', label: 'Item' },
  { id: 'category', label: 'Kategori' },
  { id: 'project', label: 'Proyek' },
];

const OP_BADGE = {
  add: { text: 'Ditambah', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  remove: { text: 'Dihapus', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  update: { text: 'Diubah', className: 'bg-blueprint-50 text-blueprint-700 border-blueprint-200' },
};

function formatValue(field, value) {
  if (typeof value === 'boolean') return value ? 'Ya' : 'Tidak';
  if (MONEY_FIELDS.has(field)) return formatRp(Number(value) || 0);
  if (typeof value === 'number') return formatNumber(value, Number.isInteger(value) ? 0 : 2);
  return value === '' ? '(kosong)' : `"${value}"`;
}

const dayLabel = (at) => {
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 24 * 60 * 60 * 1000);
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(date, today)) return 'Hari ini';
  if (same(date, yesterday)) return 'Kemarin';
  return date.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

/** Path field pada pohon dokumen saat ini untuk menampilkan "sekarang: …". */
function currentPath(entry, field) {
  if (entry.kind === 'item') return `cats/${encodeKey(entry.catId)}/items/${encodeKey(entry.itemKey)}/${field}`;
  if (entry.kind === 'category') return `cats/${encodeKey(entry.catId)}/${field}`;
  if (entry.kind === 'project') return `project/${field}`;
  return field;
}

const ACTION_LABEL = {
  update: 'Kembalikan nilai sebelumnya',
  add: 'Batalkan penambahan',
  remove: 'Pulihkan',
};

/**
 * Riwayat perubahan dokumen aktif dari cloud (siapa mengubah apa, dari berapa ke berapa).
 * Dengan `itemKey` hanya menampilkan riwayat satu item. Untuk proyek yang tidak sedang dibuka
 * (mis. dari Library) tampilan hanya-baca: nilai "sekarang" & tombol kembalikan butuh dokumen aktif.
 */
export function ChangeHistoryModal({ docId, itemKey, itemLabel, title, onClose }) {
  const { state, canEdit, revertChange, activeProject, activeLibraryId } = useBoQ();
  const isActiveDoc = docId === activeLibraryId;
  const canRevert = canEdit && isActiveDoc;
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    let stop = () => {};
    setEntries(null);
    setError('');
    try {
      stop = engine.watchChangeHistory(docId, setEntries, (err) => setError(err?.message || String(err)), { itemKey });
    } catch (err) {
      setError(err?.message || String(err));
    }
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      stop();
      window.removeEventListener('keydown', onKey);
    };
  }, [docId, itemKey, onClose]);

  const current = isActiveDoc ? treeOf(state) : null;
  const visible = useMemo(
    () => (entries || []).filter((entry) => filter === 'all' || entry.kind === filter || (filter === 'project' && entry.kind === 'doc')),
    [entries, filter]
  );

  const groups = useMemo(() => {
    const out = [];
    for (const entry of visible) {
      const label = dayLabel(entry.at);
      if (out.length === 0 || out[out.length - 1].label !== label) out.push({ label, entries: [] });
      out[out.length - 1].entries.push(entry);
    }
    return out;
  }, [visible]);

  const confirmRevert = async (entry) => {
    const what =
      entry.op === 'update'
        ? `Kembalikan ${entry.kind === 'item' ? `"${entry.label}"` : entry.label} ke nilai sebelum perubahan ini?`
        : entry.op === 'add'
          ? `Batalkan penambahan ${entry.kind === 'category' ? 'kategori' : 'item'} "${entry.label}" (dihapus lagi)?`
          : `Pulihkan ${entry.kind === 'category' ? 'kategori' : 'item'} "${entry.label}" yang dihapus?`;
    if (await confirmDialog({ title: what, message: 'Tindakan ini bisa dibatalkan dengan Undo (Ctrl+Z).' })) revertChange(entry);
  };

  const permissionProblem = /permission[_ ]denied/i.test(error);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-3xl shadow-2xl border border-paper-300 max-w-2xl w-full overflow-hidden text-paper-900 flex flex-col max-h-[90vh]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-history-title"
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
          <h3 id="change-history-title" className="font-heading text-lg font-bold flex items-center gap-2 pr-8">
            <History className="w-5 h-5 text-amber-400" />
            {itemKey !== undefined ? 'Riwayat item' : 'Riwayat perubahan'}
          </h3>
          <p className="text-xs text-slate-300 truncate">{itemKey !== undefined ? itemLabel : title || activeProject?.name || state.project?.name}</p>
        </div>

        <div className="p-5 overflow-y-auto space-y-3 text-xs">
          {itemKey === undefined && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Saring riwayat">
              {FILTERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setFilter(option.id)}
                  aria-pressed={filter === option.id}
                  className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                    filter === option.id ? 'bg-blueprint-700 text-white border-blueprint-700' : 'bg-white text-paper-700 border-paper-300 hover:bg-paper-50'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}

          {!isActiveDoc && (
            <p className="text-xs text-paper-600 bg-paper-50 border border-paper-200 rounded-lg p-2">
              Tampilan hanya-baca. Untuk mengembalikan sebuah perubahan, buka proyek ini di BoQ lalu pilih ikon riwayat.
            </p>
          )}

          {error && (
            <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">
              {permissionProblem
                ? 'Riwayat belum bisa dibaca: aturan database belum diperbarui ke versi 4.3.0. Minta Master mempublikasikan aturan terbaru (lihat DEPLOY.md).'
                : error}
            </p>
          )}

          {entries === null && !error ? (
            <p className="text-xs text-paper-500 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Memuat riwayat…
            </p>
          ) : visible.length === 0 && !error ? (
            <p className="text-xs text-paper-500 bg-paper-50 border border-paper-200 rounded-xl p-3 leading-relaxed">
              Belum ada perubahan tercatat{itemKey !== undefined ? ' untuk item ini' : ''}. Setiap perubahan isi RAB dicatat
              otomatis (siapa, kapan, dari berapa ke berapa) dan disimpan 180 hari.
            </p>
          ) : (
            groups.map((group) => (
              <section key={group.label}>
                <h4 className="text-xs font-mono uppercase tracking-wider text-paper-500 font-bold mb-1.5">{group.label}</h4>
                <ul className="space-y-1.5">
                  {group.entries.map((entry) => {
                    const badge = OP_BADGE[entry.op];
                    const fields = Object.keys(entry.changes || {});
                    return (
                      <li key={entry.id} className="flex gap-2.5 p-2.5 rounded-xl bg-paper-50 border border-paper-200">
                        <span
                          className="w-7 h-7 rounded-full bg-blueprint-100 text-blueprint-800 font-bold text-xs flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          {initialsOf(entry.by.name)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-paper-800">
                            <strong>{entry.by.name}</strong>{' '}
                            <span className="text-paper-500" title={new Date(entry.at).toLocaleString('id-ID')}>
                              · {formatRelativeTime(entry.at)}
                            </span>
                          </p>
                          <p className="font-semibold text-paper-900 flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className={`text-xs font-mono uppercase px-1.5 py-0.5 rounded-full border ${badge.className}`}>
                              {badge.text}
                            </span>
                            <span className="truncate">
                              {entry.kind === 'category' ? `Kategori "${entry.label}"` : entry.label}
                            </span>
                            {entry.kind === 'item' && entry.catName && (
                              <span className="text-xs font-normal text-paper-500 truncate">di {entry.catName}</span>
                            )}
                          </p>
                          {fields.length > 0 && (
                            <ul className="mt-1 space-y-0.5 text-xs text-paper-700">
                              {fields.map((field) => {
                                const change = entry.changes[field];
                                if (field === 'ahsp') {
                                  return (
                                    <li key={field}>
                                      <span className="text-paper-500">{FIELD_LABELS.ahsp}:</span>
                                      <ul className="ml-3 list-disc list-inside">
                                        {describeAnalysisChange(change.from, change.to).map((line) => (
                                          <li key={line}>{line}</li>
                                        ))}
                                      </ul>
                                    </li>
                                  );
                                }
                                const now = current ? fieldValue(field, valueAtPath(current, currentPath(entry, field))) : change.to;
                                const moved = now !== change.to;
                                return (
                                  <li key={field} className="font-mono">
                                    <span className="font-sans text-paper-500">{FIELD_LABELS[field] || field}: </span>
                                    {formatValue(field, change.from)} → <strong>{formatValue(field, change.to)}</strong>
                                    {moved && entry.op === 'update' && (
                                      <span className="font-sans text-amber-700"> (sekarang {formatValue(field, now)})</span>
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                          {entry.kind === 'category' && entry.op !== 'update' && entry.itemCount > 0 && (
                            <p className="text-xs text-paper-500 mt-0.5">{entry.itemCount} item di dalamnya</p>
                          )}
                        </div>
                        {canRevert && (
                          <button
                            type="button"
                            onClick={() => confirmRevert(entry)}
                            className="self-start inline-flex items-center gap-1 text-xs font-semibold text-blueprint-700 hover:text-blueprint-900 bg-white border border-paper-300 hover:border-blueprint-500 px-2 py-1 rounded-lg shrink-0"
                            title={ACTION_LABEL[entry.op]}
                            aria-label={ACTION_LABEL[entry.op]}
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span className="hidden sm:inline">{entry.op === 'remove' ? 'Pulihkan' : 'Kembalikan'}</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
