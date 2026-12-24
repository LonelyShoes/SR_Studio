import { describe, expect, it } from 'vitest';
import { emptyLayout, layoutResult, normalizeLayout, setManual } from './mepLayout.js';
import { mepChecks, pointWarning, socketsSpread } from './mepChecks.js';

const at = (t, x, y, extra = {}) => ({ i: `${t}-${x}-${y}`, t, x, y, ...extra });
const make = (patch) => normalizeLayout({ ...emptyLayout(), ...patch });
const run = (layout, building) => mepChecks(layout, layoutResult(layout), building);
const n = (lampu, sk = 0, ac = 0) => ({ lampu, sk, ac });

describe('jumlah titik per MCB (PUIL Tabel 2.4-1 dan 2.4-3)', () => {
  it('lampu saja: 20 titik pada 6 A, tidak dibatasi mulai 10 A', () => {
    expect(pointWarning(n(20), 6, false)).toBeNull();
    expect(pointWarning(n(21), 6, false)).toMatch(/21 lampu di MCB 6 A, paling banyak 20/);
    expect(pointWarning(n(60), 10, false)).toBeNull();
  });
  it('stop kontak saja: kondisi A dan B', () => {
    expect(pointWarning(n(0, 8), 16, false)).toBeNull();
    expect(pointWarning(n(0, 9), 16, false)).toMatch(/paling banyak 8/);
    expect(pointWarning(n(0, 15), 16, true)).toBeNull();
    expect(pointWarning(n(0, 16), 16, true)).toMatch(/paling banyak 15/);
    expect(pointWarning(n(0, 11), 25, false)).toMatch(/paling banyak 10/);
    expect(pointWarning(n(0, 6), 10, false)).toMatch(/paling banyak 5/);
  });
  it('campuran: jumlah titik dan jumlah ampere', () => {
    expect(pointWarning(n(8, 3), 16, false)).toBeNull(); // 4 + 12 = 16 A
    expect(pointWarning(n(9, 3), 16, false)).toMatch(/16,5 A melebihi MCB 16 A/);
    expect(pointWarning(n(19, 2), 16, true)).toMatch(/21 titik campuran/);
    expect(pointWarning(n(0, 0, 3), 10, true)).toMatch(/12 A melebihi MCB 10 A/);
  });
  it('kondisi B hanya bila tidak ada sirkuit yang melayani lebih dari 2/3 stop kontak', () => {
    const pts = (a, b) => [...Array(a)].map((_, i) => at('sk', i, 0, { c: 'c1' })).concat([...Array(b)].map((_, i) => at('sk', i, 1, { c: 'c2' })));
    expect(socketsSpread([make({ pts: pts(2, 1) })])).toBe(true);
    expect(socketsSpread([make({ pts: pts(3, 1) })])).toBe(false);
    expect(socketsSpread([make({ pts: pts(3, 0) }), make({ pts: pts(3, 0) })])).toBe(true);
  });
});

