/**
 * Item RAB yang tertinggal dari denah (murni). Jejak tiap kiriman menyimpan denah saat dikirim (`calcTrace.js`); di sini
 * jumlah dari denah itu dibandingkan dengan denah sekarang. Volume barunya dihitung oleh kalkulatornya sendiri
 * (components/boq/PlanSyncModal.jsx), lalu dicocokkan ke item lewat `matchReplay`.
 */
import { computeAnalysis } from '../ahsp.js';
import { CALCULATORS, PLAN_KEYS, traceLabelKey, traceUnitKey } from '../calcTrace.js';
import { openingSchedule } from './doorWindow.js';
import { columnResult } from './planColumns.js';
import { rebuildList } from './planElements.js';
import { GROUND, buildFloors, buildingResult, columnsOf, linesOf, roomTotalsOf, roomsOf, stairsOf, wallsOf } from './planFloors.js';
import { lineResult } from './planLines.js';
import { roofFloor, roofPlan } from './planRoof.js';

const [PLAN_KEY, FLOORS_KEY] = PLAN_KEYS;
/** Perubahan yang diabaikan pengguna: { idKiriman: tanda denah saat diabaikan }. */
export const IGNORE_KEY = 'sr_calc_sync_abaikan';

const parse = (raw) => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};
const blank = (raw) => !raw || raw === '""' || raw === 'null' || raw === '[]';
const isPlan = (raw) => raw === '"denah"';

/** Kunci daftar lantai yang dilewati dan pemakaiannya per kalkulator. */
const FLOOR_USES = {
  wall: ['sr_calc_wall_lantai', ['wall']],
  floor: ['sr_calc_fl_lantai', ['floor']],
  plafond: ['sr_calc_cl_lantai', ['ceiling']],
  doors: ['sr_calc_dw_lantai', ['openings']],
  concrete: ['sr_calc_cc_lantai', ['kolom', 'balok', 'slab', 'tangga']],
  rebar: ['sr_calc_rb_lantai', ['kolom', 'balok']],
  mep: ['sr_calc_mep_lantai', ['listrik']],
  sanitasi: ['sr_calc_san_lantai', ['air']],
};
/** Daftar elemen yang memuat ukuran dari denah. */
const LISTS = { concrete: 'sr_calc_cc_elements', rebar: 'sr_calc_rb_elements', foundation: 'sr_calc_fd_fp_list' };
const planElementsOf = (calc, inputs) => (parse(inputs[LISTS[calc]]) || []).filter((element) => element?.denah);

const planOf = (floors, skipped) => ({ floors, ground: floors[0], counted: (use, from = 1) => floors.filter((f) => f.no >= from && !skipped?.[use]?.includes(f.id)) });
const floorsOf = (values) => buildFloors(parse(values[PLAN_KEY]), parse(values[FLOORS_KEY]));
const hasContent = (floors) => floors.some(({ layout }) => layout.wl.length || layout.pts.length || layout.co.length);

/** Lebar 0 dan 1 m sekaligus: panjang as, dan panjang yang dipotong di pertemuan (berubah bila jumlah pertemuan berubah). */
const lineMeasure = (measureAt) => [0, 1].map((width) => measureAt(width).length);

const MEASURES = {
  wall: (plan) => wallsOf(plan.counted('wall')).net,
  floor: (plan) => roomTotalsOf(plan.counted('floor'), 'floor'),
  plafond: (plan) => roomsOf(plan.counted('ceiling'), 'ceiling').map((room) => [room.area, room.perimeter]),
  doors: (plan) => openingSchedule(plan.counted('openings')).map((row) => [row.key, row.qty]),
  roof: (plan, inputs) => {
    const found = roofPlan(roofFloor(plan.floors, parse(inputs.sr_calc_rf_atap_lantai)).layout);
    return found && [found.length, found.width, found.area];
  },
  foundation: (plan, inputs) => [
    isPlan(inputs.sr_calc_fd_bk_cara) && lineMeasure((width) => lineResult(plan.ground.layout, 'foundation', width)),
    planElementsOf('foundation', inputs).length > 0 && columnResult(plan.ground.layout, 'footplat').count,
  ],
  concrete: (plan, inputs) => listMeasure(plan, planElementsOf('concrete', inputs).map((element) => element.ukur?.u)),
  rebar: (plan, inputs) => listMeasure(plan, planElementsOf('rebar', inputs).map((element) => element.ukur?.tipeStruktur || element.tipeStruktur)),
  mep: (plan) => buildingResult(plan.floors, new Set(plan.counted('listrik').map((f) => f.id))).circuits.map(({ id: _id, nama: _nama, ...rest }) => rest),
  sanitasi: (plan) => {
    const { plumbing } = buildingResult(plan.floors, new Set(plan.counted('air').map((f) => f.id)));
    return plumbing.has ? plumbing : null;
  },
};
/** Kolom, sloof, balok, dan pelat yang dipakai daftarnya (semua bila jenisnya tidak tercatat). */
function listMeasure(plan, kinds) {
  const has = (kind) => kinds.includes(kind) || kinds.includes(undefined);
  return [
    has('kolom') && columnsOf(plan.counted('kolom')).groups.map((g) => [g.key, g.count]).sort(),
    has('sloof') && lineMeasure((width) => linesOf([plan.ground], 'sloof', width)),
    has('balok') && lineMeasure((width) => linesOf(plan.counted('balok'), 'balok', width)),
    has('pelat') && roomTotalsOf(plan.counted('slab', 2), 'slab').area,
    kinds.includes('dak') && roomTotalsOf(plan.floors.slice(-1), 'dak').area,
    // Hanya bila ada, supaya tanda "abaikan" yang sudah tersimpan tetap cocok.
    ...(kinds.includes('tangga') ? [stairsOf(plan.counted('tangga')).map((g) => [g.key, g.count]).sort()] : []),
  ];
}

