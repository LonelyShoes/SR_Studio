/**
 * Kalkulator lantai & keramik (murni): besaran keramik, adukan dasar, perekat, nat, waterproofing, nosing tangga,
 * plint — dan item yang dikirim ke RAB. Dipindahkan apa adanya dari FloorCalculator agar teruji tanpa React.
 */
import { DENSITIES, FLOOR_BASE_MIX } from '../../data/calculatorConstants.js';
import { parseNum } from '../formatters.js';
import { ceilQty } from './rounding.js';

/** Semua besaran untuk satu masukan (tile = ukuran keramik terpilih dari TILE_DATA). */
export function floorQuantities({ luas, tile, clusterUnits, clusterApplyMode, inWpArea, inNosingSteps, inNosingWidth, hitungPlint, plintMode, plintPanjangRuang, plintLebarRuang, plintBukaanPintu, plintManualMeter, plintSisiDepan, plintSisiBelakang, plintSisiKiri, plintSisiKanan }) {
  const effectiveMultiplier = clusterApplyMode === 'multiplied' ? Math.max(1, clusterUnits || 1) : 1;

  // Calculations
  const baseLuas = parseNum(luas);
  const luasVal = baseLuas * effectiveMultiplier;
  const tileAreaM2 = tile.p * tile.l;

  const pcs = luasVal > 0 ? ceilQty(luasVal / tileAreaM2) : 0;
  const dus = luasVal > 0 ? ceilQty(pcs / tile.pcsPerDus) : 0;

  const semenKg = luasVal * FLOOR_BASE_MIX.SEMEN_PER_M2;
  const semenZak = ceilQty(semenKg / DENSITIES.ZAK_SEMEN);

  const pasirM3 = luasVal * FLOOR_BASE_MIX.PASIR_M3_PER_M2;
  const pasirKg = pasirM3 * DENSITIES.PASIR;

  const mortarKg = luasVal * tile.mortar;
  const mortarZak = ceilQty(mortarKg / DENSITIES.ZAK_SEMEN);

  const natWidthM = tile.natWidth / 1000;
  const natDepthM = tile.natDepth / 1000;
  const natKg = luasVal > 0 
    ? ((tile.p + tile.l) / (tile.p * tile.l)) * natWidthM * natDepthM * luasVal * DENSITIES.NAT 
    : 0;

  // Multi-Storey Calculations: Waterproofing & Nosing
  const baseWpArea = parseNum(inWpArea);
  const wpAreaVal = baseWpArea * effectiveMultiplier;
  const wpKg = wpAreaVal * 1.5; // 1.5 kg / m2 (2 lapis)
  const wpSets = wpAreaVal > 0 ? ceilQty(wpKg / 25) : 0; // set 25kg

  const baseNosingSteps = parseInt(inNosingSteps, 10) || 0;
  const nosingWidth = parseNum(inNosingWidth) || 1.0;
  const nosingMeter = baseNosingSteps * nosingWidth * effectiveMultiplier;

  // Kalkulasi Plint Lantai (Skirting)
  const pRuang = parseNum(plintPanjangRuang);
  const lRuang = parseNum(plintLebarRuang);
  const bukaanPintuM = parseNum(plintBukaanPintu) || 0;

  const approxSide = baseLuas > 0 ? Math.sqrt(baseLuas) : 0;
  const pEffRuang = pRuang > 0 ? pRuang : approxSide;
  const lEffRuang = lRuang > 0 ? lRuang : approxSide;

  let basePlintMeter = 0;
  if (hitungPlint) {
    if (plintMode === 'auto') {
      const kelilingRuang = 2 * (pEffRuang + lEffRuang);
      basePlintMeter = Math.max(0, kelilingRuang - bukaanPintuM);
    } else if (plintMode === 'sides') {
      let sum = 0;
      if (plintSisiDepan) sum += pEffRuang;
      if (plintSisiBelakang) sum += pEffRuang;
      if (plintSisiKiri) sum += lEffRuang;
      if (plintSisiKanan) sum += lEffRuang;
      basePlintMeter = Math.max(0, sum - bukaanPintuM);
    } else if (plintMode === 'manual') {
      basePlintMeter = parseNum(plintManualMeter);
    }
  }

  const plintMeterVal = basePlintMeter * effectiveMultiplier;
  const tilePanjangM = tile.p || 0.4;
  const plintPcs = plintMeterVal > 0 ? ceilQty(plintMeterVal / tilePanjangM) : 0;

  return { effectiveMultiplier, baseLuas, luasVal, tileAreaM2, pcs, dus, semenKg, semenZak, pasirM3, pasirKg, mortarKg, mortarZak, natWidthM, natDepthM, natKg, baseWpArea, wpAreaVal, wpKg, wpSets, baseNosingSteps, nosingWidth, nosingMeter, pRuang, lRuang, bukaanPintuM, approxSide, pEffRuang, lEffRuang, basePlintMeter, plintMeterVal, tilePanjangM, plintPcs };
}

