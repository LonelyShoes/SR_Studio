/**
 * Pembulatan jumlah material yang kebal galat floating point.
 *
 * Pembagian desimal di JavaScript tidak selalu tepat: 1,2 / 0,2 = 5,999999999999999 sehingga Math.floor → 5
 * (footplat 1,2 m jarak 200 mm jadi 6 batang, seharusnya 7), dan 0,07 × 100 = 7,000000000000001 sehingga Math.ceil → 8.
 * Toleransi relatif 1e-9 jauh di atas galat double (~1e-16) tetapi jauh di bawah ketelitian ukuran lapangan, jadi hanya
 * nilai yang "hampir bulat karena galat hitung" yang dianggap bulat.
 */
const EPSILON = 1e-9;
const tolerance = (x) => EPSILON * Math.max(1, Math.abs(x));

/** ⌈x⌉ untuk jumlah kemasan/batang/lembar (tidak menambah 1 karena galat, mis. 18,000000000000004 → 18). */
export const ceilQty = (x) => Math.ceil(x - tolerance(x)) + 0; // + 0: -0 → 0, NaN tetap NaN

/** ⌊x⌋ untuk jumlah utuh (tidak berkurang 1 karena galat, mis. 5,999999999999999 → 6). */
export const floorQty = (x) => Math.floor(x + tolerance(x)) + 0;

/** Jumlah batang/sengkang berjarak tetap sepanjang `length`, termasuk kedua ujung: ⌊length / spacing⌋ + 1. */
export const countBySpacing = (length, spacing) => floorQty(length / spacing) + 1;