/** Kiriman ini mengambil ukurannya dari denah. */
function usesPlan({ calc, inputs = {} }) {
  if (!inputs[PLAN_KEY] || !MEASURES[calc]) return false;
  if (calc === 'mep') return isPlan(inputs.sr_calc_mep_sumber) || (blank(inputs.sr_calc_mep_sumber) && blank(inputs.sr_calc_mep_circuits));
  if (calc === 'sanitasi') return isPlan(inputs.sr_calc_san_sumber) || blank(inputs.sr_calc_san_sumber);
  return true;
}

const measure = (calc, floors, inputs) => JSON.stringify(MEASURES[calc](planOf(floors, parse(inputs[FLOOR_USES[calc]?.[0]])), inputs), (_key, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value));
/** Tanda pendek sebuah hasil ukur (FNV-1a), untuk perubahan yang diabaikan. */
const mark = (text) => {
  let hash = 0x811c9dc5;
  for (let k = 0; k < text.length; k += 1) hash = Math.imul(hash ^ text.charCodeAt(k), 0x01000193);
  return (hash >>> 0).toString(36);
};

const floorIds = (inputs) => [GROUND, ...(parse(inputs[FLOORS_KEY])?.f || []).map((f) => String(f.i))];

/**
 * Lantai yang dilewati untuk hitungan baru. Lantai yang dibuat setelah kiriman ikut dihitung, kecuali kiriman itu memang
 * hanya untuk sebagian lantai, atau lantai itu sudah dikirim terpisah oleh kalkulator yang sama.
 */
function nextSkips(trace, values, peers) {
  const [key, uses] = FLOOR_USES[trace.calc] || [];
  if (!key) return {};
  const then = floorIds(trace.inputs);
  const later = floorIds(values).filter((id) => !then.includes(id));
  if (!later.length) return {};
  const skipped = parse(trace.inputs[key]) || {};
  const next = { ...skipped };
  for (const use of uses) {
    const own = skipped[use] || [];
    const partial = own.some((id) => then.includes(id));
    const sentApart = (id) => peers.some((peer) => {
      const others = parse(peer.inputs[key])?.[use] || [];
      return others.length > 0 && !others.includes(id) && floorIds(peer.inputs).includes(id);
    });
    const add = later.filter((id) => !own.includes(id) && (partial || sentApart(id)));
    if (add.length) next[use] = [...own, ...add];
  }
  return { [key]: JSON.stringify(next) };
}

/** Isian kiriman itu dengan denah sekarang. `blocked`: elemen dari denah di daftarnya tidak bisa disusun ulang. */
export function nextInputs(trace, values, peers = []) {
  const { [FLOORS_KEY]: _old, ...rest } = trace.inputs;
  const inputs = { ...rest, [PLAN_KEY]: values[PLAN_KEY], ...(values[FLOORS_KEY] && trace.calc !== 'foundation' ? { [FLOORS_KEY]: values[FLOORS_KEY] } : {}), ...nextSkips(trace, values, peers) };
  const listKey = LISTS[trace.calc];
  if (!planElementsOf(trace.calc, inputs).length) return { inputs, blocked: false };
  const list = rebuildList(trace.calc, parse(inputs[listKey]), planOf(floorsOf(values), parse(inputs[FLOOR_USES[trace.calc]?.[0]])));
  return list ? { inputs: { ...inputs, [listKey]: JSON.stringify(list) }, blocked: false } : { inputs, blocked: true };
}

const sentMeasures = new WeakMap();

/**
 * Kiriman yang jumlah dari denahnya sudah berbeda.
 * @param {object} state state RAB
 * @param {Record<string, string>} values isian mentah denah & IGNORE_KEY
 * @returns {{ id: string, trace: object, mark: string, peers: object[] }[]}
 */
