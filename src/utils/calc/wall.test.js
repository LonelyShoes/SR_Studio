import { describe, expect, it } from 'vitest';
import { WALL_DEFAULTS } from '../../data/calculatorConstants.js';
import { wallBoqItems, wallEffectiveArea, wallMaterials, wallSacks } from './wall.js';

const area = (overrides = {}) =>
  wallEffectiveArea({ luas: '100', luasPartyWall: '', clusterUnits: 1, clusterApplyMode: 'multiplied', clusterTypology: 'double', clusterRowUnits: 4, ...overrides });

describe('kalkulator dinding: luas efektif', () => {
  it('satu unit = luas input', () => {
    expect(area()).toMatchObject({ effectiveMultiplier: 1, luasVal: 100, luasHematBata: 0 });
  });

  it('cluster dikalikan; mode tunggal tidak', () => {
    expect(area({ clusterUnits: 4 }).luasVal).toBe(400);
    expect(area({ clusterUnits: 4, clusterApplyMode: 'single' }).luasVal).toBe(100);
  });

  it('dinding bersama: dinding pembatas dihitung (n+1)/(2n) per deret', () => {
    const result = area({ clusterUnits: 4, clusterTypology: 'shared', luasPartyWall: '20', clusterRowUnits: 4 });
    // 4 × (100 − 20) + 20 × 4 × 5/8 = 320 + 50 = 370; hemat 80 − 50 = 30 m²
    expect(result.sharedWallRatio).toBe(0.625);
    expect(result.luasVal).toBe(370);
    expect(result.luasHematBata).toBe(30);
  });
});

describe('kalkulator dinding: bahan', () => {
  it('bata merah 100 m²', () => {
    const r = wallMaterials(100, 'merah', WALL_DEFAULTS);
    expect(r.bataMerahJumlah).toBe(7000);
    expect(r.semenSpesi).toBeCloseTo(968, 6);
    expect(r.pasirSpesi).toBeCloseTo(4.5, 6);
    expect(r.bataVolume).toBeCloseTo(7000 * 0.05 * 0.11 * 0.22, 6);
    expect(r.semenPlester2).toBeCloseTo(1248, 6);
    expect(r.semenAcian1).toBeCloseTo(325, 6);
    expect(r.catLiter1).toBeCloseTo(20, 6); // 100 × 2 lapis / 10 m²/L
    expect(r.catKg2).toBeCloseTo(52, 6);
    expect(r.totalSemen1).toBeCloseTo(968 + 624 + 325, 6);
    expect(r.totalPasir2).toBeCloseTo(4.5 + 5.2, 6);
  });

  it('bata ringan 100 m²: tanpa spesi semen/pasir, mortar instan', () => {
    const r = wallMaterials(100, 'ringan', WALL_DEFAULTS);
    expect(r).toMatchObject({ bataMerahJumlah: 0, semenSpesi: 0, pasirSpesi: 0 });
    expect(r.bataRinganJumlah).toBeCloseTo(833, 6);
    expect(r.mortarInstan).toBeCloseTo(400, 6);
    expect(r.bataVolume).toBeCloseTo(10, 6);
  });

  it('sak dibulatkan ke atas', () => {
    expect(wallSacks(81, 40)).toBe(3);
    expect(wallSacks(0, 40)).toBe(0);
    expect(wallSacks(Infinity, 40)).toBe(0);
  });
});

describe('kalkulator dinding: item ke RAB', () => {
  const calc = wallMaterials(100, 'merah', WALL_DEFAULTS);
  const base = { calc, jenisBata: 'merah', koef: WALL_DEFAULTS, effectiveMultiplier: 1, clusterTypology: 'double' };

  it('centangan bawaan: bata (buah), semen 2 sisi (sak), pasir 2 sisi, cat pail', () => {
    const items = wallBoqItems({
      ...base,
      prices: { hargaBata: '', hargaMortarSak: '', hargaSemenSak: '70000', hargaPasirM3: '380000', hargaCatLiter: '' },
      send: { sendBataPcs: true, sendSemen2Sak: true, sendPasir2: true, sendCatPail: true },
    });
    expect(items.map((item) => [item.label, item.satuan, item.jumlah, item.harga])).toEqual([
      ['Bata Merah Standar', 'Buah', 7000, 950],
      ['Semen Portland (plester+acian, 2 sisi)', 'Sak', Math.ceil((968 + 1248 + 650) / 40), 70000],
      ['Pasir Pasang (plester, 2 sisi)', 'm³', 9.7, 380000],
      ['Cat Tembok Dinding 2 Sisi (Pail @20kg)', 'Pail', 3, 650000],
    ]);
  });

  it('kg & harga per kg dari harga sak; label cluster', () => {
    const items = wallBoqItems({
      ...base,
      effectiveMultiplier: 3,
      clusterTypology: 'shared',
      prices: { hargaSemenSak: '72000' },
      send: { sendSemen1Kg: true },
    });
    expect(items).toEqual([
      expect.objectContaining({ label: 'Semen Portland (plester+acian, 1 sisi) [Total 3 Unit Cluster · Dinding Bersama]', satuan: 'Kg', jumlah: 1917, harga: 1800 }),
    ]);
  });

  it('bata ringan: mortar sak; tidak ada centangan → kosong', () => {
    const ringan = wallMaterials(100, 'ringan', WALL_DEFAULTS);
    const items = wallBoqItems({ ...base, calc: ringan, jenisBata: 'ringan', prices: { hargaMortarSak: '95000' }, send: { sendMortarBataSak: true } });
    expect(items).toEqual([expect.objectContaining({ label: 'Mortar Perekat Bata Ringan', satuan: 'Sak', jumlah: 10, harga: 95000 })]);
    expect(wallBoqItems({ ...base, send: {} })).toEqual([]);
  });
});
