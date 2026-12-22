import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, FileSpreadsheet, FolderOpen, Loader2, Lock, Search, X } from 'lucide-react';
import { useBoQ } from '../../context/BoQContext';
import { matchScore, queryTokens, searchItems, searchProjects } from '../../utils/search';
import { formatRp } from '../../utils/formatters';

const formatVolume = (value) => (Number.isFinite(value) ? value.toLocaleString('id-ID', { maximumFractionDigits: 2 }) : '0');

/**
 * Pencarian global (Ctrl/⌘+K): modul, proyek Library, dan item pekerjaan di semua proyek.
 * Isi proyek lain dimuat dari cache snapshot (3 sekaligus) saat kueri item pertama diketik.
 */
export function GlobalSearch({ navItems, activeTab, isTabLocked, onSelectTab, onClose }) {
  const { library, activeLibraryId, state, ensureProjectSnapshot, loadFromLibrary, goToItem } = useBoQ();
  const [query, setQuery] = useState('');
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [snapshots, setSnapshots] = useState({});
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [wantItems, setWantItems] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef(null);
  const tokens = queryTokens(query);
  const itemQuery = tokens.join('').length >= 2;

  useEffect(() => {
    if (itemQuery) setWantItems(true);
  }, [itemQuery]);

  // Snapshot proyek lain dimuat sekali per pembukaan, setelah kueri item pertama.
  useEffect(() => {
    if (!wantItems) return undefined;
    const targets = library.filter((project) => project.id !== activeLibraryId);
    setProgress({ done: 0, total: targets.length });
    let cancelled = false;
    const queue = [...targets];
    const worker = async () => {
      while (queue.length && !cancelled) {
        const project = queue.shift();
        const record = await ensureProjectSnapshot(project.id).catch(() => null);
        if (cancelled) return;
        if (record?.stateSnapshot) setSnapshots((current) => ({ ...current, [project.id]: record.stateSnapshot.categories || [] }));
        setProgress((current) => ({ ...current, done: current.done + 1 }));
      }
    };
    Promise.all([worker(), worker(), worker()]);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantItems]);

  const sources = useMemo(() => {
    const list = library
      .filter((project) => project.id !== activeLibraryId && snapshots[project.id])
      .map((project) => ({ projectId: project.id, projectName: project.name, categories: snapshots[project.id] }));
    if (activeLibraryId) list.unshift({ projectId: activeLibraryId, projectName: state.project?.name || 'Proyek aktif', categories: state.categories || [] });
    return list;
  }, [library, snapshots, activeLibraryId, state.categories, state.project?.name]);

  const modules = useMemo(() => {
    if (!tokens.length) return navItems;
    return navItems
      .map((item) => ({ item, score: matchScore(`${item.label} ${item.desc}`, tokens) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((entry) => entry.item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navItems, query]);
  const projects = useMemo(() => searchProjects(library, query, 6), [library, query]);
  const items = useMemo(() => (itemQuery ? searchItems(sources, query, { limit: 30, includeEmpty }) : { results: [], total: 0 }), [itemQuery, sources, query, includeEmpty]);

  const flat = useMemo(
    () => [
      ...modules.map((item) => ({ type: 'module', id: `m:${item.id}`, item })),
      ...projects.map(({ project }) => ({ type: 'project', id: `p:${project.id}`, project })),
      ...items.results.map((result) => ({ type: 'item', id: `i:${result.key}`, result })),
    ],
    [modules, projects, items.results]
  );
  const current = Math.min(active, Math.max(0, flat.length - 1));

  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const choose = (entry) => {
    if (!entry) return;
    if (entry.type === 'module') onSelectTab(entry.item.id);
    else if (entry.type === 'project') {
      if (entry.project.id !== activeLibraryId) loadFromLibrary(entry.project.id);
      onClose();
    } else {
      goToItem({ projectId: entry.result.projectId, catId: entry.result.catId, itemKey: entry.result.itemKey, label: entry.result.uraian });
      onClose();
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((value) => Math.min(flat.length - 1, value + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((value) => Math.max(0, value - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(flat[current]);
    }
  };

  const optionClass = (index) => `w-full flex items-center justify-between gap-3 p-2.5 rounded-xl text-left transition-all ${index === current ? 'bg-blue-600 text-white' : 'hover:bg-slate-800 text-slate-200'}`;
  let index = -1;
  const heading = (text, extra) => (
    <div className="flex items-center justify-between px-2 pt-2 pb-1">
      <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500">{text}</p>
      {extra}
    </div>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-50 overflow-y-auto flex items-start justify-center pt-12 sm:pt-20 p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-xl bg-slate-900 rounded-3xl border border-slate-700 shadow-2xl overflow-hidden animate-scaleUp max-h-[85vh] flex flex-col my-auto sm:my-0" role="dialog" aria-modal="true" aria-label="Pencarian global">
        <div className="p-3.5 border-b border-slate-800 flex items-center gap-3">
          <Search className="w-4 h-4 text-amber-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Cari modul, proyek, atau item pekerjaan (mis. bata merah)…"
            aria-label="Cari modul, proyek, atau item"
            aria-controls="global-search-results"
            data-native-undo
            className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none font-sans"
          />
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-white rounded-lg" aria-label="Tutup pencarian">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={listRef} id="global-search-results" className="p-2 overflow-y-auto custom-scrollbar" role="listbox" aria-label="Hasil pencarian">
          {flat.length === 0 && !(itemQuery && progress.done < progress.total) && (
            <p className="py-6 text-center text-xs text-slate-500 italic">Tidak ada yang cocok dengan &ldquo;{query}&rdquo;.</p>
          )}

          {modules.length > 0 && heading('Modul')}
          {modules.map((item) => {
            index += 1;
            const i = index;
            const Icon = item.icon;
            const isLocked = isTabLocked(item.id);
            return (
              <button key={item.id} type="button" role="option" aria-selected={i === current} data-index={i} onMouseEnter={() => setActive(i)} onClick={() => choose(flat[i])} className={optionClass(i)}>
                <span className="flex items-center gap-3 min-w-0">
                  <span className={`p-1.5 rounded-lg ${i === current ? 'bg-white/20' : 'bg-slate-800 text-slate-400'}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5 text-xs font-bold">
                      {item.label}
                      {isLocked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                      {activeTab === item.id && <span className="text-[9px] font-mono uppercase opacity-70">aktif</span>}
                    </span>
                    <span className={`block text-[10.5px] truncate ${i === current ? 'text-blue-100' : 'text-slate-400'}`}>{item.desc}</span>
                  </span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 opacity-50 shrink-0" />
              </button>
            );
          })}

          {projects.length > 0 && heading('Proyek')}
          {projects.map(({ project }) => {
            index += 1;
            const i = index;
            return (
              <button key={project.id} type="button" role="option" aria-selected={i === current} data-index={i} onMouseEnter={() => setActive(i)} onClick={() => choose(flat[i])} className={optionClass(i)}>
                <span className="flex items-center gap-3 min-w-0">
                  <span className={`p-1.5 rounded-lg ${i === current ? 'bg-white/20' : 'bg-slate-800 text-amber-400'}`}>
                    <FolderOpen className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-bold truncate">
                      {project.name}
                      {project.id === activeLibraryId && <span className="ml-1.5 text-[9px] font-mono uppercase opacity-70">terbuka</span>}
                    </span>
                    <span className={`block text-[10.5px] truncate ${i === current ? 'text-blue-100' : 'text-slate-400'}`}>
                      {[project.client, project.location].filter((value) => value && value !== '-').join(' · ') || 'Proyek Library'} · {formatRp(project.grandTotal || 0)}
                    </span>
                  </span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 opacity-50 shrink-0" />
              </button>
            );
          })}

          {itemQuery &&
            heading(
              `Item pekerjaan${items.total > items.results.length ? ` (${items.results.length} dari ${items.total})` : items.total ? ` (${items.total})` : ''}`,
              <label className="flex items-center gap-1 text-[10px] text-slate-400 cursor-pointer select-none">
                <input type="checkbox" checked={includeEmpty} onChange={(event) => setIncludeEmpty(event.target.checked)} className="rounded" />
                termasuk item belum diisi
              </label>
            )}
          {itemQuery && progress.done < progress.total && (
            <p className="px-2 pb-1 text-[10.5px] text-slate-400 flex items-center gap-1.5" role="status">
              <Loader2 className="w-3 h-3 animate-spin" /> Memuat isi proyek {progress.done}/{progress.total}…
            </p>
          )}
          {items.results.map((result) => {
            index += 1;
            const i = index;
            return (
              <button
                key={result.key}
                type="button"
                role="option"
                aria-selected={i === current}
                data-index={i}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(flat[i])}
                className={optionClass(i)}
                aria-label={`${result.uraian} — ${result.projectName}, ${result.catName}`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className={`p-1.5 rounded-lg ${i === current ? 'bg-white/20' : 'bg-slate-800 text-emerald-400'}`}>
                    <FileSpreadsheet className="w-4 h-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-bold truncate">{result.uraian}</span>
                    <span className={`block text-[10.5px] truncate ${i === current ? 'text-blue-100' : 'text-slate-400'}`}>
                      {result.projectName} · {result.catName}
                      {result.code ? ` · ${result.code}` : ''}
                    </span>
                  </span>
                </span>
                <span className={`shrink-0 text-right text-[10.5px] font-mono ${i === current ? 'text-white' : 'text-slate-300'}`}>
                  {formatVolume(result.volume)} {result.satuan}
                  <span className="block opacity-80">{formatRp(result.total)}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="px-4 py-2 border-t border-slate-800 text-[10px] text-slate-500 flex flex-wrap items-center justify-between gap-2 font-mono">
          <span>↑↓ pilih · Enter buka · Esc tutup</span>
          <span>{library.length} proyek di Library</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
