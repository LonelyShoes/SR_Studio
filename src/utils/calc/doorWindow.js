/**
 * Kalkulator kusen, pintu & jendela (murni): total kusen, kaca, daun, engsel, kunci (cluster & bukaan pembatas),
 * perkiraan biaya, dan item yang dikirim ke RAB. Dipindahkan apa adanya dari DoorWindowCalculator.
 */
import { parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

const metre = (value) => value.toFixed(2).replace('.', ',');

/**
 * Jadwal bukaan dari denah: pintu dan jendela sejenis & seukuran di semua lantai menjadi satu tipe (P1, P2, J1, ...).
 * Bukaan tanpa daun tidak memakai kusen, jadi tidak ikut. Daun, kaca, dan tanda hook tidak ada di denah; bawaannya bisa
 * diubah lewat `details` = { [key]: { leaves, glassArea, isHookOnly } }.
 */
export function openingSchedule(floors, details = {}) {
  const groups = new Map();
  for (const { layout } of floors) for (const o of layout.op) {
    if (o.k === 'lubang') continue;
    const key = `${o.k}|${o.l}|${o.h}`;
    const group = groups.get(key) || { key, k: o.k, l: o.l, h: o.h, qty: 0 };
    group.qty += 1;
    groups.set(key, group);
  }
  const count = { pintu: 0, jendela: 0 };
  return [...groups.values()].sort((a, b) => b.k.localeCompare(a.k) || b.l - a.l || b.h - a.h).map(({ key, k, l, h, qty }) => {
    const door = k === 'pintu';
    const id = `${door ? 'P' : 'J'}${(count[k] += 1)}`;
    const own = details?.[key] || {};
    const leaves = own.leaves || (l >= 1.2 ? 2 : 1);
    return {
      key, id, type: door ? 'door' : 'window', name: `${door ? 'Pintu' : 'Jendela'} ${metre(l)} × ${metre(h)} m`, width: l, height: h, qty,
      glassArea: own.glassArea ?? (door ? 0 : Math.round(l * h * 80) / 100), leaves, hinges: leaves * (door ? 3 : 2), lockType: door ? 'mortise' : 'casement', isHookOnly: Boolean(own.isHookOnly),
    };
  });
}

/** Total kebutuhan semua bukaan (kusen & kaca + 5% susut). */
export function doorWindowTotals({ clusterApplyMode, openings, clusterUnits }) {
  let totalKusenMeter = 0;
  let totalKacaM2 = 0;
  let totalPintuDaun = 0;
  let totalJendelaDaun = 0;
  let totalEngselPintu = 0;
  let totalEngselJendela = 0;
  let totalKunci = 0;

  const baseMult = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;

  openings.forEach(item => {
    const q = Math.max(0, parseInt(item.qty) || 0);
    if (q === 0) return;

    // Multiplier untuk bukaan ini:
    // Jika isHookOnly === true, pengali dibatasi maksimal 2 unit se-cluster
    const itemMult = (clusterApplyMode === 'multiplied' && item.isHookOnly)
      ? Math.min(2, baseMult)
      : baseMult;

    const effectiveQty = q * itemMult;

    const w = parseFloat(item.width) || 0;
    const h = parseFloat(item.height) || 0;

    // Panjang kusen per unit:
    let kusenPerUnit = 0;
    if (item.type === 'door') {
      kusenPerUnit = (2 * h) + w;
      if (item.leaves > 1) kusenPerUnit += h;
    } else {
      kusenPerUnit = 2 * (w + h);
      if (item.leaves > 1) kusenPerUnit += h;
    }

    totalKusenMeter += kusenPerUnit * effectiveQty;
    totalKacaM2 += (parseFloat(item.glassArea) || 0) * effectiveQty;

    if (item.type === 'door') {
      totalPintuDaun += (item.leaves || 1) * effectiveQty;
      totalEngselPintu += (item.hinges || 3) * effectiveQty;
      if (item.lockType !== 'none') totalKunci += effectiveQty;
    } else {
      totalJendelaDaun += (item.leaves || 1) * effectiveQty;
      totalEngselJendela += (item.hinges || 2) * effectiveQty;
    }
  });

  // Kusen waste factor 5%
  totalKusenMeter = Math.round(totalKusenMeter * 1.05 * 100) / 100;
  totalKacaM2 = Math.round(totalKacaM2 * 1.05 * 100) / 100;

  return {
    totalKusenMeter,
    totalKacaM2,
    totalPintuDaun,
    totalJendelaDaun,
    totalEngselPintu,
    totalEngselJendela,
    totalKunci,
    multiplier: baseMult
  };
}

/** Perkiraan biaya bahan yang dicentang. */
export function doorWindowCost({ hargaKusen, hargaKaca, hargaKunci, hargaEngselPintu, hargaEngselJendela, hargaDoorCloser, sendKusen, sendKaca, sendKunci, sendEngselPintu, sendEngselJendela, sendDoorCloser, kusenDispatchUnit, totals }) {
  let cost = 0;
  if (sendKusen) cost += (kusenDispatchUnit === 'batang' ? ceilQty(totals.totalKusenMeter / 6) : totals.totalKusenMeter) * parseNum(hargaKusen);
  if (sendKaca) cost += totals.totalKacaM2 * parseNum(hargaKaca);
  if (sendKunci) cost += totals.totalKunci * parseNum(hargaKunci);
  if (sendEngselPintu) cost += totals.totalEngselPintu * parseNum(hargaEngselPintu);
  if (sendEngselJendela) cost += totals.totalEngselJendela * parseNum(hargaEngselJendela);
  if (sendDoorCloser) cost += totals.totalPintuDaun * parseNum(hargaDoorCloser);
  return cost;
}

/** Item RAB sesuai centangan. */
export function doorWindowBoqItems({ kusenProfile, glassType, hargaKusen, hargaKaca, hargaKunci, hargaEngselPintu, hargaEngselJendela, hargaDoorCloser, sendKusen, sendKaca, sendKunci, sendEngselPintu, sendEngselJendela, sendDoorCloser, kusenDispatchUnit, totals }) {
  const itemsToSend = [];

  if (sendKusen && totals.totalKusenMeter > 0) {
    const kusenLabel = kusenProfile === 'alum_3' 
      ? 'Kusen Aluminium 3 Inch' 
      : kusenProfile === 'alum_4' 
      ? 'Kusen Aluminium 4 Inch' 
      : 'Kusen Kayu Kamper Samarinda';

    if (kusenDispatchUnit === 'batang') {
      const btg6m = ceilQty(totals.totalKusenMeter / 6);
      itemsToSend.push({
        category: 'kusen_pintu_jendela',
        label: `${kusenLabel} (Batang 6.0m)`,
        satuan: 'Batang',
        jumlah: btg6m,
        harga: parseNum(hargaKusen) || 245000,
        source: 'Kalkulator Kusen & Bukaan (Standar Toko 6m)'
      });
    } else {
      itemsToSend.push({
        category: 'kusen_pintu_jendela',
        label: `${kusenLabel} — Keliling Terpasang`,
        satuan: 'm\'',
        jumlah: totals.totalKusenMeter,
        harga: parseNum(hargaKusen) || 199880,
        source: 'Kalkulator Kusen & Bukaan'
      });
    }
  }

  if (sendKaca && totals.totalKacaM2 > 0) {
    const glassLabel = glassType === 'kaca_5mm' 
      ? 'Kaca Polos 5mm' 
      : glassType === 'kaca_rayban' 
      ? 'Kaca Rayban / Gelap 5mm' 
      : 'Kaca Tempered 8mm';

    itemsToSend.push({
      category: 'kusen_pintu_jendela',
      label: `${glassLabel} (Bukaan Pintu & Jendela)`,
      satuan: 'm²',
      jumlah: totals.totalKacaM2,
      harga: parseNum(hargaKaca) || 125600,
      source: 'Kalkulator Kusen & Bukaan'
    });
  }

  if (sendKunci && totals.totalKunci > 0) {
    itemsToSend.push({
      category: 'kusen_pintu_jendela',
      label: 'Kunci Tanam / Mortise Lock Standar Pintu',
      satuan: 'Buah',
      jumlah: totals.totalKunci,
      harga: parseNum(hargaKunci) || 72700,
      source: 'Kalkulator Kusen & Bukaan'
    });
  }

  if (sendEngselPintu && totals.totalEngselPintu > 0) {
    itemsToSend.push({
      category: 'kusen_pintu_jendela',
      label: 'Engsel Kupu-kupu 4 Inch (Pintu)',
      satuan: 'Buah',
      jumlah: totals.totalEngselPintu,
      harga: parseNum(hargaEngselPintu) || 76900,
      source: 'Kalkulator Kusen & Bukaan'
    });
  }

  if (sendEngselJendela && totals.totalEngselJendela > 0) {
    itemsToSend.push({
      category: 'kusen_pintu_jendela',
      label: 'Engsel Casement 8 Inch / Friction Stay (Jendela)',
      satuan: 'Set',
      jumlah: totals.totalEngselJendela,
      harga: parseNum(hargaEngselJendela) || 55000,
      source: 'Kalkulator Kusen & Bukaan'
    });
  }

  if (sendDoorCloser && totals.totalPintuDaun > 0) {
    itemsToSend.push({
      category: 'kusen_pintu_jendela',
      label: 'Door Closer Otomatis',
      satuan: 'Set',
      jumlah: totals.totalPintuDaun,
      harga: parseNum(hargaDoorCloser) || 164600,
      source: 'Kalkulator Kusen & Bukaan'
    });
  }

  return itemsToSend;
}
