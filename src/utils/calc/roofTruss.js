/**
 * Studio rangka kuda-kuda baja ringan (murni): geometri satu kuda-kuda (elevasi, batang & panjang), kebutuhan bahan
 * seluruh atap (C75, reng, penutup, nok, lisplang, talang, sekrup) dan item yang dikirim ke RAB.
 * Dipindahkan apa adanya dari RoofTrussStudio. `L`, `alpha`, `O`, `P`, `S` = bentang (m), kemiringan (°), tritisan (m),
 * panjang bangunan (m), jarak kuda-kuda (m) yang sudah dibatasi komponen.
 */
import { formatNumber, parseNum } from '../formatters.js';
import { ceilQty, countBySpacing } from './rounding.js';

// Master data spesifikasi Nok / Bubungan Puncak Atap
export const NOK_TYPES = {
  metal_pasir: { 
    id: 'metal_pasir',
    name: 'Nok Bulat Metal Pasir', 
    len: 0.85, 
    unit: 'keping', 
    desc: 'Panjang 90cm (efektif 85cm overlap 5cm), cocok untuk genteng metal pasir' 
  },
  spandek: { 
    id: 'spandek',
    name: 'Nok C-Truss Zincalume Lipat', 
    len: 2.85, 
    unit: 'batang', 
    desc: 'Panjang 3.0m (efektif 2.85m overlap 15cm), cocok untuk atap spandek' 
  },
  genteng_beton: { 
    id: 'genteng_beton',
    name: 'Nok Segitiga Genteng Beton', 
    len: 0.30, 
    unit: 'keping', 
    desc: 'Kebutuhan standar ~3.3 keping per meter lari bubungan' 
  },
  genteng_keramik: { 
    id: 'genteng_keramik',
    name: 'Nok Bulat Keramik Glazur', 
    len: 0.31, 
    unit: 'keping', 
    desc: 'Kebutuhan standar ~3.2 keping per meter lari bubungan' 
  }
};

// Master data spesifikasi Lisplang GRC & Kayu
export const LISPLANG_TYPES = {
  grc_single: { 
    id: 'grc_single',
    name: 'Lisplang GRC 1 Trap (20cm x 2.44m)', 
    len: 2.44, 
    unit: 'lembar',
    desc: 'Tahan air, anti rayap, tebal 8mm, finishing cat eksterior' 
  },
  grc_double: { 
    id: 'grc_double',
    name: 'Lisplang GRC 2 Trap Bertingkat (20/10cm x 2.44m)', 
    len: 2.44, 
    unit: 'lembar',
    desc: 'Tampilan klasik mewah kombinasi papan 20cm dan 10cm' 
  },
  kayu_meranti: { 
    id: 'kayu_meranti',
    name: 'Lisplang Kayu Kamper / Meranti (2/20cm x 4m)', 
    len: 4.0, 
    unit: 'batang',
    desc: 'Estetika natural kayu solid profil tahan cuaca' 
  },
  metal_zincalume: { 
    id: 'metal_zincalume',
    name: 'Lisplang Metal Zincalume (0.35mm x 3m)', 
    len: 3.0, 
    unit: 'batang',
    desc: 'Presisi pabrikasi, ringan, anti karat, cepat terpasang' 
  }
};

// Master data spesifikasi Talang Air Hujan & Seng Jurai
export const TALANG_TYPES = {
  pvc_kotak: { 
    id: 'pvc_kotak',
    name: 'Talang PVC Kotak Standard (12cm x 4m)', 
    len: 4.0, 
    unit: 'batang',
    mat: 'PVC', 
    desc: 'Ekonomis, anti karat, ringan, cocok untuk perumahan' 
  },
  pvc_setengah: { 
    id: 'pvc_setengah',
    name: 'Talang PVC 1/2 Lingkaran (6" x 4m)', 
    len: 4.0, 
    unit: 'batang',
    mat: 'PVC', 
    desc: 'Aliran air hidrolik optimal, minim endapan daun' 
  },
  seng_jurai: { 
    id: 'seng_jurai',
    name: 'Talang Seng Jurai Dalam Galvalum (0.35mm x 3m)', 
    len: 3.0, 
    unit: 'batang',
    mat: 'Galvalum', 
    desc: 'Lipatan talang lembah jurai dalam penahan limpasan deras' 
  },
  metal_kotak: { 
    id: 'metal_kotak',
    name: 'Talang Metal Powder Coating (15cm x 3m)', 
    len: 3.0, 
    unit: 'batang',
    mat: 'Zincalume', 
    desc: 'Kapasitas debit besar, kokoh tahan benturan dan panas' 
  }
};

