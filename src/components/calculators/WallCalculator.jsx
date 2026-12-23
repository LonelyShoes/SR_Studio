import React, { useState, useMemo } from 'react';
import { useBoQ } from '../../context/BoQContext';
import { WALL_DEFAULTS } from '../../data/calculatorConstants';
import { wallBoqItems, wallEffectiveArea, wallMaterials, wallRuasArea, wallSacks } from '../../utils/calc/wall';
import { formatNumber, parseNum } from '../../utils/formatters';
import { ClusterMultiplierBar } from '../common/ClusterMultiplierBar';
import { usePersistentState } from '../../hooks/usePersistentCalculatorState';
import {
  Send,
  Settings2,
  RotateCcw,
  ChevronDown,
  Layers,
  Paintbrush,
} from 'lucide-react';
import { ceilQty } from '../../utils/calc/rounding';
import { clusterNote, wallWork } from '../../utils/calc/workItems';
import { CalcResultBar } from '../common/CalcResultBar';
import { useCalcPrice } from '../../hooks/useCalcPrice';
import { useProjectCatalog } from '../../hooks/useProjectCatalog';
import { useWorkItems } from '../../hooks/useWorkItems';
import { WorkItemsPanel } from './WorkItemsPanel';
import { CalcHeader } from './CalcHeader';
import { WallRuasInput } from './WallRuasInput';
import { WallPlanEditor } from './mep/WallPlanEditor';
import { normalizeLayout } from '../../utils/calc/mepLayout';
import { wallResult } from '../../utils/calc/planWalls';

