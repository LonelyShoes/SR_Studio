import { describe, expect, it } from 'vitest';
import { doorWindowBoqItems, doorWindowCost, doorWindowTotals } from './doorWindow.js';

const openings = [
  { id: 'p1', type: 'door', width: '0.9', height: '2.1', leaves: 1, hinges: 3, lockType: 'kunci', glassArea: '0', qty: '2' },
  { id: 'j1', type: 'window', width: '1.2', height: '1.0', leaves: 2, hinges: 2, lockType: 'none', glassArea: '0.9', qty: '3' },
];

describe('kalkulator kusen & bukaan', () => {
  it('total kusen (pintu 2h+w, jendela keliling + tiang tengah) + 5% susut', () => {
    const t = doorWindowTotals({ openings, clusterApplyMode: 'multiplied', clusterUnits: 1 });
    // pintu (2×2,1 + 0,9) × 2 = 10,2; jendela (2×(1,2+1,0) + 1,0) × 3 = 16,2
    expect(t.totalKusenMeter).toBe(Math.round((10.2 + 16.2) * 1.05 * 100) / 100);
    expect(t.totalKacaM2).toBe(Math.round(0.9 * 3 * 1.05 * 100) / 100);
    expect(t).toMatchObject({ totalPintuDaun: 2, totalEngselPintu: 6, totalKunci: 2, totalJendelaDaun: 6, totalEngselJendela: 6, multiplier: 1 });
  });

  it('cluster: bukaan pembatas (hook only) maksimal 2 unit', () => {
    const t = doorWindowTotals({ openings: [{ ...openings[0], isHookOnly: true }, openings[1]], clusterApplyMode: 'multiplied', clusterUnits: 4 });
    expect(t.multiplier).toBe(4);
    expect(t.totalPintuDaun).toBe(2 * 2); // dibatasi 2 unit
    expect(t.totalJendelaDaun).toBe(2 * 3 * 4);
  });

  it('biaya hanya bahan yang dicentang', () => {
    const totals = doorWindowTotals({ openings, clusterApplyMode: 'single', clusterUnits: 4 });
    const cost = doorWindowCost({
      totals,
      hargaKusen: '100000',
      hargaKaca: '200000',
      hargaKunci: '300000',
      hargaEngselPintu: '1000',
      hargaEngselJendela: '2000',
      hargaDoorCloser: '5000',
      sendKusen: true,
      sendKaca: false,
      sendKunci: true,
      sendEngselPintu: false,
      sendEngselJendela: false,
      sendDoorCloser: true,
    });
    expect(cost).toBeCloseTo(totals.totalKusenMeter * 100000 + 2 * 300000 + 2 * 5000, 6);
  });

  it('item RAB: kusen dengan profil & kunci', () => {
    const totals = doorWindowTotals({ openings, clusterApplyMode: 'single', clusterUnits: 1 });
    const items = doorWindowBoqItems({
      totals,
      kusenProfile: 'alum_4',
      glassType: 'bening_5',
      kusenDispatchUnit: 'meter',
      hargaKusen: '',
      hargaKaca: '',
      hargaKunci: '',
      hargaEngselPintu: '',
      hargaEngselJendela: '',
      hargaDoorCloser: '',
      sendKusen: true,
      sendKaca: false,
      sendKunci: true,
      sendEngselPintu: false,
      sendEngselJendela: false,
      sendDoorCloser: false,
    });
    expect(items[0].label).toContain('Kusen Aluminium 4 Inch');
    expect(items.find((item) => /Kunci/i.test(item.label)).jumlah).toBe(2);
  });
});