/** Geometri satu kuda-kuda: tinggi, titik, batang (atas, bawah, diagonal) dan panjangnya. */
export function roofTrussGeometry({ trussType, L, alpha, O }) {
  const rad = (alpha * Math.PI) / 180;
  const isMonopitch = trussType === 'monopitch';

  // Tinggi puncak kuda-kuda (H)
  const H = isMonopitch ? L * Math.tan(rad) : (L / 2) * Math.tan(rad);

  // Titik tumpuan dinding: (0, 0) dan (L, 0)
  // Titik overstek: (-O, -O*tan(rad)) dan (L+O, -O*tan(rad))
  const eaveDrop = O * Math.tan(rad);

  const members = []; // { id, name, role: 'top' | 'bottom' | 'web', x1, y1, x2, y2, len }

  const addMember = (id, name, role, x1, y1, x2, y2) => {
    const len = Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2));
    members.push({ id, name, role, x1, y1, x2, y2, len });
  };

  if (isMonopitch) {
    // ---------------- MONOPITCH / ATAP SANDAR ----------------
    const eaveLeft = { x: -O, y: -eaveDrop };
    const nodeSupportLeft = { x: 0, y: 0 };
    const nodeSupportRight = { x: L, y: 0 };
    const peakRight = { x: L, y: H };
    const eaveRight = { x: L + O, y: H + eaveDrop };

    // Batang Atas (Top Chord / Rafter)
    addMember('tc-mono-left', 'Overstek Tritisan Bawah', 'top', eaveLeft.x, eaveLeft.y, nodeSupportLeft.x, nodeSupportLeft.y);
    addMember('tc-mono-main', 'Rafter Utama Sandar', 'top', nodeSupportLeft.x, nodeSupportLeft.y, peakRight.x, peakRight.y);
    addMember('tc-mono-right', 'Overstek Tritisan Atas', 'top', peakRight.x, peakRight.y, eaveRight.x, eaveRight.y);

    // Batang Bawah (Bottom Chord / Tie Beam)
    addMember('bc-mono', 'Batang Tarik Bawah (Bottom Chord)', 'bottom', nodeSupportLeft.x, 0, nodeSupportRight.x, 0);

    // Batang Vertikal Kanan (Tiang Kolom Sandar)
    addMember('wb-mono-col', 'Tiang Kolom Puncak Sandar', 'web', nodeSupportRight.x, 0, peakRight.x, peakRight.y);

    // Batang Pengisi (Webs): 3 Tiang Vertikal + 3 Diagonal
    const nDiv = 4;
    for (let i = 1; i < nDiv; i++) {
      const xVal = (L / nDiv) * i;
      const yTop = xVal * Math.tan(rad);
      addMember(`wb-mono-v${i}`, `Tiang Vertikal Web ${i}`, 'web', xVal, 0, xVal, yTop);

      const xPrev = (L / nDiv) * (i - 1);
      addMember(`wb-mono-d${i}`, `Diagonal Pengaku Web ${i}`, 'web', xPrev, 0, xVal, yTop);
    }

  } else {
    // ---------------- ATAP SIMETRIS (DUAL PITCH / PELANA) ----------------
    const eaveLeft = { x: -O, y: -eaveDrop };
    const nodeSupportLeft = { x: 0, y: 0 };
    const peak = { x: L / 2, y: H };
    const nodeSupportRight = { x: L, y: 0 };
    const eaveRight = { x: L + O, y: -eaveDrop };

    // Top Chords
    addMember('tc-left-eave', 'Overstek Tritisan Kiri', 'top', eaveLeft.x, eaveLeft.y, nodeSupportLeft.x, nodeSupportLeft.y);
    addMember('tc-left-main', 'Rafter Kiri (Top Chord Left)', 'top', nodeSupportLeft.x, nodeSupportLeft.y, peak.x, peak.y);
    addMember('tc-right-main', 'Rafter Kanan (Top Chord Right)', 'top', peak.x, peak.y, nodeSupportRight.x, nodeSupportRight.y);
    addMember('tc-right-eave', 'Overstek Tritisan Kanan', 'top', nodeSupportRight.x, nodeSupportRight.y, eaveRight.x, eaveRight.y);

    // Bottom Chord
    addMember('bc-main', 'Batang Tarik Bawah (Tie Beam)', 'bottom', nodeSupportLeft.x, 0, nodeSupportRight.x, 0);

    // Center bottom node
    const centerBottom = { x: L / 2, y: 0 };

    if (trussType === 'king_post') {
      // KING POST: Tiang vertikal tengah + 2 strut penyangga
      addMember('wb-king-v', 'Tiang Raja (King Post Vertikal)', 'web', centerBottom.x, 0, peak.x, peak.y);
      addMember('wb-king-s1', 'Strut Kiri King Post', 'web', centerBottom.x, 0, L / 4, H / 2);
      addMember('wb-king-s2', 'Strut Kanan King Post', 'web', centerBottom.x, 0, (3 * L) / 4, H / 2);

    } else if (trussType === 'queen_post') {
      // QUEEN POST: Dua tiang vertikal penopang
      const q1 = { x: L / 3, y: (2 * H) / 3 };
      const q2 = { x: (2 * L) / 3, y: (2 * H) / 3 };

      addMember('wb-queen-v1', 'Tiang Queen Post Kiri', 'web', L / 3, 0, q1.x, q1.y);
      addMember('wb-queen-v2', 'Tiang Queen Post Kanan', 'web', (2 * L) / 3, 0, q2.x, q2.y);
      addMember('wb-queen-col', 'Balok Penjepit Atas (Collar Beam)', 'web', q1.x, q1.y, q2.x, q2.y);
      addMember('wb-queen-d1', 'Diagonal Pengaku Kiri', 'web', 0, 0, q1.x, q1.y);
      addMember('wb-queen-d2', 'Diagonal Pengaku Kanan', 'web', L, 0, q2.x, q2.y);

    } else if (trussType === 'howe') {
      // HOWE TRUSS: 5 Tiang Vertikal, Diagonal miring NAIK ke arah puncak
      const x1 = L / 6;
      const x2 = (2 * L) / 6;
      const x3 = L / 2;
      const x4 = (4 * L) / 6;
      const x5 = (5 * L) / 6;

      const y1 = x1 * Math.tan(rad);
      const y2 = x2 * Math.tan(rad);
      const y4 = y2;
      const y5 = y1;

      addMember('wb-howe-v1', 'Vertikal Howe Kiri 1', 'web', x1, 0, x1, y1);
      addMember('wb-howe-v2', 'Vertikal Howe Kiri 2', 'web', x2, 0, x2, y2);
      addMember('wb-howe-v3', 'King Post Vertikal Tengah', 'web', x3, 0, x3, H);
      addMember('wb-howe-v4', 'Vertikal Howe Kanan 2', 'web', x4, 0, x4, y4);
      addMember('wb-howe-v5', 'Vertikal Howe Kanan 1', 'web', x5, 0, x5, y5);

      // Diagonals HOWE: Miring NAIK ke puncak
      addMember('wb-howe-d1', 'Diagonal Howe Kiri 1', 'web', 0, 0, x1, y1);
      addMember('wb-howe-d2', 'Diagonal Howe Kiri 2', 'web', x1, 0, x2, y2);
      addMember('wb-howe-d3', 'Diagonal Howe Kanan 2', 'web', x5, 0, x4, y4);
      addMember('wb-howe-d4', 'Diagonal Howe Kanan 1', 'web', L, 0, x5, y5);

    } else if (trussType === 'pratt') {
      // PRATT TRUSS: 5 Tiang Vertikal, Diagonal miring TURUN ke arah tengah
      const x1 = L / 6;
      const x2 = (2 * L) / 6;
      const x3 = L / 2;
      const x4 = (4 * L) / 6;
      const x5 = (5 * L) / 6;

      const y1 = x1 * Math.tan(rad);
      const y2 = x2 * Math.tan(rad);
      const y4 = y2;
      const y5 = y1;

      addMember('wb-pratt-v1', 'Vertikal Pratt Kiri 1', 'web', x1, 0, x1, y1);
      addMember('wb-pratt-v2', 'Vertikal Pratt Kiri 2', 'web', x2, 0, x2, y2);
      addMember('wb-pratt-v3', 'King Post Vertikal Tengah', 'web', x3, 0, x3, H);
      addMember('wb-pratt-v4', 'Vertikal Pratt Kanan 2', 'web', x4, 0, x4, y4);
      addMember('wb-pratt-v5', 'Vertikal Pratt Kanan 1', 'web', x5, 0, x5, y5);

      // Diagonals PRATT: Miring TURUN ke tengah
      addMember('wb-pratt-d1', 'Diagonal Pratt Kiri 1', 'web', x1, y1, x2, 0);
      addMember('wb-pratt-d2', 'Diagonal Pratt Kiri 2', 'web', x2, y2, x3, 0);
      addMember('wb-pratt-d3', 'Diagonal Pratt Kanan 2', 'web', x4, y4, x3, 0);
      addMember('wb-pratt-d4', 'Diagonal Pratt Kanan 1', 'web', x5, y5, x4, 0);

    } else {
      // FINK TRUSS (W-TRUSS) - Standar baja ringan paling efisien
      const midTopL = { x: L / 4, y: H / 2 };
      const midTopR = { x: (3 * L) / 4, y: H / 2 };
      const thirdBottomL = { x: L / 3, y: 0 };
      const thirdBottomR = { x: (2 * L) / 3, y: 0 };

      // 4 Batang Web membentuk W
      addMember('wb-fink-w1', 'Web Fink Kiri 1', 'web', thirdBottomL.x, 0, midTopL.x, midTopL.y);
      addMember('wb-fink-w2', 'Web Fink Kiri 2 ke Puncak', 'web', thirdBottomL.x, 0, peak.x, peak.y);
      addMember('wb-fink-w3', 'Web Fink Kanan 1 ke Puncak', 'web', thirdBottomR.x, 0, peak.x, peak.y);
      addMember('wb-fink-w4', 'Web Fink Kanan 2', 'web', thirdBottomR.x, 0, midTopR.x, midTopR.y);
      addMember('wb-fink-v', 'Web Pengikat Tengah (King Post)', 'web', centerBottom.x, 0, peak.x, peak.y);
    }
  }

  // Hitung total panjang per elemen kuda-kuda (1 unit)
  const lenTopChord = members.filter(m => m.role === 'top').reduce((s, m) => s + m.len, 0);
  const lenBottomChord = members.filter(m => m.role === 'bottom').reduce((s, m) => s + m.len, 0);
  const lenWeb = members.filter(m => m.role === 'web').reduce((s, m) => s + m.len, 0);
  const lenTotalSingleTruss = lenTopChord + lenBottomChord + lenWeb;

  return {
    H,
    rad,
    members,
    lenTopChord,
    lenBottomChord,
    lenWeb,
    lenTotalSingleTruss
  };
}

