import { describe, expect, it } from 'vitest';
import * as M from './mepLayout.js';
import { sanitationTotals } from './mepSanitation.js';
import { electricalWork, resolveWorkItems } from './workItems.js';

const at = (type, x, y, extra = {}) => ({ i: `${type}-${x}-${y}`, t: type, x, y, ...extra });
const make = (patch) => M.normalizeLayout({ ...M.emptyLayout(), ...patch });

describe('mepLayout: kabel otomatis', () => {
  const layout = make({ pts: [at('panel', 0, 0, { z: 1.5 }), at('lampu', 3, 0, { c: 'c1' }), at('lampu', 3, 2, { c: 'c1' }), at('saklar1', 0, 2, { c: 'c1', z: 1.4 })] });

  it('mendatar siku + jatuhan dari plafon 3 m', () => {
    const line = M.resolveLine(layout, 'c1');
    // panel→saklar 2 m, panel→lampu 3 m, lampu→lampu 2 m
    expect(line.flat).toBeCloseTo(7);
    expect(line.vertical).toBeCloseTo(1.5 + 1.6); // naik panel + turun saklar; lampu menempel plafon
    const [c1] = M.layoutResult(layout).circuits;
    expect(c1.panjangKabelRaw).toBeCloseTo(10.1 * 1.1);
    expect(c1).toMatchObject({ titikLampu: 2, titikSaklarTunggal: 1, titikStopKontak: 0, jenisKabel: 'nym_2x1.5' });
  });

  it('menggeser titik langsung mengubah panjang', () => {
    expect(M.resolveLine(M.movePoint(layout, 'lampu-3-2', 3, 4), 'c1').flat).toBeCloseTo(9);
  });

  it('tanpa panel: dihitung antar titik dan diberi peringatan', () => {
    const result = M.layoutResult({ ...layout, pts: layout.pts.slice(1) });
    expect(result.lines.c1.flat).toBeCloseTo(5);
    expect(result.warnings.map((w) => w.text).join()).toMatch(/Panel MCB belum ditaruh/);
  });

  it('sirkuit tanpa titik tidak menambah MCB', () => {
    expect(M.layoutResult(layout).circuits).toHaveLength(1);
    expect(M.layoutResult(M.emptyLayout()).circuits).toEqual([]);
  });
});

describe('mepLayout: pipa', () => {
  const layout = make({ pts: [at('sumber', 0, 0, { z: 0.2 }), at('kran', 4, 0, { z: 0.9 }), at('kran', 2, 1, { z: 0.9 }), at('shower', 5, 1, { z: 1.2 }), at('floorDrain', 5, 2), at('closetDuduk', 4, 2), at('bakKontrol', 8, 2), at('septic', 4, 6)] });

  it('menyambung ke jaringan terdekat (tee), bukan hanya ke titik', () => {
    const line = M.resolveLine(layout, 'ab');
    // Titik (2,1): 1 m ke pipa (0,0)–(4,0), bukan 3 m ke titik terdekat. Lainnya: 4 + 2 + kloset (4,2) 2 m.
    expect(line.flat).toBeCloseTo(9);
    expect(line.tees).toBeGreaterThan(0);
    // (0,0)→(2,1) dan (2,0)→(4,0) melayani ≥ 3 titik → pipa utama, termasuk tegak di sumber: 3 + 2 + 0,3
    expect(line.main).toBeCloseTo(5.3);
  });

  it('air kotor ke septic, air bekas ke bak kontrol', () => {
    const { plumbing, warnings } = M.layoutResult(layout);
    expect(plumbing.measured.kotor).toBeCloseTo(4 + 0.3);
    expect(plumbing.measured.bekas).toBeCloseTo(3 + 0.2);
    expect(plumbing.qty).toMatchObject({ kran: 2, shower: 1, floorDrain: 1, bakKontrol: 1 });
    expect(warnings).toEqual([]);
  });

  it('sanitationTotals memakai panjang terukur, bukan isian jarak', () => {
    const out = sanitationTotals({ pdamTorenDist: '99', qtyKranDinding: 2, distSepticTank: '99', distGreyWater: '99', measured: { utama: 4, cabang: 0, kotor: 8, bekas: 0, fitting: 7 } });
    expect(out).toMatchObject({ btgPipaUtama: 2, btgPipaCabang12: 0, btgPipaKotor: 3, btgPipaBekas: 0, totalFittingTeeElbow: 7 });
  });
});

