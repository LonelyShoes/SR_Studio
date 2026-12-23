import { describe, expect, it } from 'vitest';
import { DxfReader, parseDxf, unreadableReason, walkDxf } from './dxf.js';
import * as D from './dxfMep.js';
import { emptyLayout, layoutResult } from './mepLayout.js';
import { sampleDxf } from './dxfSample.js';

const plansOf = (text) => {
  const dxf = parseDxf(text);
  const inv = D.inventory(dxf);
  const blockMap = D.defaultMapping(inv.blocks);
  const layerMap = D.defaultMapping(inv.layers);
  return { inv, ...D.findPlans(inv, dxf, blockMap, layerMap, inv.scale) };
};

describe('dxf: pembaca', () => {
  it('hasil sama walau berkas terpotong di sembarang tempat', () => {
    const text = sampleDxf().replace(/\n/g, '\r\n');
    const reader = new DxfReader();
    for (let i = 0; i < text.length; i += 7) reader.push(text.slice(i, i + 7));
    expect(reader.end()).toEqual(parseDxf(text));
  });

  it('menolak DWG, DXF biner, dan berkas lain', () => {
    expect(unreadableReason('AC1032\0\0')).toBe('dwg');
    expect(unreadableReason('AutoCAD Binary DXF\r\n')).toBe('binary');
    expect(unreadableReason('  0\r\nSECTION')).toBe('');
    expect(() => parseDxf('bukan dxf\nsama sekali\n')).toThrow();
  });

  it('isi blok diputar, diskala, dan digeser; bulge menjadi busur', () => {
    const dxf = parseDxf([0, 'SECTION', 2, 'BLOCKS', 0, 'BLOCK', 2, 'B', 10, 1, 20, 0, 0, 'LINE', 8, '0', 10, 1, 20, 0, 11, 2, 21, 0, 0, 'ENDBLK', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES', 0, 'INSERT', 8, 'X', 2, 'B', 10, 10, 20, 5, 41, 2, 42, 2, 50, 90, 0, 'LWPOLYLINE', 8, 'Y', 90, 2, 70, 0, 10, 0, 20, 0, 42, 1, 10, 2, 20, 0, 0, 'ENDSEC', 0, 'EOF'].join('\n'));
    const paths = [];
    walkDxf(dxf, (e) => e.k === 'path' && paths.push(e));
    expect(paths[0].l).toBe('X');
    expect(paths[0].p[0][0]).toBeCloseTo(10);
    expect(paths[0].p[1][1]).toBeCloseTo(7);
    const arc = paths[1].p;
    expect(arc.at(-1)).toEqual([2, 0]);
    expect(arc.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - arc[i - 1][0], p[1] - arc[i - 1][1]) : 0), 0)).toBeCloseTo(Math.PI, 1);
  });
});

describe('dxfMep: tebakan', () => {
  it('blok & layer umum', () => {
    const guesses = { 'M-LAMPU': 'lampu', 'M-SAKLAR-2': 'saklar2', 'Saklar Triple': 'saklar3', 'M-KK': 'sk', 'STOP KONTAK AC': 'skAc', 'M-PHB': 'panel', 'M-KWH': '', 'M-PANAH': '', KURSI: '' };
    for (const [name, type] of Object.entries(guesses)) expect([name, D.guessBlock(name, 'M-X')]).toEqual([name, type]);
    // "SK" pada plumbing = stop kran, bukan stop kontak
    expect(D.guessBlock('P-SK', 'P-FIXT')).toBe('');
    expect(D.guessBlock('P-KRAN', 'P-FIXT')).toBe('kran');
    expect(D.guessBlock('MESIN CUCI', 'A-FURN')).toBe('');
    expect(['M-CIRC-LITE', 'P-AB', 'P-AK', 'P-ABK', 'A-WALL', 'A-DOOR', 'P-ANNO-A', 'A-SECT-WALL'].map(D.guessLayer)).toEqual(['listrik', 'ab', 'ak', 'abk', 'dinding', 'latar', '', '']);
  });

  it('tinggi & diameter dari teks', () => {
    expect(['110', '30', 'KR +0.80', 'KR MC +1,00', 'L1', 'L2,L5', '2.8', 'FD', '1500'].map(D.heightFromText)).toEqual([1.1, 0.3, 0.8, 1, null, null, 2.8, null, null]);
    expect(['Ø1/2"', 'Ø3/4"', 'Ø4" (i 2%)', 'Ø1 1/2"', 'SAL-1'].map(D.diameterFromText)).toEqual([0.5, 0.75, 4, 1.5, null]);
  });
});

describe('dxfMep: impor denah', () => {
  const { inv, plans, backdrop } = plansOf(sampleDxf());

  it('denah listrik dan plumbing yang berjajar terpisah', () => {
    expect(plans.map((p) => p.groups)).toEqual([['listrik'], ['air']]);
  });

  it('kabel terukur: garis + jatuhan menurut tinggi di gambar', () => {
    const plan = plans[0];
    const { layout, heights } = D.importPlan(plan, backdrop, inv, { scale: inv.scale });
    expect(heights).toBe(2);
    const { circuits, warnings } = layoutResult(layout);
    expect(warnings).toEqual([]);
    const lamp = circuits.find((c) => c.titikLampu);
    const power = circuits.find((c) => c.titikStopKontak);
    expect(lamp).toMatchObject({ nama: 'G1: Penerangan', titikLampu: 1, titikSaklarTunggal: 1 });
    expect(lamp.flat).toBeCloseTo(2 + 1);
    expect(lamp.vertical).toBeCloseTo(1.5 + 1.6);
    expect(power.nama).toBe('G2: Stop kontak');
    expect(power.flat).toBeCloseTo(4 + 1.5);
    expect(power.vertical).toBeCloseTo(1.5 + (3 - 0.3) + (3 - 1.1)); // panel, SK 30 cm, SK 110 cm
    expect(layout.bg.w.length).toBe(16);
  });

  it('plumbing ditumpuk di atas denah listrik memakai dinding yang sama', () => {
    const electric = D.mergeImport(emptyLayout(), D.importPlan(plans[0], backdrop, inv, { scale: inv.scale }).layout, ['listrik']);
    const water = D.mergeImport(electric.layout, D.importPlan(plans[1], backdrop, inv, { scale: inv.scale }).layout, ['air']);
    expect(water.aligned).toBe(true);
    expect(water.layout.pts.filter((p) => p.t === 'lampu')).toHaveLength(1);
    const { plumbing } = layoutResult(water.layout);
    expect(plumbing.qty).toMatchObject({ kran: 1, closetDuduk: 1, sumber: 1 });
    expect(plumbing.measured.cabang).toBeCloseTo(3 + 0.9 + 0.3); // garis 3 m; kran +0.80 & meter +0.20 dari pipa −0.10
    expect(plumbing.measured.kotor).toBeCloseTo(2 + 0.3);
    // impor ulang mengganti plumbing, bukan menggandakan
    const again = D.mergeImport(water.layout, D.importPlan(plans[1], backdrop, inv, { scale: inv.scale }).layout, ['air']);
    expect(again.layout.pts).toHaveLength(water.layout.pts.length);
  });

  it('satuan tanpa keterangan ditebak dari bentang', () => {
    expect(D.guessScale([[0, 0], [6000, 0]])).toBe(0.001);
    expect(D.guessScale([[0, 0], [600, 0]])).toBe(0.01);
    expect(D.guessScale([[0, 0], [6, 0]])).toBe(1);
  });
});