/** Kebutuhan bahan seluruh atap (`trussGeometry` = hasil roofTrussGeometry). */
export function roofTrussTakeoff({ trussType, coveringType, nokMode, nokType, nokManual, lisplangActive, lisplangMode, lisplangType, lisplangManual, lisplangSisiDepan, lisplangSisiBelakang, lisplangSisiKiri, lisplangSisiKanan, talangActive, talangType, talangLoc, talangManual, L, O, P, S, trussGeometry }) {
  // 1. Jumlah Kuda-Kuda Utama
  const trussCount = countBySpacing(P, S);

  // 2. Panjang Lereng Bidang Atap (Rafter Slope Length)
  const slopeLength = trussType === 'monopitch'
    ? (L + O) / Math.cos(trussGeometry.rad)
    : ((L / 2) + O) / Math.cos(trussGeometry.rad);

  // 3. Kanal C-75.75 Rangka Kuda-Kuda + Bracing Pengaku
  // Bracing longitudinal (ikatan angin & pengaku horizontal) ≈ 4 lajur sepanjang P
  const bracingLength = 4 * P;
  // X-Bracing di bay modul ujung
  const xBraceBayLength = Math.sqrt(Math.pow(S, 2) + Math.pow(slopeLength / 2, 2)) * 4;
  const totalTrussC75Meters = (trussGeometry.lenTotalSingleTruss * trussCount) + bracingLength + xBraceBayLength;
  const c75Batang = ceilQty((totalTrussC75Meters * 1.05) / 6.0);

  // 4. Kebutuhan Reng R-32
  let rengSpacing = 0.385; // default metal pasir
  if (coveringType === 'spandek') rengSpacing = 0.60;
  if (coveringType === 'genteng_beton') rengSpacing = 0.33;
  if (coveringType === 'genteng_keramik') rengSpacing = 0.26;

  const rengLinesPerSlope = ceilQty(slopeLength / rengSpacing) + 1;
  const totalRengLines = trussType === 'monopitch' ? rengLinesPerSlope : rengLinesPerSlope * 2;
  // Panjang atap + overstek gabel samping (2 x 0.6m)
  const effectiveRoofLength = P + 1.2;
  const totalRengMeters = totalRengLines * effectiveRoofLength;
  const rengBatang = ceilQty((totalRengMeters * 1.05) / 6.0);

  // 5. Luas Penutup Atap
  const roofArea = trussType === 'monopitch'
    ? slopeLength * effectiveRoofLength
    : 2 * slopeLength * effectiveRoofLength;

  // 6. Nok / Bubungan Puncak Atap
  let ridgeMeters = 0;
  if (nokMode === 'manual') {
    ridgeMeters = Math.max(0, parseNum(nokManual) || 0);
  } else {
    ridgeMeters = trussType === 'monopitch' ? 0 : effectiveRoofLength;
  }
  const currentNok = NOK_TYPES[nokType] || NOK_TYPES.metal_pasir;
  let nokPieces = 0;
  if (nokType === 'genteng_beton') {
    nokPieces = ceilQty(ridgeMeters * 3.3 * 1.05);
  } else if (nokType === 'genteng_keramik') {
    nokPieces = ceilQty(ridgeMeters * 3.2 * 1.05);
  } else {
    nokPieces = ceilQty((ridgeMeters * 1.05) / currentNok.len);
  }

  // 7. Lisplang GRC / Kayu
  let lisplangMeters = 0;
  const lenDepan = lisplangSisiDepan ? effectiveRoofLength : 0;
  const lenBelakang = trussType === 'monopitch' ? 0 : (lisplangSisiBelakang ? effectiveRoofLength : 0);
  const gableSingle = trussType === 'monopitch' ? slopeLength : 2 * slopeLength;
  const lenKiri = lisplangSisiKiri ? gableSingle : 0;
  const lenKanan = lisplangSisiKanan ? gableSingle : 0;
  const autoLisplangMeters = lenDepan + lenBelakang + lenKiri + lenKanan;

  if (lisplangActive) {
    if (lisplangMode === 'manual') {
      lisplangMeters = Math.max(0, parseNum(lisplangManual) || 0);
    } else {
      lisplangMeters = autoLisplangMeters;
    }
  } else {
    lisplangMeters = 0;
  }

  const currentLisplang = LISPLANG_TYPES[lisplangType] || LISPLANG_TYPES.grc_single;
  let lisplangLembar = 0;
  if (lisplangMeters > 0) {
    if (lisplangType === 'grc_double') {
      lisplangLembar = ceilQty((lisplangMeters * 1.05) / 2.44) * 2;
    } else {
      lisplangLembar = ceilQty((lisplangMeters * 1.05) / currentLisplang.len);
    }
  }

  // 8. Talang Air Hujan / Seng Jurai
  let talangMeters = 0;
  const currentTalang = TALANG_TYPES[talangType] || TALANG_TYPES.pvc_kotak;
  if (talangActive) {
    if (talangLoc === 'manual') {
      talangMeters = Math.max(0, parseNum(talangManual) || 0);
    } else if (talangLoc === 'front_only' || talangLoc === 'back_only') {
      talangMeters = effectiveRoofLength;
    } else {
      // both_eaves
      talangMeters = trussType === 'monopitch' ? effectiveRoofLength : 2 * effectiveRoofLength;
    }
  } else {
    talangMeters = 0;
  }

  const talangBatang = talangMeters > 0 ? ceilQty((talangMeters * 1.05) / currentTalang.len) : 0;
  const talangBracket = talangMeters > 0 ? ceilQty(talangMeters / 0.8) + talangBatang : 0;
  const minCorong = talangLoc === 'both_eaves' && trussType !== 'monopitch' ? 2 : 1;
  const talangCorong = talangMeters > 0 ? Math.max(minCorong, ceilQty(talangMeters / 7)) : 0;
  const numGutterLines = talangLoc === 'both_eaves' && trussType !== 'monopitch' ? 2 : 1;
  const talangSambungan = Math.max(0, talangBatang - numGutterLines);
  const talangTutup = talangMeters > 0 ? numGutterLines * 2 : 0;

  // 9. Sekrup / Baut Fastener SDS Baja Ringan
  const nodesCount = trussGeometry.members.length + 2;
  const screwsTruss = (trussCount * nodesCount * 4) + 32;
  const screwsReng = totalRengLines * trussCount * 2;

  let screwsPerM2Roof = 7;
  if (coveringType === 'spandek') screwsPerM2Roof = 6;
  if (coveringType === 'genteng_beton' || coveringType === 'genteng_keramik') screwsPerM2Roof = 3;
  const screwsRoof = ceilQty(roofArea * screwsPerM2Roof);

  const screwsLisplang = lisplangLembar * 6;
  const screwsTalang = talangBracket * 3;
  const dynaboltRingbalk = trussCount * (trussType === 'monopitch' ? 2 : 4);

  const rawTotalScrews = screwsTruss + screwsReng + screwsRoof + screwsLisplang + screwsTalang;
  const totalScrews = ceilQty(rawTotalScrews * 1.05);
  const sekrupDus = ceilQty(totalScrews / 1000);

  return {
    trussCount,
    totalTrussC75Meters,
    c75Batang,
    slopeLength,
    rengSpacing,
    totalRengLines,
    totalRengMeters,
    rengBatang,
    roofArea,
    effectiveRoofLength,
    // Nok
    ridgeMeters,
    nokPieces,
    nokUnitLabel: currentNok.unit,
    nokTypeName: currentNok.name,
    // Lisplang
    lisplangMeters,
    lisplangLembar,
    lisplangUnitLabel: lisplangType === 'kayu_meranti' || lisplangType === 'metal_zincalume' ? 'batang' : 'lembar',
    lisplangTypeName: currentLisplang.name,
    // Talang
    talangMeters,
    talangBatang,
    talangBracket,
    talangCorong,
    talangSambungan,
    talangTutup,
    talangTypeName: currentTalang.name,
    // Sekrup breakdown
    screwsTruss,
    screwsReng,
    screwsRoof,
    screwsLisplang,
    screwsTalang,
    dynaboltRingbalk,
    totalScrews,
    sekrupDus
  };
}