/** Item RAB sesuai centangan. `q` = hasil floorQuantities. */
export function floorBoqItems(q, { hargaKeramik, hargaSemen, hargaPasir, hargaMortar, hargaNat, hargaWaterproofing, hargaNosing, hargaPlint, catData, activeSize, tile, sendKeramikPcs, sendKeramikDus, sendSemen, sendPasir, sendMortar, sendNat, mortarUnit, natUnit, hitungPlint, sendPlint, sendWaterproofing, sendNosing }) {
  const { effectiveMultiplier, pcs, dus, semenZak, pasirM3, mortarKg, mortarZak, natKg, wpSets, nosingMeter, plintMeterVal } = q;
  const pKeramik = parseNum(hargaKeramik);
  const pSemen = parseNum(hargaSemen);
  const pPasir = parseNum(hargaPasir);
  const pMortar = parseNum(hargaMortar);
  const pNat = parseNum(hargaNat);

  const tileLabel = `${catData.label} ${activeSize.replace('x', '×')} cm`;
  const itemsToSend = [];

  if (sendKeramikPcs && pcs > 0) {
    itemsToSend.push({
      category: 'lantai',
      label: `Keramik — ${tileLabel}`,
      satuan: 'Buah',
      jumlah: pcs,
      harga: pKeramik > 0 ? Math.round(pKeramik / tile.pcsPerDus) : 0,
      source: 'Kalkulator Lantai Keramik'
    });
  }
  if (sendKeramikDus && dus > 0) {
    itemsToSend.push({
      category: 'lantai',
      label: `Keramik — ${tileLabel}`,
      satuan: 'Dus',
      jumlah: dus,
      harga: pKeramik,
      source: 'Kalkulator Lantai Keramik'
    });
  }
  if (sendSemen && semenZak > 0) {
    itemsToSend.push({
      category: 'lantai',
      label: 'Semen Portland (adukan dasar lantai)',
      satuan: 'Sak',
      jumlah: semenZak,
      harga: pSemen,
      source: 'Kalkulator Lantai Keramik'
    });
  }
  if (sendPasir && pasirM3 > 0) {
    itemsToSend.push({
      category: 'lantai',
      label: 'Pasir Pasang (adukan dasar lantai)',
      satuan: 'm³',
      jumlah: +pasirM3.toFixed(3),
      harga: pPasir,
      source: 'Kalkulator Lantai Keramik'
    });
  }
  if (sendMortar && mortarKg > 0) {
    if (mortarUnit === 'sak') {
      itemsToSend.push({
        category: 'lantai',
        label: 'Mortar Instan Perekat Keramik (Sak @40kg)',
        satuan: 'Sak',
        jumlah: mortarZak,
        harga: pMortar > 0 ? pMortar : 95000,
        source: 'Kalkulator Lantai Keramik'
      });
    } else {
      itemsToSend.push({
        category: 'lantai',
        label: 'Mortar Instan Perekat Keramik (Thin-Bed)',
        satuan: 'Kg',
        jumlah: Math.round(mortarKg),
        harga: pMortar > 0 ? Math.round(pMortar / 40) : 2375,
        source: 'Kalkulator Lantai Keramik'
      });
    }
  }
  if (sendNat && natKg > 0) {
    if (natUnit === 'bungkus') {
      itemsToSend.push({
        category: 'lantai',
        label: 'Semen Warna Pengisi Nat (Bungkus @1kg)',
        satuan: 'Bungkus',
        jumlah: ceilQty(natKg),
        harga: pNat > 0 ? pNat : 18000,
        source: 'Kalkulator Lantai Keramik'
      });
    } else {
      itemsToSend.push({
        category: 'lantai',
        label: 'Semen Warna (Pengisi Nat Keramik)',
        satuan: 'Kg',
        jumlah: +natKg.toFixed(1),
        harga: pNat,
        source: 'Kalkulator Lantai Keramik'
      });
    }
  }
  const pWp = parseNum(hargaWaterproofing) || 285000;
  const pNosing = parseNum(hargaNosing) || 45000;
  const pPlint = parseNum(hargaPlint) || 25000;
  const clusterSuffix = effectiveMultiplier > 1 ? ` [x${effectiveMultiplier} Unit Cluster]` : '';

  if (hitungPlint && sendPlint && plintMeterVal > 0) {
    itemsToSend.push({
      category: 'lantai',
      label: `Plint Keramik ${activeSize.replace('x', '×')} cm (Tinggi 10cm)${clusterSuffix}`,
      satuan: "m'",
      jumlah: +plintMeterVal.toFixed(2),
      harga: pPlint,
      source: 'Kalkulator Lantai Keramik'
    });
  }

  if (sendWaterproofing && wpSets > 0) {
    itemsToSend.push({
      category: 'lantai',
      label: `Waterproofing Semen Elastis 2-Komponen (K. Mandi/Balkon Lt. 2)${clusterSuffix}`,
      satuan: 'Set',
      jumlah: wpSets,
      harga: pWp,
      source: 'Kalkulator Lantai Keramik'
    });
  }

  if (sendNosing && nosingMeter > 0) {
    const btgNosing = ceilQty((nosingMeter * 1.05) / 2.7);
    itemsToSend.push({
      category: 'lantai',
      label: `Step Nosing Profil Anti-Slip Tangga (Batang @2.7m) (${nosingMeter.toFixed(1)} m')${clusterSuffix}`,
      satuan: 'Batang',
      jumlah: btgNosing,
      harga: pNosing > 0 ? Math.round(pNosing * 2.7) : 125000,
      source: 'Kalkulator Lantai (Kemasan Batang Toko 2.7m)'
    });
  }

  return itemsToSend;
}