describe('mepLayout: jalur sendiri', () => {
  const base = make({ pts: [at('panel', 0, 0), at('sk', 4, 3, { c: 'c2', z: 0.3 })] });
  const manual = M.setManual(base, 'c2', true);

  it('beralih dari otomatis tidak mengubah panjang, kembali ke otomatis menghapus garis', () => {
    expect(M.resolveLine(manual, 'c2').length).toBeCloseTo(M.resolveLine(base, 'c2').length);
    expect(M.setManual(manual, 'c2', false).runs).toEqual([]);
  });

  it('belokan tetap siku saat titik digeser', () => {
    const [run] = M.movePoint(manual, 'sk-4-3', 5, 2).runs;
    expect(run.p).toEqual([[0, 0], [5, 0], [5, 2]]);
  });

  it('menggeser ruas ujung menambah belokan dan ujungnya tetap menempel', () => {
    const [run] = manual.runs;
    expect(M.shiftSegment(run, 0, 0, -1).p).toEqual([[0, 0], [0, -1], [4, -1], [4, 3]]);
  });

  it('garis baru menyambungkan titik yang dilewati; titik terhapus melepas garis', () => {
    let layout = make({ pts: [at('panel', 0, 0), at('sk', 2, 0, { c: 'c2' }), at('sk', 4, 0, { c: 'c2' }), at('sk', 9, 9, { c: 'c2' })], man: { c2: 1 } });
    layout = M.addRun(layout, 'c2', [[0.05, 0], [4.1, 0]]);
    expect(layout.runs[0]).toMatchObject({ a: 'panel-0-0', b: 'sk-4-0', m: ['sk-2-0'] });
    const result = M.layoutResult(layout);
    expect(result.lines.c2.unlinked).toEqual(['sk-9-9']);
    expect(result.warnings[0].text).toMatch(/^1 titik belum tersambung/);
    expect(M.removePoint(layout, 'sk-4-0').runs[0].b).toBeUndefined();
  });
});

describe('mepLayout: data & penempatan', () => {
  it('data rusak dibuang tanpa galat', () => {
    expect(M.normalizeLayout(null)).toEqual(M.emptyLayout());
    const layout = M.normalizeLayout({ h: 'x', pts: [null, { i: 'a', t: 'zzz', x: 1, y: 1 }, { i: 'b', t: 'sk', x: 1, y: NaN }, at('sk', 1, 1, { c: 'hilang' })], runs: [{ i: 'r', s: 'hilang', p: [[0, 0], [1, 1]] }, { i: 'r2', s: 'ab', p: [[0, 0]] }] });
    expect(layout.h).toBe(3);
    expect(layout.pts).toHaveLength(1);
    expect(layout.pts[0].c).toBe('c1');
    expect(layout.runs).toEqual([]);
  });

  it('saklar & stop kontak menempel ke dinding terdekat, lampu ke kelipatan 5 cm', () => {
    const layout = make({ rooms: [{ i: 'r', n: 'Kamar', x: 0, y: 0, w: 3, d: 4 }] });
    expect(M.snapPosition(layout, 'sk', 0.21, 1.234)).toEqual([0, 1.23]);
    expect(M.snapPosition(layout, 'lampu', 1.512, 2.03)).toEqual([1.5, 2.05]);
  });

  it('sirkuit baru untuk titik mengikuti jenisnya; menghapus sirkuit memindahkan titiknya', () => {
    let layout = M.addPoint(M.emptyLayout(), 'lampu', 1, 1);
    layout = M.addPoint(layout, 'sk', 2, 1);
    expect(layout.pts.map((p) => p.c)).toEqual(['c1', 'c2']);
    expect(M.removeCircuit(layout, 'c2').pts[1].c).toBe('c1');
  });
});

describe('kabel terukur → analisa AHSP', () => {
  it('koefisien kabel & conduit per titik mengikuti denah', () => {
    const per = M.cablePerPoint([
      { panjangKabelRaw: 30, titikLampu: 4, titikStopKontak: 0, titikStopKontakAC: 0 },
      { panjangKabelRaw: 20, titikLampu: 1, titikStopKontak: 3, titikStopKontakAC: 1 },
    ]);
    expect(per).toEqual({ lampu: 6.8, sk: 4 });
    const [lampu] = resolveWorkItems(electricalWork({ summary: { totalTitikLampu: 5 }, perPoint: per }));
    const cable = lampu.ahsp.comps.find((c) => c.code === 'M.788');
    expect(cable.koef).toBe(6.8);
    expect(cable.note).toMatch(/tabel: 8.8/);
    const [table] = resolveWorkItems(electricalWork({ summary: { totalTitikLampu: 5 } }));
    expect(table.ahsp.comps.find((c) => c.code === 'M.788').koef).toBe(8.8);
    expect(lampu.harga).toBeLessThan(table.harga);
  });
});