/** Item RAB sesuai centangan (`materialTakeoff` = hasil roofTrussTakeoff). */
export function roofTrussBoqItems({ trussType, coveringType, hargaNok, hargaLisplang, hargaTalang, sekrupUnit, hargaSekrup, hargaC75, hargaReng, hargaPenutup, sendC75, sendReng, sendCover, sendNok, sendLisplang, sendTalang, sendSekrup, L, materialTakeoff, clusterUnits }) {
  const pC75 = parseNum(hargaC75) || 99700;
  const pReng = parseNum(hargaReng) || 45000;
  const pCover = parseNum(hargaPenutup) || 35000;
  const pNok = parseNum(hargaNok) || 25700;
  const pLisplang = parseNum(hargaLisplang) || 65000;
  const pTalang = parseNum(hargaTalang) || 85000;
  const pSekrup = parseNum(hargaSekrup) || 450;

  const mult = clusterUnits > 1 ? clusterUnits : 1;
  const suffix = mult > 1 ? ` [Total ${mult} Unit Cluster]` : '';
  const itemsToSend = [];

  // 1. Kanal C-75
  if (sendC75 && materialTakeoff.c75Batang > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Kanal C-75.75 Rangka Baja Ringan (Profil ${trussType.toUpperCase()} Bentang ${L}m)${suffix}`,
      satuan: 'Batang',
      jumlah: materialTakeoff.c75Batang * mult,
      harga: pC75,
      source: 'Studio Rangka Kuda-Kuda'
    });
  }

  // 2. Reng R-32
  if (sendReng && materialTakeoff.rengBatang > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Reng Asimetris R-32.45 Baja Ringan (Jarak ${Math.round(materialTakeoff.rengSpacing * 100)}cm)${suffix}`,
      satuan: 'Batang',
      jumlah: materialTakeoff.rengBatang * mult,
      harga: pReng,
      source: 'Studio Rangka Kuda-Kuda'
    });
  }

  // 3. Penutup Atap (Standar Toko: Lembar / Keping)
  if (sendCover && materialTakeoff.roofArea > 0) {
    const isSheet = coveringType === 'metal_pasir' || coveringType === 'spandek';
    const storeUnit = isSheet ? 'Lembar' : 'Keping';
    const storeQty = coveringType === 'metal_pasir'
      ? ceilQty(materialTakeoff.roofArea * 1.62)
      : coveringType === 'spandek'
      ? ceilQty(materialTakeoff.roofArea / 6)
      : coveringType === 'genteng_beton'
      ? ceilQty(materialTakeoff.roofArea * 10.5)
      : ceilQty(materialTakeoff.roofArea * 14.0);

    const storePrice = pCover > 0
      ? (coveringType === 'spandek' ? pCover * 6 : (coveringType === 'metal_pasir' ? Math.round(pCover / 1.62) : Math.round(pCover / (coveringType === 'genteng_beton' ? 10.5 : 14))))
      : pCover;

    itemsToSend.push({
      category: 'atap',
      label: `Penutup Atap ${coveringType.replace('_', ' ').toUpperCase()} (${formatNumber(materialTakeoff.roofArea, 1)} m²)${suffix}`,
      satuan: storeUnit,
      jumlah: storeQty * mult,
      harga: storePrice,
      source: 'Studio Rangka Kuda-Kuda'
    });
  }

  // 4. Nok / Bubungan (Standar Toko: Keping / Batang)
  if (sendNok && materialTakeoff.ridgeMeters > 0) {
    const nokUnitToko = materialTakeoff.nokUnitLabel === 'batang' ? 'Batang' : 'Keping';
    itemsToSend.push({
      category: 'atap',
      label: `Bubungan / Nok Atap: ${materialTakeoff.nokTypeName} (${formatNumber(materialTakeoff.ridgeMeters, 1)} m')${suffix}`,
      satuan: nokUnitToko,
      jumlah: materialTakeoff.nokPieces * mult,
      harga: pNok,
      source: 'Studio Rangka Kuda-Kuda'
    });
  }

  // 5. Lisplang GRC / Kayu
  if (sendLisplang && materialTakeoff.lisplangMeters > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Lisplang Atap: ${materialTakeoff.lisplangTypeName} (${formatNumber(materialTakeoff.lisplangMeters, 1)} m' ≈ ${materialTakeoff.lisplangLembar} ${materialTakeoff.lisplangUnitLabel})${suffix}`,
      satuan: materialTakeoff.lisplangUnitLabel === 'lembar' ? 'Lembar' : 'Batang',
      jumlah: materialTakeoff.lisplangLembar * mult,
      harga: pLisplang,
      source: 'Studio Rangka Kuda-Kuda'
    });
  }

  // 6. Talang Air Hujan / Seng Jurai
  if (sendTalang && materialTakeoff.talangMeters > 0) {
    itemsToSend.push({
      category: 'atap',
      label: `Talang Air Hujan: ${materialTakeoff.talangTypeName} incl. ${materialTakeoff.talangBracket} Bracket & ${materialTakeoff.talangCorong} Corong Pipa Turun (${formatNumber(materialTakeoff.talangMeters, 1)} m')${suffix}`,
      satuan: 'Batang',
      jumlah: materialTakeoff.talangBatang * mult,
      harga: pTalang,
      source: 'Studio Rangka Kuda-Kuda'
    });
  }

  // 7. Sekrup / Baut SDS Baja Ringan
  if (sendSekrup && materialTakeoff.totalScrews > 0) {
    const isDus = sekrupUnit === 'dus';
    const screwQty = isDus ? materialTakeoff.sekrupDus * mult : materialTakeoff.totalScrews * mult;
    const screwPrice = isDus ? (pSekrup * 1000) : pSekrup;

    itemsToSend.push({
      category: 'atap',
      label: `Baut Sekrup SDS (Self-Drilling Screw) Baja Ringan & Roofing Hex Head${suffix}`,
      satuan: isDus ? 'Dus' : 'Buah',
      jumlah: screwQty,
      harga: screwPrice,
      source: 'Studio Rangka Kuda-Kuda'
    });
  }

  return itemsToSend;
}