export function staleTraces(state, values) {
  const used = new Set((state?.categories || []).flatMap((cat) => cat.items || []).flatMap((item) => Object.keys(item.trace || {})));
  const traces = [...used].map((id) => state.traces?.[id]).filter((trace) => trace && usesPlan(trace));
  if (!traces.length || !values[PLAN_KEY]) return [];
  const floors = floorsOf(values);
  // Denah dikosongkan (mis. sebelum impor ulang): belum ada pembandingnya.
  if (!hasContent(floors)) return [];
  const ignored = parse(values[IGNORE_KEY]) || {};
  return traces.flatMap((trace) => {
    const peers = traces.filter((other) => other !== trace && other.calc === trace.calc);
    let then = sentMeasures.get(trace.inputs);
    if (then === undefined) {
      then = measure(trace.calc, floorsOf(trace.inputs), trace.inputs);
      sentMeasures.set(trace.inputs, then);
    }
    const now = measure(trace.calc, floors, { ...trace.inputs, ...nextSkips(trace, values, peers) });
    const sign = mark(now);
    return now === then || ignored[trace.id] === sign ? [] : [{ id: trace.id, trace, mark: sign, peers }];
  });
}

/** Tab dalam kalkulator yang mungkin membuat kiriman itu (tab aktif tidak tercatat di jejak). */
export function replayTabs({ calc, inputs }) {
  if (calc !== 'foundation') return [{}];
  const tabs = [];
  if (planElementsOf('foundation', inputs).length) tabs.push({ sr_calc_fd_active_sub: '"footplat"' });
  if (isPlan(inputs.sr_calc_fd_bk_cara)) tabs.push({ sr_calc_fd_active_sub: '"batukali"' });
  return tabs;
}

/* ------------------------------------------------------------------ mencocokkan hasil hitung ulang */

const close = (a, b) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-6);
const sameKind = (a, b) => traceUnitKey(a.satuan) === traceUnitKey(b.satuan) && traceLabelKey(a.label) === traceLabelKey(b.label);
const MEASURED = /^Terukur dari denah/;

/** Koefisien terukur (kabel per titik) ikut diperbarui; harga dan koefisien lain di analisa item tidak disentuh. */
function measuredAnalysis(analysis, next) {
  if (!analysis || !next) return null;
  const fresh = new Map(next.comps.filter((c) => MEASURED.test(c.note || '')).map((c) => [c.code || c.uraian, c.koef]));
  let changed = false;
  const comps = analysis.comps.map((c) => {
    const koef = MEASURED.test(c.note || '') ? fresh.get(c.code || c.uraian) : undefined;
    if (koef === undefined || close(koef, c.koef)) return c;
    changed = true;
    return { ...c, koef };
  });
  if (!changed) return null;
  const ahsp = { ...analysis, comps };
  return { ahsp, harga: computeAnalysis(ahsp).unitPrice };
}

/**
 * Jumlah baru untuk satu item. `before` = item yang dihasilkan kalkulator dengan isian & denah saat dikirim, `after` = dengan
 * denah sekarang. null bila hitungan lama tidak menghasilkan angka yang dulu dikirim (isian proyek lain sudah berubah), jadi
 * tidak ada angka yang ditebak.
 * @returns {{ amount: number, label: string, from: string, measured: object | null } | null}
 */
export function matchReplay(item, amount, before, after) {
  const target = { label: item.uraian, satuan: item.satuan };
  const equal = before.filter((entry) => traceUnitKey(entry.satuan) === traceUnitKey(item.satuan) && close(Number(entry.jumlah), amount));
  const source = equal.find((entry) => entry.label === item.uraian) || equal.find((entry) => sameKind(entry, target)) || (equal.length === 1 ? equal[0] : null);
  if (!source) return null;
  const olds = before.filter((entry) => sameKind(entry, source));
  const news = after.filter((entry) => sameKind(entry, source));
  const exact = news.filter((entry) => entry.label === source.label);
  let match = null;
  if (exact.length === 1) [match] = exact;
  else if (olds.length === news.length) match = news[olds.indexOf(source)];
  else if (news.length > 0) return null;
  return {
    amount: match ? Number(match.jumlah) || 0 : 0,
    label: match?.label || source.label,
    from: source.label,
    measured: match ? measuredAnalysis(item.ahsp, match.ahsp) : null,
  };
}

/** Jenis item yang baru muncul karena denah berubah; tidak ditambahkan ke RAB secara otomatis. */
export const newKinds = (before, after) => after.filter((entry) => !before.some((old) => sameKind(old, entry)));

export const calculatorName = (calc) => CALCULATORS[calc]?.name || calc;
