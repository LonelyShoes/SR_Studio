import { useCallback, useMemo, useRef, useState } from 'react';
import { useBoQ } from '../../../context/BoQContext';
import { confirmDialog } from '../../../utils/confirm';
import { mergeImport } from '../../../utils/calc/dxfMep';
import { normalizeLayout } from '../../../utils/calc/mepLayout';
import { alignToFloor } from '../../../utils/calc/planFloors';
import { useFloor } from './PlanFloors';
import { readMode, saveMode } from './planUi';

/** Tool yang hanya ada di 2D. */
const FLAT_TOOLS = ['wall', 'room', 'bound', 'column', 'stair'];

/** Keadaan editor denah dinding/ruang: draf saat menyeret, urungkan, alat & tampilan, dan impor DXF arsitektur. */
export function usePlanDoc({ value, onChange }) {
  const { showToast } = useBoQ();
  const { below, above } = useFloor();
  const neighbour = below || above;
  const stored = useMemo(() => normalizeLayout(value), [value]);
  const [draft, setDraft] = useState(null);
  const [mode, setModeState] = useState(readMode);
  const [no3d, setNo3d] = useState(false);
  const [tool, setTool] = useState('select');
  const [selection, setSelection] = useState(null);
  const [importing, setImporting] = useState(false);
  const [past, setPast] = useState([]);
  const controls = useRef(null);

  const commit = useCallback((next, select) => {
    setDraft(null);
    if (next !== stored) {
      setPast((items) => [...items.slice(-39), stored]);
      onChange(next);
    }
    if (select !== undefined) setSelection(select);
  }, [stored, onChange]);
  const undo = () => {
    if (!past.length) return;
    onChange(past.at(-1));
    setPast(past.slice(0, -1));
    setSelection(null);
  };
  const setMode = (next) => {
    setModeState(next);
    if (FLAT_TOOLS.includes(tool)) setTool('select');
    saveMode(next);
  };

  const importPlan = async ([plan]) => {
    if (stored.wl.length && !(await confirmDialog({ title: 'Ganti dinding di denah ini?', message: 'Dinding, pintu, jendela, kolom, dan nama ruang diganti dengan isi gambar. Bisa dikembalikan dengan tombol Urungkan.', confirmLabel: 'Ganti' }))) return;
    const merged = mergeImport(stored, plan.layout, ['dinding']);
    // Tanpa titik MEP yang menahan letaknya, denah ditumpuk ke dinding lantai terdekat (bawah dulu, lalu atas).
    const stacked = neighbour && !stored.pts.length ? alignToFloor(merged.layout, neighbour.layout) : { layout: merged.layout, aligned: true };
    commit(stacked.layout, null);
    setImporting(false);
    requestAnimationFrame(() => controls.current?.fit());
    const { wl, op, co } = plan.layout;
    const text = `${wl.length} dinding${co.length ? `, ${op.length} bukaan, dan ${co.length} kolom` : ` dan ${op.length} bukaan`} masuk ke denah.`;
    if (!stacked.aligned) showToast(`${text} Dindingnya tidak cocok dengan ${neighbour.name}, jadi letaknya disamakan di pojok kiri bawah.`, 'warning');
    else if (merged.aligned) showToast(`${text} Periksa tinggi dinding dan bukaannya.`, 'success');
    else showToast(`${text} Letaknya tidak cocok dengan denah MEP yang sudah ada; periksa posisi titik MEP.`, 'warning');
  };

  /** Pintasan papan ketik bidang denah. */
  const keyHandler = (remove) => (e) => {
    if (importing || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') undo();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && remove) remove();
    else if (e.key === 'Escape') {
      controls.current?.cancel?.();
      setTool('select');
    } else if (e.key === 'Enter' && FLAT_TOOLS.includes(tool) && e.target.tagName !== 'BUTTON') controls.current?.finish?.();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return {
    stored, layout: draft || stored, setDraft, commit, undo, canUndo: past.length > 0,
    show3d: mode === '3d' && !no3d, no3d, setNo3d, setMode, tool, setTool,
    selection, setSelection, importing, setImporting, importPlan, controls, keyHandler, showToast,
  };
}
