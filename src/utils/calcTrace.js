/**
 * Jejak kalkulator di RAB (murni).
 *
 * Setiap kiriman kalkulator menyimpan isiannya SEKALI di `state.traces[id]` (kalkulator, waktu, pengirim, isian mentah
 * per kunci penyimpanan), lalu entri antrean & item merujuk id-nya. Item menyimpan kontribusi volume per kiriman
 * (`item.trace = { [id]: volume }`), sehingga:
 *  - asal angka bisa ditelusuri (kalkulator mana, kapan, oleh siapa, berapa) dan perubahan manual sesudahnya terlihat;
 *  - isian saat itu bisa dipulihkan ke kalkulator untuk dihitung ulang;
 *  - pengiriman ulang dari kalkulator yang sama MEMPERBARUI item lama (volume diganti), bukan menggandakannya.
 */
import { canonicalUnit } from './materialTakeoff.js';

/** Tab kalkulator → nama & awalan kunci isiannya (usePersistentState). */
export const CALCULATORS = Object.freeze({
  foundation: { name: 'Pondasi', prefixes: ['sr_calc_fd_'], plan: [
    { source: 'sr_calc_fd_bk_cara', typed: 'sr_calc_fd_bk_panjang', when: (s) => isBlank(s.sr_calc_fd_active_sub) || s.sr_calc_fd_active_sub === '"batukali"' },
    { source: 'sr_calc_fd_fp_cara', used: (s) => s.sr_calc_fd_active_sub === '"footplat"' && fromPlan(s.sr_calc_fd_fp_list) },
  ] },
  concrete: { name: 'Cor Beton', prefixes: ['sr_calc_cc_'], plan: { source: 'sr_calc_cc_cara', used: (s) => fromPlan(s.sr_calc_cc_elements) } },
  rebar: { name: 'Tulangan Besi', prefixes: ['sr_calc_rb_'], plan: { source: 'sr_calc_rb_cara', used: (s) => fromPlan(s.sr_calc_rb_elements) } },
  roof: { name: 'Atap', prefixes: ['sr_calc_rf_', 'sr_calc_rts_'], plan: { source: 'sr_calc_rf_cara', typed: ['sr_calc_rf_length', 'sr_calc_rf_width'], when: (s) => s.sr_calc_rf_active_mode !== '"studio"' && /"wl":\[\{/.test(`${s[PLAN_KEY]}${s[FLOORS_KEY]}`) } },
  wall: { name: 'Dinding', floors: ['sr_calc_wall_lantai', 'wall'], prefixes: ['sr_calc_wall_'], plan: { source: 'sr_calc_wall_cara_luas', typed: 'sr_calc_wall_luas' } },
  floor: { name: 'Lantai', floors: ['sr_calc_fl_lantai', 'floor'], prefixes: ['sr_calc_fl_'], plan: { source: 'sr_calc_fl_cara', typed: 'sr_calc_fl_luas' } },
  plafond: { name: 'Plafond', floors: ['sr_calc_cl_lantai', 'ceiling'], prefixes: ['sr_calc_cl_'], plan: { source: 'sr_calc_cl_cara', typed: 'sr_calc_cl_rooms' } },
  doors: { name: 'Kusen & Bukaan', floors: ['sr_calc_dw_lantai', 'openings'], prefixes: ['sr_calc_dw_'], plan: { source: 'sr_calc_dw_cara', typed: 'sr_calc_dw_openings', when: (s) => /"k":"(pintu|jendela)"/.test(`${s[PLAN_KEY]}${s[FLOORS_KEY]}`) } },
  mep: { name: 'MEP', floors: ['sr_calc_mep_lantai', 'listrik'], prefixes: ['sr_calc_mep_'] },
  sanitasi: { name: 'Sanitasi', floors: ['sr_calc_san_lantai', 'air'], prefixes: ['sr_calc_san_', 'sr_calc_mep_'] },
  infrastructure: { name: 'Infrastruktur', prefixes: ['sr_calc_inf_'] },
});

const PLAN_KEY = 'sr_calc_mep_layout';
const FLOORS_KEY = 'sr_calc_mep_floors';
/** Denah bersama semua kalkulator. */
export const PLAN_KEYS = [PLAN_KEY, FLOORS_KEY];
const floorList = (raw) => (Array.isArray(parsePlan(raw).f) ? parsePlan(raw).f : []).filter((f) => f?.i);
const PLAN_PARTS = ['v', 'wh', 'wt', 'wl', 'op', 'rooms', 'bl', 'rm', 'co', 'tg'];
/** Daftar elemen yang memuat ukuran dari denah. */
const fromPlan = (list) => /"denah":1\b/.test(list || '');
const parsePlan = (raw) => {
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
};
const isBlank = (raw) => !raw || raw === '""' || raw === 'null' || raw === '[]';
/** Sama dengan pilihan bawaan di kalkulatornya: belum memilih cara & belum mengetik ukuran → denah. */
function usesPlan(snapshot, { source, typed, when, used }) {
  if (!snapshot?.[PLAN_KEY] || (when && !when(snapshot))) return false;
  // Sloof, kolom, footplat, tulangan: ukurannya sudah masuk daftar, jadi dilihat dari daftarnya.
  if (used) return used(snapshot);
  return snapshot[source] === '"denah"' || (isBlank(snapshot[source]) && [typed].flat().every((key) => isBlank(snapshot[key])));
}
const pickKeys = (value, keys) => Object.fromEntries(keys.filter((key) => key in value).map((key) => [key, value[key]]));

let counter = 0;
/** Id kiriman unik & aman sebagai kunci path cloud. */
export const newTraceId = (now = Date.now()) => `t${now.toString(36)}${(counter++ % 1296).toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 6)}`;

/** Isian kalkulator untuk dicatat: kunci berawalan kalkulator itu, tanpa kunci tampilan lokal. */
export function captureInputs(snapshot, calc, isLocalOnly = () => false) {
  const prefixes = CALCULATORS[calc]?.prefixes || [];
  const inputs = {};
  for (const [key, raw] of Object.entries(snapshot || {})) {
    if (typeof raw !== 'string' || isLocalOnly(key)) continue;
    if (prefixes.some((prefix) => key.startsWith(prefix))) inputs[key] = raw;
  }
  // Ukuran dari denah: hanya dinding & ruangnya yang dicatat, tanpa titik & jalur MEP.
  const plan = [CALCULATORS[calc]?.plan || []].flat().find((source) => usesPlan(snapshot, source));
  if (plan) {
    inputs[plan.source] = '"denah"';
    inputs[PLAN_KEY] = JSON.stringify(pickKeys(parsePlan(snapshot[PLAN_KEY]), PLAN_PARTS));
    // Pondasi hanya memakai Lantai 1.
    const upper = calc === 'foundation' ? [] : floorList(snapshot[FLOORS_KEY]);
    if (upper.length) inputs[FLOORS_KEY] = JSON.stringify({ v: 1, f: upper.map((f) => ({ i: f.i, l: pickKeys(f.l || {}, PLAN_PARTS) })) });
  }
  return inputs;
}

/** Nilai untuk dipulihkan ke kalkulator. Denah tiap lantai digabung: dindingnya dari jejak, instalasi MEP saat ini tetap. */
export function restoredInputs(trace, snapshot = {}) {
  const inputs = trace?.inputs || {};
  if (!inputs[PLAN_KEY]) return inputs;
  const calc = CALCULATORS[trace.calc] || {};
  const out = { ...inputs };
  if (calc.plan) out[PLAN_KEY] = JSON.stringify({ ...parsePlan(snapshot[PLAN_KEY]), ...parsePlan(inputs[PLAN_KEY]) });
  const now = floorList(snapshot[FLOORS_KEY]);
  const then = floorList(inputs[FLOORS_KEY]);
  if (!now.length && !then.length) return out;
  // Lantai yang dibuat sesudah kiriman itu tidak dibuang, hanya tidak ikut dihitung.
  const later = now.filter((f) => !then.some((t) => t.i === f.i));
  out[FLOORS_KEY] = JSON.stringify({ v: 1, f: [...then.map((f) => (calc.plan ? { i: f.i, l: { ...now.find((n) => n.i === f.i)?.l, ...f.l } } : f)), ...later] });
  if (calc.floors && later.length) {
    const [key, use] = calc.floors;
    const skipped = parsePlan(inputs[key]);
    out[key] = JSON.stringify({ ...skipped, [use]: [...(skipped[use] || []), ...later.map((f) => f.i)] });
  }
  return out;
}

export function createTrace({ calc, by = '', inputs = {}, at = new Date().toISOString(), id = newTraceId() }) {
  return { id, calc, name: CALCULATORS[calc]?.name || String(calc || 'Kalkulator'), at, by: String(by || ''), inputs };
}

/** Label tanpa angka dinamis dalam kurung/siku: "Paving … (Luas 250.0 m²)" setara "Paving … (Luas 300.0 m²)". */
export function traceLabelKey(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/\([^()]*\d[^()]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
/** Satuan yang ditulis berbeda tetapi sama (m2, m²) menjadi satu kunci. */
export const traceUnitKey = (unit) => canonicalUnit(String(unit || '').trim().toLowerCase()).toLowerCase();

/**
 * Item lama hasil kalkulator yang sama (satuan & label dasar sama) untuk entri antrean ber-jejak →
 * target 'replace::catId::itemKey' (volume diganti). null bila tidak ada.
 */
export function findTracedTarget(state, queueItem) {
  const trace = queueItem?.trace ? state?.traces?.[queueItem.trace] : null;
  if (!trace) return null;
  const labelKey = traceLabelKey(queueItem.label || queueItem.uraian);
  const unit = traceUnitKey(queueItem.satuan);
  for (const cat of state.categories || []) {
    for (const item of cat.items || []) {
      if (!item.trace) continue;
      const sameCalc = Object.keys(item.trace).some((id) => state.traces?.[id]?.calc === trace.calc);
      if (sameCalc && traceUnitKey(item.satuan) === unit && traceLabelKey(item.uraian) === labelKey) return `replace::${cat.id}::${item.key}`;
    }
  }
  return null;
}

/** Jumlah volume yang berasal dari kalkulator. */
export const traceTotal = (item) => Object.values(item?.trace || {}).reduce((sum, value) => sum + (Number(value) || 0), 0);

/** Kiriman yang tidak lagi dirujuk item maupun antrean dibuang (menjaga ukuran dokumen). */
export function pruneTraces(state) {
  const traces = state?.traces;
  if (!traces || Object.keys(traces).length === 0) return state;
  const used = new Set();
  for (const cat of state.categories || []) for (const item of cat.items || []) for (const id of Object.keys(item.trace || {})) used.add(id);
  for (const entry of state.pendingQueue || []) if (entry.trace) used.add(entry.trace);
  const ids = Object.keys(traces);
  if (ids.every((id) => used.has(id))) return state;
  return { ...state, traces: Object.fromEntries(ids.filter((id) => used.has(id)).map((id) => [id, traces[id]])) };
}

/* ------------------------------------------------------------------ normalisasi */

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Kontribusi item `{ id: volume }` (hanya angka > 0); undefined bila kosong. */
export function normalizeItemTrace(raw) {
  if (!isRecord(raw)) return undefined;
  const out = {};
  for (const [id, value] of Object.entries(raw)) {
    const amount = Number(value);
    if (id && Number.isFinite(amount) && amount > 0) out[id] = amount;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Peta kiriman `{ id: { calc, name, at, by, inputs } }`; undefined bila kosong. */
export function normalizeTraces(raw) {
  if (!isRecord(raw)) return undefined;
  const out = {};
  for (const [id, trace] of Object.entries(raw)) {
    if (!isRecord(trace) || typeof trace.calc !== 'string') continue;
    const inputs = {};
    for (const [key, value] of Object.entries(isRecord(trace.inputs) ? trace.inputs : {})) if (typeof value === 'string') inputs[key] = value;
    out[id] = {
      id,
      calc: trace.calc,
      name: typeof trace.name === 'string' && trace.name ? trace.name : CALCULATORS[trace.calc]?.name || trace.calc,
      at: typeof trace.at === 'string' ? trace.at : '',
      by: typeof trace.by === 'string' ? trace.by : '',
      inputs,
    };
  }
  return Object.keys(out).length ? out : undefined;
}

/* ------------------------------------------------------------------ tampilan */

/** Teks penanda item: kalkulator kiriman terbaru (+ jumlah kiriman lain). */
export function traceBadge(item, traces = {}) {
  const ids = Object.keys(item?.trace || {});
  if (!ids.length) return '';
  const latest = ids.map((id) => traces[id]).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  return `${latest?.name || 'Kalkulator'}${ids.length > 1 ? ` +${ids.length - 1}` : ''}`;
}

/** Isian tersimpan sebagai baris "nama: nilai" yang mudah dibaca (awalan kunci dibuang). */
export function describeInputs(trace) {
  const rows = [];
  for (const [key, raw] of Object.entries(trace?.inputs || {})) {
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      value = raw;
    }
    let text;
    if (Array.isArray(value)) text = value.length ? `${value.length} baris` : '—';
    else if (value && typeof value === 'object') text = `${Object.keys(value).length} entri`;
    else if (typeof value === 'boolean') text = value ? 'Ya' : 'Tidak';
    else text = value === '' || value === null || value === undefined ? '—' : String(value);
    rows.push({ key, label: key.replace(/^sr_calc_[a-z]+_/, '').replace(/_/g, ' '), value: text });
  }
  return rows.sort((a, b) => a.label.localeCompare(b.label, 'id'));
}