describe('kabel terhadap MCB dan susut tegangan', () => {
  const plan = (x, k, mcb, extra = {}) => make({ circuits: [{ i: 'c1', n: 'Grup 1', k, mcb }], pts: [at('panel', 0, 0), at('sk', x, 0, { c: 'c1' })], ...extra });
  it('MCB lebih besar dari kemampuan kabel', () => {
    expect(run(plan(5, 'nym_3x1.5', 16)).warnings.map((w) => w.text)).toEqual(['Grup 1: MCB 16 A terlalu besar untuk kabel NYM 3×1,5, paling besar 10 A.']);
    expect(run(plan(5, 'nym_3x2.5', 16)).warnings).toEqual([]);
  });
  it('dihitung dari jarak terjauh termasuk bagian tegak dan lantai bawah', () => {
    // 1,5 naik dari panel + 60 + 2,7 turun = 64,2 m; 2 × 64,2 × 8 × 0,0225 ÷ 2,5 ÷ 230 = 4,02%
    const { lines, warnings } = run(plan(60, 'nym_3x2.5', 16));
    expect(lines.c1.length).toBeCloseTo(64.2);
    expect(lines.c1.drop).toBeCloseTo(4.0195, 3);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ group: 'listrik', points: ['sk-60-0'] });
    expect(run(plan(60, 'nym_3x4', 16)).warnings).toEqual([]);
    expect(run(plan(5, 'nym_3x2.5', 16), { riser: { c1: { length: 3 } } }).lines.c1.length).toBeCloseTo(12.2);
  });
  it('jalur bercabang memakai cabang terpanjang, bukan jumlah kabel', () => {
    const layout = make({ circuits: [{ i: 'c1', n: 'G', k: 'nym_3x2.5', mcb: 16 }], pts: [at('panel', 0, 0, { z: 3 }), at('lampu', 10, 0, { c: 'c1' }), at('lampu', 0, 8, { c: 'c1' })] });
    expect(run(layout).lines.c1.length).toBeCloseTo(10);
    // Jalur yang sama setelah diatur sendiri memberi jarak yang sama.
    expect(run(normalizeLayout(setManual(layout, 'c1', true))).lines.c1.length).toBeCloseTo(10);
  });
  it('tanpa panel tidak ada jarak yang bisa diperiksa', () => {
    expect(run(make({ pts: [at('lampu', 0, 0, { c: 'c1' }), at('lampu', 90, 0, { c: 'c1' })] }))).toEqual({ lines: {}, warnings: [] });
  });
});

describe('kemiringan pipa buangan', () => {
  const drain = (x, patch = {}, z) => make({ pts: [at('septic', 0, 0, z === undefined ? {} : { z }), at('closetDuduk', x, 0)], ...patch });
  it('pipa 4 inci 1%: cukup sampai 18,6 m pada septic tank bawaan', () => {
    expect(run(drain(18)).lines.ak).toMatchObject({ slope: 1, length: 18 });
    expect(run(drain(18)).warnings).toEqual([]);
    const [w] = run(drain(25)).warnings;
    expect(w.text).toBe('Air kotor (kloset): jalur terjauh 25 m perlu turun 0,25 m (miring 1%). Septic tank di -0,30 m terlalu dangkal, perdalam sampai -0,37 m.');
    expect(run(drain(25, {}, -0.37)).warnings).toEqual([]);
  });
  it('pipa 2 inci perlu 2%, 3 inci cukup 1%', () => {
    const waste = (dia) => make({ dia: { ...emptyLayout().dia, abk: dia }, pts: [at('bakKontrol', 0, 0), at('floorDrain', 14, 0)] });
    expect(run(waste('2')).warnings).toHaveLength(1);
    expect(run(waste('3')).warnings).toEqual([]);
  });
  it('pipa lebih dalam daripada tujuannya', () => {
    expect(run(drain(5, { lv: { ab: -0.1, ak: -0.6, abk: -0.2 } })).warnings[0].text).toMatch(/air harus naik/);
  });
  it('percabangan tee mengukur jarak sepanjang pipa', () => {
    const layout = make({ pts: [at('septic', 0, 0), at('closetDuduk', 10, 0), at('closetJongkok', 6, 3)] });
    expect(run(layout).lines.ak.length).toBeCloseTo(10);
    const far = make({ pts: [at('septic', 0, 0), at('closetDuduk', 10, 0), at('closetJongkok', 6, 5)] });
    expect(run(far).lines.ak.length).toBeCloseTo(11);
    expect(run(normalizeLayout(setManual(far, 'ak', true))).lines.ak.length).toBeCloseTo(11);
  });
  it('lantai atas yang turun lewat titik naik hanya menampilkan kebutuhan turun', () => {
    const layout = make({ pts: [at('naikAir', 0, 0), at('closetDuduk', 40, 0)] });
    const { lines, warnings } = run(layout);
    expect(lines.ak.fall).toBeCloseTo(0.4);
    expect(warnings).toEqual([]);
  });
  it('tidak mengubah hasil hitung', () => {
    const layout = drain(25);
    const result = layoutResult(layout);
    const before = JSON.stringify(result);
    mepChecks(layout, result);
    expect(JSON.stringify(result)).toBe(before);
  });
});