export function WallCalculator() {
  const {
    queueCalculatedItems,
    showToast,
    clusterUnits,
    updateClusterUnits,
    clusterTypology,
    clusterRowUnits
  } = useBoQ();
  const harga = useProjectCatalog();

  const [luas, setLuas] = usePersistentState('sr_calc_wall_luas', '');
  const [luasPartyWall, setLuasPartyWall] = usePersistentState('sr_calc_wall_luas_party', '');
  const [jenisBata, setJenisBata] = usePersistentState('sr_calc_wall_jenis_bata', 'merah'); // 'merah' | 'ringan'
  const [koef, setKoef] = usePersistentState('sr_calc_wall_koef', { ...WALL_DEFAULTS });
  const [showSettings, setShowSettings] = useState(false);
  const [clusterApplyMode, setClusterApplyMode] = usePersistentState('sr_calc_wall_cluster_mode', 'multiplied');

  // Checkbox selection for BoQ dispatch
  const [sendBataPcs, setSendBataPcs] = usePersistentState('sr_calc_wall_send_bata_pcs', true);
  const [sendBataVol, setSendBataVol] = usePersistentState('sr_calc_wall_send_bata_vol', false);
  const [sendMortarBata, setSendMortarBata] = usePersistentState('sr_calc_wall_send_mortar_kg', false);
  const [sendMortarBataSak, setSendMortarBataSak] = usePersistentState('sr_calc_wall_send_mortar_sak', false);

  // 1 Sisi vs 2 Sisi Semen options
  const [sendSemen1Kg, setSendSemen1Kg] = usePersistentState('sr_calc_wall_send_semen1_kg', false);
  const [sendSemen1Sak, setSendSemen1Sak] = usePersistentState('sr_calc_wall_send_semen1_sak', false);
  const [sendSemen2Kg, setSendSemen2Kg] = usePersistentState('sr_calc_wall_send_semen2_kg', false);
  const [sendSemen2Sak, setSendSemen2Sak] = usePersistentState('sr_calc_wall_send_semen2_sak', true);

  // 1 Sisi vs 2 Sisi Pasir options
  const [sendPasir1, setSendPasir1] = usePersistentState('sr_calc_wall_send_pasir1', false);
  const [sendPasir2, setSendPasir2] = usePersistentState('sr_calc_wall_send_pasir2', true);

  // 1 Sisi vs 2 Sisi Cat options
  const [sendCat1Liter, setSendCat1Liter] = usePersistentState('sr_calc_wall_send_cat1_liter', false);
  const [sendCat1Kg, setSendCat1Kg] = usePersistentState('sr_calc_wall_send_cat1_kg', false);
  const [sendCat2Liter, setSendCat2Liter] = usePersistentState('sr_calc_wall_send_cat2_liter', false);
  const [sendCat2Kg, setSendCat2Kg] = usePersistentState('sr_calc_wall_send_cat2_kg', false);
  const [sendCatPail, setSendCatPail] = usePersistentState('sr_calc_wall_send_cat_pail', true);
  const [sendCatGalon, setSendCatGalon] = usePersistentState('sr_calc_wall_send_cat_galon', false);

  // Harga satuan (Rp): mengikuti daftar harga proyek sampai diketik sendiri. Bila satu isian melayani dua satuan
  // sekaligus (mis. buah & m³), harga daftar tidak dipakai dan tiap satuan memakai harga cadangannya.
  const bataFactor = sendBataVol ? (jenisBata === 'merah' ? 1 / (0.05 * 0.11 * 0.22) : 1 / (0.6 * 0.2 * 0.1)) : 1;
  const bataResource = sendBataVol && sendBataPcs ? null : [jenisBata === 'merah' ? 'M.59' : 'M.63', 'buah', bataFactor];
  const catPacks = [sendCatPail && 20, sendCatGalon && 5, (sendCat1Liter || sendCat1Kg || sendCat2Liter || sendCat2Kg) && 1.3].filter(Boolean);
  const catResource = catPacks.length > 1 ? null : ['M.74', 'kg', catPacks[0] || 1.3];
  const [hargaBata, setHargaBata] = useCalcPrice('sr_calc_wall_harga_bata', harga.catalog, bataResource);
  const [hargaMortarSak, setHargaMortarSak] = useCalcPrice('sr_calc_wall_harga_mortar_sak', harga.catalog, ['M.120', 'kg', 40]);
  const [hargaSemenSak, setHargaSemenSak] = useCalcPrice('sr_calc_wall_harga_semen_sak', harga.catalog, ['M.52', 'sak']);
  const [hargaPasirM3, setHargaPasirM3] = useCalcPrice('sr_calc_wall_harga_pasir_m3', harga.catalog, ['M.47', 'm3']);
  const [hargaCatLiter, setHargaCatLiter] = useCalcPrice('sr_calc_wall_harga_cat', harga.catalog, catResource);

  // Luas per unit: diketik langsung, dari ukuran ruas dikurangi bukaan, atau dari denah (bersama Kalkulator MEP).
  const [denah, setDenah] = usePersistentState('sr_calc_mep_layout', null);
  const luasDenah = useMemo(() => wallResult(normalizeLayout(denah)), [denah]);
  const [pilihanCara, setCaraLuas] = usePersistentState('sr_calc_wall_cara_luas', ''); // 'langsung' | 'ukuran' | 'denah'
  const caraLuas = pilihanCara || (luasDenah.length > 0 && !luas ? 'denah' : 'langsung');
  const [ruas, setRuas] = usePersistentState('sr_calc_wall_ruas', []);
  const [potongKusen, setPotongKusen] = usePersistentState('sr_calc_wall_potong_kusen', false);
  const [bukaanLain, setBukaanLain] = usePersistentState('sr_calc_wall_bukaan_lain', '');
  const [openings] = usePersistentState('sr_calc_dw_openings', null);
  const ukuran = wallRuasArea({ ruas, openings: potongKusen ? openings : null, bukaanLain, clusterUnits: clusterApplyMode === 'multiplied' ? clusterUnits : 1 });
  const luasUnit = caraLuas === 'denah' ? luasDenah.net : caraLuas === 'ukuran' ? ukuran.bersih : luas;

  // Luas efektif cluster & dinding bersama (utils/calc/wall.js, teruji)
  const { effectiveMultiplier, baseLuas, rowN, sharedWallRatio, luasVal, luasHematBata } = wallEffectiveArea({
    luas: luasUnit,
    luasPartyWall,
    clusterUnits,
    clusterApplyMode,
    clusterTypology,
    clusterRowUnits,
  });

  // Perhitungan bahan (utils/calc/wall.js, teruji)
  const calc = useMemo(() => wallMaterials(luasVal, jenisBata, koef), [luasVal, jenisBata, koef]);

  const sak = (kg) => wallSacks(kg, koef.sakKg);

  const handleResetKoef = () => {
    setKoef({ ...WALL_DEFAULTS });
  };

  // Bahan yang dikirim ke BoQ; bilah hasil menampilkan daftar yang sama.
  const buildBahan = () => (luasVal <= 0 ? [] : wallBoqItems({
    calc,
    jenisBata,
    koef,
    effectiveMultiplier,
    clusterTypology,
    prices: { hargaBata, hargaMortarSak, hargaSemenSak, hargaPasirM3, hargaCatLiter },
    send: { sendBataPcs, sendBataVol, sendMortarBata, sendMortarBataSak, sendSemen1Kg, sendSemen1Sak, sendSemen2Kg, sendSemen2Sak, sendPasir1, sendPasir2, sendCat1Liter, sendCat1Kg, sendCat2Liter, sendCat2Kg, sendCatPail, sendCatGalon },
  }));

  const [sisi, setSisi] = usePersistentState('sr_calc_wall_sisi', '2'); // plester, aci & cat 1 atau 2 sisi
  const kerja = useWorkItems({ specs: luasVal > 0 ? wallWork({ luasVal, jenisBata, sisi, note: clusterNote(effectiveMultiplier) }) : [], bahan: buildBahan(), price: harga });
  const buildItems = () => kerja.items;

  const handleSendToBoQ = () => {
    if (luasVal <= 0) {
      showToast("Isi luas, ukuran, atau denah dinding (> 0 m²) terlebih dahulu sebelum mengirim ke BoQ.", "warning");
      return;
    }

    const itemsToSend = buildItems();

    if (itemsToSend.length === 0) {
      showToast("Centang minimal satu bahan dinding dengan volume > 0 untuk dikirim.", "warning");
      return;
    }

    queueCalculatedItems(itemsToSend, () => {
      setLuas('');
      setRuas([]);
    });
  };

  return (
    <div className="space-y-6 pb-28 max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6">

      <CalcHeader
        icon={Layers}
        title="Kalkulator Material Dinding & Plesteran"
        description="Kebutuhan semen spesi, pasir pasang, bata merah/hebel, mortar instan, plesteran, acian, dan cat tembok (1 sisi & 2 sisi)."
      />

      {/* REUSABLE CLUSTER MULTIPLIER TOOLBAR */}
      <ClusterMultiplierBar
        multiplier={clusterUnits}
        onChange={updateClusterUnits}
        applyMode={clusterApplyMode}
        onToggleApplyMode={setClusterApplyMode}
        unitLabel="Unit Dinding / Kavling"
      />

      {/* 01. INPUT LUAS & PILIH JENIS BATA */}
      <div className="rounded-3xl bg-white border border-paper-300 p-5 sm:p-6 shadow-sm mb-6">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="w-6 h-6 shrink-0 rounded-md bg-paper-900 text-white font-mono text-xs font-bold flex items-center justify-center">01</span>
          <h2 className="font-heading text-base font-bold uppercase tracking-wide text-paper-900">
            Input Luas & Pasangan Bata
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
          {/* Luas Dinding */}
          <div>
            <div className="mb-3 inline-flex p-1 rounded-xl bg-paper-100 border border-paper-300" role="group" aria-label="Cara mengisi luas dinding">
              {[['denah', 'Denah atau CAD'], ['langsung', 'Ketik luas'], ['ukuran', 'Panjang × tinggi']].map(([id, label]) => (
                <button key={id} type="button" aria-pressed={caraLuas === id} onClick={() => setCaraLuas(id)} className={`px-3 py-2 rounded-lg text-xs font-bold ${caraLuas === id ? 'bg-slate-900 text-white' : 'text-paper-700 hover:text-paper-950'}`}>
                  {label}
                </button>
              ))}
            </div>
            {caraLuas === 'denah' ? (
              <p className="text-xs text-paper-700">Luas bersih dari denah di bawah: <b className="font-mono text-base text-paper-900">{formatNumber(luasDenah.net, 2)} m²</b>{effectiveMultiplier > 1 && ' per unit'}</p>
            ) : caraLuas === 'ukuran' ? (
              <WallRuasInput
                ruas={ruas}
                onChange={setRuas}
                ukuran={ukuran}
                openings={openings}
                potongKusen={potongKusen}
                onPotongKusen={setPotongKusen}
                bukaanLain={bukaanLain}
                onBukaanLain={setBukaanLain}
              />
            ) : (
              <>
            <label htmlFor="wall-luas" className="block text-xs font-semibold text-paper-600 uppercase font-mono mb-1.5">
              Luas Bidang Dinding
            </label>
            <div className="relative max-w-xs">
              <input
                id="wall-luas"
                type="number"
                step="0.01"
                min="0"
                value={luas}
                onChange={e => setLuas(e.target.value)}
                placeholder="mis. 45"
                className="w-full p-3 text-lg font-mono font-bold rounded-xl border border-paper-300 focus:outline-none focus:ring-2 focus:ring-terracotta-500 bg-paper-50 focus:bg-white text-paper-900"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-mono font-bold text-paper-500">m²</span>
            </div>
              </>
            )}
          </div>

          {/* Segmented Jenis Bata */}
          <div>
            <label className="block text-xs font-semibold text-paper-600 uppercase font-mono mb-1.5">
              Pilih Material Pasangan
            </label>
            <div className="inline-flex p-1 rounded-xl bg-paper-100 border border-paper-300">
              <button
                type="button"
                onClick={() => setJenisBata('merah')}
                className={`px-4 py-2 rounded-lg text-xs font-display font-bold transition-all ${
                  jenisBata === 'merah'
                    ? 'bg-terracotta-600 text-white shadow-sm'
                    : 'text-paper-700 hover:text-paper-900'
                }`}
              >
                🧱 Bata Merah (5×11×22)
              </button>
              <button
                type="button"
                onClick={() => setJenisBata('ringan')}
                className={`px-4 py-2 rounded-lg text-xs font-display font-bold transition-all ${
                  jenisBata === 'ringan'
                    ? 'bg-slate-700 text-white shadow-sm'
                    : 'text-paper-700 hover:text-paper-900'
                }`}
              >
                🏢 Bata Ringan / Hebel (10cm)
              </button>
            </div>
          </div>
        </div>

        {caraLuas === 'denah' && (
          <div className="mt-5">
            <WallPlanEditor value={denah} onChange={setDenah} units={effectiveMultiplier} />
          </div>
        )}

        {/* Sub-panel Dinding Bersama / Shared Wall */}
        {clusterTypology === 'shared' && effectiveMultiplier > 1 && (
          <div className="mt-5 p-4 rounded-2xl bg-emerald-50/80 border border-emerald-300/80 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-5 h-5 shrink-0 rounded-full bg-emerald-700 text-white text-xs font-bold flex items-center justify-center">🤝</span>
                <span className="text-xs font-heading font-bold text-emerald-950 uppercase tracking-wide">
                  Parameter Dinding Pembatas Bersama (Shared / Party Wall)
                </span>
              </div>
              <span className="text-xs font-mono text-emerald-800 font-bold">
                Deret: {rowN} Unit / Blok · Rasio Batas: {formatNumber(sharedWallRatio * 100, 1)}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-6">
                <label className="block text-xs font-semibold text-emerald-900 font-mono mb-1">
                  Luas Dinding Pembatas Samping per Unit (m²)
                </label>
                <div className="relative max-w-xs">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={luasPartyWall}
                    onChange={e => setLuasPartyWall(e.target.value)}
                    placeholder="mis. 40 (dinding batas kiri & kanan)"
                    className="w-full p-2.5 text-sm font-mono font-bold rounded-xl border border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white text-emerald-950"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-emerald-600">m²/unit</span>
                </div>
                <p className="text-xs text-emerald-700 mt-1 leading-snug">
                  Dinding batas antar-unit hanya dibangun 1 bidang di as kavling (bukan rangkap 2 dinding).
                </p>
              </div>

              <div className="sm:col-span-6 bg-white/90 p-3 rounded-xl border border-emerald-200 shadow-xs space-y-1 text-xs">
                <div className="flex justify-between font-mono text-paper-600 text-xs">
                  <span>Total Bata Dinding Ganda:</span>
                  <span className="font-bold">{(baseLuas * effectiveMultiplier).toFixed(1)} m²</span>
                </div>
                <div className="flex justify-between font-mono text-emerald-800 font-bold">
                  <span>Total Bata Dinding Bersama:</span>
                  <span className="text-emerald-700 font-bold">{luasVal.toFixed(1)} m²</span>
                </div>
                {luasHematBata > 0 && (
                  <div className="flex justify-between font-mono text-emerald-700 font-bold pt-1 border-t border-emerald-100 text-xs">
                    <span>🎉 Penghematan Pasangan Bata:</span>
                    <span className="bg-emerald-100 text-emerald-900 px-1.5 py-0.5 rounded font-black">
                      - {luasHematBata.toFixed(1)} m² ({formatNumber((luasHematBata / (baseLuas * effectiveMultiplier)) * 100, 0)}%)
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Live SVG Brick Pattern Visualizer */}
        <div className="mt-5 pt-4 border-t border-paper-200">
          <div className="flex items-center justify-between text-xs font-mono text-paper-600 mb-2">
            <span className="font-semibold uppercase tracking-wider">Pratinjau Pola Pasangan:</span>
            <span>{jenisBata === 'merah' ? 'Ukuran Standar 5×11×22 cm' : 'Ukuran Standar 60×20×10 cm'}</span>
          </div>

          <div className="h-16 rounded-xl overflow-hidden border border-paper-300 bg-paper-200">
            <svg width="100%" height="100%" preserveAspectRatio="none">
              <pattern
                id="brick-pattern"
                width={jenisBata === 'merah' ? "48" : "96"}
                height={jenisBata === 'merah' ? "20" : "32"}
                patternUnits="userSpaceOnUse"
              >
                {/* Row 1 */}
                <rect
                  x="1" y="1"
                  width={jenisBata === 'merah' ? "46" : "94"}
                  height={jenisBata === 'merah' ? "8" : "14"}
                  rx="1"
                  fill={jenisBata === 'merah' ? "#B5451B" : "#64748B"}
                />
                {/* Row 2 (offset) */}
                <rect
                  x={jenisBata === 'merah' ? "-22" : "-46"}
                  y={jenisBata === 'merah' ? "11" : "17"}
                  width={jenisBata === 'merah' ? "46" : "94"}
                  height={jenisBata === 'merah' ? "8" : "14"}
                  rx="1"
                  fill={jenisBata === 'merah' ? "#9A3B18" : "#566477"}
                />
                <rect
                  x={jenisBata === 'merah' ? "26" : "50"}
                  y={jenisBata === 'merah' ? "11" : "17"}
                  width={jenisBata === 'merah' ? "46" : "94"}
                  height={jenisBata === 'merah' ? "8" : "14"}
                  rx="1"
                  fill={jenisBata === 'merah' ? "#9A3B18" : "#566477"}
                />
              </pattern>
              <rect width="100%" height="100%" fill="url(#brick-pattern)" />
            </svg>
          </div>
        </div>
      </div>

      {/* 02. STATS PASANGAN BATA & SPESI */}
      <div className="rounded-3xl bg-white border border-paper-300 p-5 sm:p-6 shadow-sm mb-6">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="w-6 h-6 shrink-0 rounded-md bg-paper-900 text-white font-mono text-xs font-bold flex items-center justify-center">02</span>
          <h2 className="font-heading text-base font-bold uppercase tracking-wide text-paper-900">
            {jenisBata === 'merah' ? 'Bata Merah & Spesi Pasangan' : 'Bata Ringan & Mortar Perekat'}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {jenisBata === 'merah' ? (
            <>
              <div className="p-4 rounded-xl bg-terracotta-50 border border-terracotta-300 text-terracotta-950">
                <span className="text-xs font-mono uppercase font-bold text-terracotta-700">Jumlah Bata Merah</span>
                <span className="font-heading text-2xl font-bold block my-1 text-terracotta-900">
                  {luasVal > 0 ? formatNumber(ceilQty(calc.bataMerahJumlah)) : '–'} <span className="text-sm font-sans font-medium text-terracotta-700">buah</span>
                </span>
                <span className="text-xs text-terracotta-700 font-mono">Ukuran 5×11×22 cm (70 bh/m²)</span>
              </div>

              <div className="p-4 rounded-xl bg-paper-900 text-white">
                <span className="text-xs font-mono uppercase font-bold text-paper-300">Semen Spesi Pasangan</span>
                <span className="font-heading text-2xl font-bold block my-1">
                  {luasVal > 0 ? formatNumber(calc.semenSpesi) : '–'} <span className="text-sm font-sans font-medium text-paper-300">kg</span>
                </span>
                <span className="text-xs text-paper-300 font-mono">≈ {sak(calc.semenSpesi)} sak @ 40 kg</span>
              </div>

              <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950">
                <span className="text-xs font-mono uppercase font-bold text-amber-700">Pasir Spesi Pasangan</span>
                <span className="font-heading text-2xl font-bold block my-1 text-amber-900">
                  {luasVal > 0 ? formatNumber(calc.pasirSpesi, 3) : '–'} <span className="text-sm font-sans font-medium text-amber-700">m³</span>
                </span>
                <span className="text-xs text-amber-700 font-mono">Campuran 1PC : 4PP</span>
              </div>
            </>
          ) : (
            <>
              <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-900">
                <span className="text-xs font-mono uppercase font-bold text-slate-600">Volume Bata Ringan</span>
                <span className="font-heading text-2xl font-bold block my-1 text-slate-900">
                  {luasVal > 0 ? formatNumber(calc.bataRinganVolume, 3) : '–'} <span className="text-sm font-sans font-medium text-slate-600">m³</span>
                </span>
                <span className="text-xs text-slate-500 font-mono">Asumsi tebal 10 cm</span>
              </div>

              <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 text-slate-900">
                <span className="text-xs font-mono uppercase font-bold text-slate-600">Jumlah Bata Ringan</span>
                <span className="font-heading text-2xl font-bold block my-1 text-slate-900">
                  {luasVal > 0 ? formatNumber(ceilQty(calc.bataRinganJumlah)) : '–'} <span className="text-sm font-sans font-medium text-slate-600">buah</span>
                </span>
                <span className="text-xs text-slate-500 font-mono">Ukuran 60×20×10 cm</span>
              </div>

              <div className="p-4 rounded-xl bg-paper-900 text-white">
                <span className="text-xs font-mono uppercase font-bold text-paper-300">Mortar Instan Perekat</span>
                <span className="font-heading text-2xl font-bold block my-1">
                  {luasVal > 0 ? formatNumber(calc.mortarInstan) : '–'} <span className="text-sm font-sans font-medium text-paper-300">kg</span>
                </span>
                <span className="text-xs text-paper-300 font-mono">≈ {sak(calc.mortarInstan)} sak @ 40 kg</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 03. PLESTERAN, ACIAN, & CAT */}
      <div className="rounded-3xl bg-white border border-paper-300 p-5 sm:p-6 shadow-sm mb-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <span className="w-6 h-6 shrink-0 rounded-md bg-paper-900 text-white font-mono text-xs font-bold flex items-center justify-center">03</span>
          <h2 className="font-heading text-base font-bold uppercase tracking-wide text-paper-900">
            Plesteran, Acian, dan Pengecatan (1 Sisi & 2 Sisi)
          </h2>
        </div>

        {/* Plesteran */}
        <div className="p-4 rounded-xl bg-paper-50 border border-paper-200">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-mono font-bold uppercase text-paper-800 tracking-wider">
              Plesteran Dinding (1PC : 5PP, Tebal 15 mm)
            </span>
          </div>
          <table className="w-full text-left text-xs font-mono border-collapse">
            <thead>
              <tr className="border-b border-paper-300 text-paper-500 text-xs">
                <th className="py-1.5 font-sans">Komponen</th>
                <th className="py-1.5 text-right">1 Sisi</th>
                <th className="py-1.5 text-right font-bold text-blueprint-800">2 Sisi (Luar & Dalam)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-paper-200">
              <tr>
                <td className="py-2 font-sans font-semibold text-paper-900">Semen Plester</td>
                <td className="py-2 text-right">{luasVal > 0 ? formatNumber(calc.semenPlester1) + ' kg' : '–'}</td>
                <td className="py-2 text-right font-bold text-blueprint-800">{luasVal > 0 ? formatNumber(calc.semenPlester2) + ' kg' : '–'}</td>
              </tr>
              <tr>
                <td className="py-2 font-sans font-semibold text-paper-900">Pasir Plester</td>
                <td className="py-2 text-right">{luasVal > 0 ? formatNumber(calc.pasirPlester1, 3) + ' m³' : '–'}</td>
                <td className="py-2 text-right font-bold text-blueprint-800">{luasVal > 0 ? formatNumber(calc.pasirPlester2, 3) + ' m³' : '–'}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Acian & Cat Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

          {/* Acian */}
          <div className="p-4 rounded-xl bg-paper-50 border border-paper-200">
            <span className="text-xs font-mono font-bold uppercase text-paper-800 tracking-wider block mb-2">
              Acian Semen
            </span>
            <table className="w-full text-left text-xs font-mono border-collapse">
              <thead>
                <tr className="border-b border-paper-300 text-paper-500 text-xs">
                  <th className="py-1.5 font-sans">Komponen</th>
                  <th className="py-1.5 text-right">1 Sisi</th>
                  <th className="py-1.5 text-right font-bold text-blueprint-800">2 Sisi</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-2 font-sans font-semibold text-paper-900">Semen Acian</td>
                  <td className="py-2 text-right">{luasVal > 0 ? formatNumber(calc.semenAcian1) + ' kg' : '–'}</td>
                  <td className="py-2 text-right font-bold text-blueprint-800">{luasVal > 0 ? formatNumber(calc.semenAcian2) + ' kg' : '–'}</td>
                </tr>
              </tbody>
            </table>
            <p className="text-xs text-paper-500 font-sans mt-2">
              Acian murni hanya semen dan air tanpa pasir.
            </p>
          </div>

          {/* Cat Tembok */}
          <div className="p-4 rounded-xl bg-paper-50 border border-paper-200">
            <span className="text-xs font-mono font-bold uppercase text-paper-800 tracking-wider block mb-2 flex items-center gap-1.5">
              <Paintbrush className="w-3.5 h-3.5 text-terracotta-600" /> Cat Tembok (2 Lapis)
            </span>
            <table className="w-full text-left text-xs font-mono border-collapse">
              <thead>
                <tr className="border-b border-paper-300 text-paper-500 text-xs">
                  <th className="py-1.5 font-sans">Kebutuhan</th>
                  <th className="py-1.5 text-right">1 Sisi</th>
                  <th className="py-1.5 text-right font-bold text-terracotta-800">2 Sisi</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="py-2 font-sans font-semibold text-paper-900">Volume Cat</td>
                  <td className="py-2 text-right">{luasVal > 0 ? formatNumber(calc.catLiter1) + ' L' : '–'}</td>
                  <td className="py-2 text-right font-bold text-terracotta-800">{luasVal > 0 ? formatNumber(calc.catLiter2) + ' L' : '–'}</td>
                </tr>
                <tr>
                  <td className="py-1 text-paper-500 font-sans">Berat Setara</td>
                  <td className="py-1 text-right text-paper-600">{luasVal > 0 ? '≈ ' + formatNumber(calc.catKg1) + ' kg' : '–'}</td>
                  <td className="py-1 text-right text-paper-600">{luasVal > 0 ? '≈ ' + formatNumber(calc.catKg2) + ' kg' : '–'}</td>
                </tr>
              </tbody>
            </table>
          </div>

        </div>

        {/* Ringkasan Total Semen & Pasir */}
        <div className="pt-4 border-t border-paper-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-blueprint-900 text-white">
            <span className="text-xs font-mono uppercase tracking-widest text-blueprint-300 font-bold block mb-1">
              Total Semen (Spesi + Plester + Acian)
            </span>
            <div className="flex items-baseline justify-between mt-2">
              <div>
                <span className="text-xs text-blueprint-300 block font-mono">1 Sisi:</span>
                <span className="font-mono text-base font-bold">{luasVal > 0 ? formatNumber(calc.totalSemen1) + ' kg' : '–'}</span>
                <span className="text-xs text-blueprint-300 font-mono block">({sak(calc.totalSemen1)} sak)</span>
              </div>
              <div className="text-right border-l border-blueprint-700 pl-4">
                <span className="text-xs text-amber-300 block font-mono font-bold">2 Sisi:</span>
                <span className="font-mono text-xl font-bold text-white">{luasVal > 0 ? formatNumber(calc.totalSemen2) + ' kg' : '–'}</span>
                <span className="text-xs text-amber-300 font-mono font-semibold block">({sak(calc.totalSemen2)} sak)</span>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950">
            <span className="text-xs font-mono uppercase tracking-widest text-amber-800 font-bold block mb-1">
              Total Pasir (Spesi + Plester)
            </span>
            <div className="flex items-baseline justify-between mt-2">
              <div>
                <span className="text-xs text-amber-700 block font-mono">1 Sisi:</span>
                <span className="font-mono text-base font-bold text-amber-950">{luasVal > 0 ? formatNumber(calc.totalPasir1, 3) + ' m³' : '–'}</span>
              </div>
              <div className="text-right border-l border-amber-300 pl-4">
                <span className="text-xs text-amber-800 block font-mono font-bold">2 Sisi:</span>
                <span className="font-mono text-xl font-bold text-amber-950">{luasVal > 0 ? formatNumber(calc.totalPasir2, 3) + ' m³' : '–'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 04. HARGA SATUAN BAHAN */}
      <div className="rounded-3xl bg-white border border-paper-300 p-5 sm:p-6 shadow-sm mb-6">
        <div className="flex items-center gap-2.5 mb-2">
          <span className="w-6 h-6 shrink-0 rounded-md bg-emerald-700 text-white font-mono text-xs font-bold flex items-center justify-center">04</span>
          <h2 className="font-heading text-base font-bold uppercase tracking-wide text-paper-900 flex items-center gap-2">
            <span>Harga Satuan Bahan</span>
            <span className="text-xs font-mono font-normal lowercase bg-paper-100 text-paper-600 px-2 py-0.5 rounded border border-paper-300">
              opsional
            </span>
          </h2>
        </div>
        <p className="text-xs text-paper-600 mb-4 ml-8.5">
          Isi harga satuan bahan di bawah ini jika ingin langsung menghitung nilai anggaran dan diteruskan ke BoQ.
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono">
          <div>
            <label className="block text-xs font-semibold text-paper-600 uppercase mb-1">
              {sendBataVol
                ? (jenisBata === 'merah' ? 'Bata Merah (Rp/m³)' : 'Bata Ringan (Rp/m³)')
                : (jenisBata === 'merah' ? 'Bata Merah (Rp/Buah)' : 'Bata Ringan (Rp/Buah)')}
            </label>
            <input
              type="number"
              min="0"
              value={hargaBata}
              onChange={e => setHargaBata(e.target.value)}
              placeholder={sendBataVol
                ? (jenisBata === 'merah' ? "mis. 650000" : "mis. 750000")
                : (jenisBata === 'merah' ? "mis. 950" : "mis. 10500")}
              className="w-full p-2 rounded-xl border border-paper-300 bg-paper-50 focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          {jenisBata === 'ringan' && (
            <div>
              <label className="block text-xs font-semibold text-paper-600 uppercase mb-1">Mortar (Rp/sak 40kg)</label>
              <input
                type="number"
                min="0"
                value={hargaMortarSak}
                onChange={e => setHargaMortarSak(e.target.value)}
                placeholder="mis. 85000"
                className="w-full p-2 rounded-xl border border-paper-300 bg-paper-50 focus:bg-white focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-paper-600 uppercase mb-1">Semen (Rp/sak 40kg)</label>
            <input
              type="number"
              min="0"
              value={hargaSemenSak}
              onChange={e => setHargaSemenSak(e.target.value)}
              placeholder="mis. 65000"
              className="w-full p-2 rounded-xl border border-paper-300 bg-paper-50 focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-paper-600 uppercase mb-1">Pasir Pasang (Rp/m³)</label>
            <input
              type="number"
              min="0"
              value={hargaPasirM3}
              onChange={e => setHargaPasirM3(e.target.value)}
              placeholder="mis. 380000"
              className="w-full p-2 rounded-xl border border-paper-300 bg-paper-50 focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-paper-600 uppercase mb-1">
              {sendCatPail ? 'Cat Tembok (Rp/Pail @20kg)' : (sendCatGalon ? 'Cat Tembok (Rp/Galon @5kg)' : 'Cat Tembok (Rp/L)')}
            </label>
            <input
              type="number"
              min="0"
              value={hargaCatLiter}
              onChange={e => setHargaCatLiter(e.target.value)}
              placeholder={sendCatPail ? 'mis. 650000' : (sendCatGalon ? 'mis. 175000' : 'mis. 45000')}
              className="w-full p-2 rounded-xl border border-paper-300 bg-paper-50 focus:bg-white focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>
      </div>

      {/* 05. PENGATURAN KOEFISIEN (SNI STANDAR) */}
      <div className="rounded-3xl bg-white border border-paper-300 shadow-sm mb-6 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowSettings(prev => !prev)}
          className="w-full p-4 text-left flex items-center justify-between bg-paper-50 hover:bg-paper-100 transition-colors"
        >
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-paper-700" />
            <span className="text-xs font-heading font-bold uppercase tracking-wider text-paper-800">
              Pengaturan Koefisien Analisa (SNI Standar)
            </span>
          </div>
          <div className={`transition-transform duration-200 ${showSettings ? 'rotate-180' : ''}`}>
            <ChevronDown className="w-4 h-4 text-paper-600" />
          </div>
        </button>

        {showSettings && (
          <div className="p-5 border-t border-paper-200 space-y-4 animate-fadeIn">
            <p className="text-xs text-paper-600 leading-relaxed">
              Nilai di bawah ini adalah koefisien standar per m² (SNI 2837:2008 untuk plesteran/acian, SNI 6897:2008 untuk pasangan bata merah, dan data AHSP teknis). Anda dapat menyesuaikan bila memiliki spesifikasi khusus.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-xs font-mono uppercase text-paper-600 mb-1">Jumlah Bata Merah (bh/m²)</label>
                <input
                  type="number"
                  value={koef.bataMerahJumlah}
                  onChange={e => setKoef(prev => ({ ...prev, bataMerahJumlah: parseNum(e.target.value) }))}
                  className="w-full p-2 font-mono rounded-lg border border-paper-300"
                />
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-paper-600 mb-1">Semen Spesi Bata (kg/m²)</label>
                <input
                  type="number"
                  value={koef.bataMerahSemenSpesi}
                  onChange={e => setKoef(prev => ({ ...prev, bataMerahSemenSpesi: parseNum(e.target.value) }))}
                  className="w-full p-2 font-mono rounded-lg border border-paper-300"
                />
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-paper-600 mb-1">Pasir Spesi Bata (m³/m²)</label>
                <input
                  type="number"
                  value={koef.bataMerahPasirSpesi}
                  onChange={e => setKoef(prev => ({ ...prev, bataMerahPasirSpesi: parseNum(e.target.value) }))}
                  className="w-full p-2 font-mono rounded-lg border border-paper-300"
                />
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-paper-600 mb-1">Mortar Bata Ringan (kg/m²)</label>
                <input
                  type="number"
                  value={koef.bataRinganMortar}
                  onChange={e => setKoef(prev => ({ ...prev, bataRinganMortar: parseNum(e.target.value) }))}
                  className="w-full p-2 font-mono rounded-lg border border-paper-300"
                />
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-paper-600 mb-1">Semen Plester / sisi (kg/m²)</label>
                <input
                  type="number"
                  value={koef.plesterSemen}
                  onChange={e => setKoef(prev => ({ ...prev, plesterSemen: parseNum(e.target.value) }))}
                  className="w-full p-2 font-mono rounded-lg border border-paper-300"
                />
              </div>
              <div>
                <label className="block text-xs font-mono uppercase text-paper-600 mb-1">Semen Acian / sisi (kg/m²)</label>
                <input
                  type="number"
                  value={koef.acianSemen}
                  onChange={e => setKoef(prev => ({ ...prev, acianSemen: parseNum(e.target.value) }))}
                  className="w-full p-2 font-mono rounded-lg border border-paper-300"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleResetKoef}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-paper-400 text-paper-700 hover:bg-paper-100 text-xs font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Kembalikan ke Default SNI
            </button>
          </div>
        )}
      </div>

      {/* 06. KIRIM KE BOQ DENGAN OPSI LENGKAP 1 SISI & 2 SISI */}
      <div className="rounded-2xl bg-gradient-to-br from-terracotta-50 to-orange-50 border-2 border-dashed border-terracotta-400 p-5 shadow-sm">
        <div className="flex items-center gap-2.5 mb-2">
          <span className="w-6 h-6 shrink-0 rounded-md bg-terracotta-700 text-white font-mono text-xs font-bold flex items-center justify-center">06</span>
          <h2 className="font-heading text-base font-bold uppercase tracking-wide text-terracotta-900">
            Kirim Hasil ke BoQ Tools (Pilih 1 Sisi atau 2 Sisi)
          </h2>
        </div>
        <p className="text-xs text-terracotta-800/80 mb-4 ml-8.5">
          Centang item yang ingin dimasukkan sebagai usulan volume ke dalam proyek BoQ Anda. Harga satuan yang Anda isi di langkah 04 akan otomatis terbawa ke BoQ.
        </p>
        <WorkItemsPanel
          kerja={kerja}
          options={(
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-paper-900" role="group" aria-label="Plester, aci, dan cat">
              <span className="font-semibold">Plester, aci, dan cat</span>
              {['1', '2'].map((n) => (
                <button key={n} type="button" aria-pressed={String(sisi) === n} onClick={() => setSisi(n)} className={`px-3 py-1.5 rounded-lg border font-bold ${String(sisi) === n ? 'bg-slate-900 border-slate-900 text-white' : 'border-paper-300 text-paper-800'}`}>
                  {n} sisi
                </button>
              ))}
            </div>
          )}
        >


        <div className="space-y-4 mb-5">

          {/* Kelompok Bata */}
          <div className="bg-white p-3.5 rounded-xl border border-terracotta-200">
            <span className="text-xs font-mono font-bold uppercase text-terracotta-800 block mb-2">
              1. Material Pasangan Bata
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendBataPcs}
                  onChange={e => setSendBataPcs(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>
                  {jenisBata === 'merah' ? 'Bata Merah (Buah)' : 'Bata Ringan (Buah)'} — <b className="font-mono text-terracotta-900">
                    {luasVal > 0 ? formatNumber(ceilQty(jenisBata === 'merah' ? calc.bataMerahJumlah : calc.bataRinganJumlah)) : 0} bh
                  </b>
                </span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendBataVol}
                  onChange={e => setSendBataVol(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Bata (Volume m³) — <b className="font-mono text-terracotta-900">{formatNumber(calc.bataVolume, 3)} m³</b></span>
              </label>

              {jenisBata === 'ringan' && (
                <>
                  <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                    <input
                      type="checkbox"
                      checked={sendMortarBata}
                      onChange={e => setSendMortarBata(e.target.checked)}
                      className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                    />
                    <span>Mortar Perekat Bata Ringan (Kg) — <b className="font-mono text-terracotta-900">{formatNumber(calc.mortarInstan)} kg</b></span>
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                    <input
                      type="checkbox"
                      checked={sendMortarBataSak}
                      onChange={e => setSendMortarBataSak(e.target.checked)}
                      className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                    />
                    <span>Mortar Perekat Bata Ringan (Sak) — <b className="font-mono text-terracotta-900">{sak(calc.mortarInstan)} sak</b></span>
                  </label>
                </>
              )}
            </div>
          </div>

          {/* Kelompok Semen (1 Sisi vs 2 Sisi) */}
          <div className="bg-white p-3.5 rounded-xl border border-terracotta-200">
            <span className="text-xs font-mono font-bold uppercase text-terracotta-800 block mb-2">
              2. Kebutuhan Semen (Spesi + Plester + Acian)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendSemen1Sak}
                  onChange={e => setSendSemen1Sak(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Semen — <b>1 Sisi</b> (Sak) — <b className="font-mono text-terracotta-900">{sak(calc.totalSemen1)} sak</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendSemen2Sak}
                  onChange={e => setSendSemen2Sak(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Semen — <b>2 Sisi</b> (Sak) — <b className="font-mono text-terracotta-900">{sak(calc.totalSemen2)} sak</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-700">
                <input
                  type="checkbox"
                  checked={sendSemen1Kg}
                  onChange={e => setSendSemen1Kg(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Semen — 1 Sisi (Kg) — <b className="font-mono">{formatNumber(calc.totalSemen1)} kg</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-700">
                <input
                  type="checkbox"
                  checked={sendSemen2Kg}
                  onChange={e => setSendSemen2Kg(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Semen — 2 Sisi (Kg) — <b className="font-mono">{formatNumber(calc.totalSemen2)} kg</b></span>
              </label>
            </div>
          </div>

          {/* Kelompok Pasir (1 Sisi vs 2 Sisi) */}
          <div className="bg-white p-3.5 rounded-xl border border-terracotta-200">
            <span className="text-xs font-mono font-bold uppercase text-terracotta-800 block mb-2">
              3. Kebutuhan Pasir Pasang (Spesi + Plester)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendPasir1}
                  onChange={e => setSendPasir1(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Pasir — <b>1 Sisi</b> (m³) — <b className="font-mono text-terracotta-900">{formatNumber(calc.totalPasir1, 3)} m³</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendPasir2}
                  onChange={e => setSendPasir2(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Pasir — <b>2 Sisi</b> (m³) — <b className="font-mono text-terracotta-900">{formatNumber(calc.totalPasir2, 3)} m³</b></span>
              </label>
            </div>
          </div>

          {/* Kelompok Cat Tembok (1 Sisi vs 2 Sisi) */}
          <div className="bg-white p-3.5 rounded-xl border border-terracotta-200">
            <span className="text-xs font-mono font-bold uppercase text-terracotta-800 block mb-2">
              4. Kebutuhan Cat Tembok (2 Lapis)
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendCat1Liter}
                  onChange={e => setSendCat1Liter(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Cat Tembok — <b>1 Sisi</b> (Liter) — <b className="font-mono text-terracotta-900">{formatNumber(calc.catLiter1)} L</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-800">
                <input
                  type="checkbox"
                  checked={sendCat2Liter}
                  onChange={e => setSendCat2Liter(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Cat Tembok — <b>2 Sisi</b> (Liter) — <b className="font-mono text-terracotta-900">{formatNumber(calc.catLiter2)} L</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-700">
                <input
                  type="checkbox"
                  checked={sendCat1Kg}
                  onChange={e => setSendCat1Kg(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Cat Tembok — 1 Sisi (Kg) — <b className="font-mono">{formatNumber(calc.catKg1)} kg</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-paper-700">
                <input
                  type="checkbox"
                  checked={sendCat2Kg}
                  onChange={e => setSendCat2Kg(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Cat Tembok — 2 Sisi (Kg) — <b className="font-mono">{formatNumber(calc.catKg2)} kg</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-bold text-terracotta-900 bg-terracotta-50/70 p-2 rounded-lg border border-terracotta-200">
                <input
                  type="checkbox"
                  checked={sendCatPail}
                  onChange={e => setSendCatPail(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Kemasan Toko: <b>Pail (@20kg)</b> — <b className="font-mono text-terracotta-900">{ceilQty((calc.catKg2 || calc.catKg1) / 20)} Pail</b></span>
              </label>

              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-bold text-terracotta-900 bg-terracotta-50/70 p-2 rounded-lg border border-terracotta-200">
                <input
                  type="checkbox"
                  checked={sendCatGalon}
                  onChange={e => setSendCatGalon(e.target.checked)}
                  className="w-4 h-4 rounded text-terracotta-600 focus:ring-terracotta-500 accent-terracotta-600 cursor-pointer"
                />
                <span>Kemasan Toko: <b>Galon (@5kg)</b> — <b className="font-mono text-terracotta-900">{ceilQty((calc.catKg2 || calc.catKg1) / 5)} Galon</b></span>
              </label>
            </div>
          </div>

        </div>

        </WorkItemsPanel>
        <button
          type="button"
          onClick={handleSendToBoQ}
          className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-terracotta-600 hover:bg-terracotta-700 text-white font-display font-semibold text-xs shadow-md shadow-terracotta-900/20 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
        >
          <Send className="w-4 h-4" />
          Kirim yang Dicentang ke BoQ
        </button>
        <CalcResultBar items={buildItems()} onSend={handleSendToBoQ} />
      </div>

    </div>
  );
}

