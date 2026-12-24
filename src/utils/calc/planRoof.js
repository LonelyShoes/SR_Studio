/**
 * Ukuran atap dari denah (murni): garis luar dinding lantai yang diatapi, diukur di muka luar dinding.
 *
 * Luas atap = luas garis luar + tritisan di sekelilingnya, dibagi cos kemiringan. Nok dan lisplang memakai persegi terluar;
 * untuk denah siku (mis. bentuk L) panjang lisplangnya tetap tepat, sedangkan nok cabang perlu diisi manual.
 */
import { findOutlines, insidePolygon } from './planRooms.js';

const r4 = (value) => +value.toFixed(4) + 0;

/** Persegi terkecil yang memuat `poly`, searah salah satu sisinya. `u` = arah sisi panjangnya. */
function boundingRect(poly) {
  let best = null;
  poly.forEach(([x, y], k) => {
    const [u, v] = poly[(k + 1) % poly.length];
    const len = Math.hypot(u - x, v - y);
    if (len < 0.3) return;
    const [ux, uy] = [(u - x) / len, (v - y) / len];
    const along = poly.map(([a, b]) => a * ux + b * uy);
    const across = poly.map(([a, b]) => b * ux - a * uy);
    const [a1, a2, b1, b2] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
    const [l, w] = [a2 - a1, b2 - b1];
    if (best && l * w >= best.length * best.width - 1e-6) return;
    const [ca, cb] = [(a1 + a2) / 2, (b1 + b2) / 2];
    const at = [ca * ux - cb * uy, ca * uy + cb * ux];
    best = l >= w ? { length: l, width: w, u: [ux, uy], at } : { length: w, width: l, u: [-uy, ux], at };
  });
  return best;
}

/**
 * @param {object} layout denah satu lantai (ternormalisasi)
 * @param {boolean} across nok sejajar sisi pendek
 * @returns {{ length, width, area, notch, others, poly, u, at } | null} `length` = sisi yang sejajar nok; `notch` = bagian
 *  persegi terluar yang tidak berbangunan; `others` = bangunan terpisah yang tidak ikut.
 */
export function roofPlan(layout, across = false) {
  const [main, ...rest] = findOutlines(layout);
  const rect = main && boundingRect(main.poly);
  if (!rect) return null;
  const notch = rect.length * rect.width - main.area;
  return {
    length: r4(across ? rect.width : rect.length),
    width: r4(across ? rect.length : rect.width),
    area: r4(main.area),
    notch: notch > 0.01 ? r4(notch) : 0,
    others: rest.filter((other) => !insidePolygon(main.poly, ...other.poly[0])).length,
    poly: main.poly,
    u: across ? [-rect.u[1], rect.u[0]] : rect.u,
    at: rect.at,
  };
}

/** Lantai yang diatapi: pilihan pengguna, atau lantai teratas. */
export const roofFloor = (floors, id) => floors.find((f) => f.id === id) || floors.at(-1);

/** Garis nok dan jurai untuk digambar di denah; kosong bila bangunannya bukan persegi. */
export function ridgeLines({ length, width, notch, u, at }, type, overhang) {
  if (notch > 0 || type === 'datar') return [];
  const [l, w] = [length / 2 + overhang, width / 2 + overhang];
  const point = (a, b) => [at[0] + a * u[0] - b * u[1], at[1] + a * u[1] + b * u[0]];
  if (type === 'miring') return [[point(-l, w), point(l, w)]];
  if (type === 'pelana') return [[point(-l, 0), point(l, 0)]];
  const half = Math.max(0, l - w);
  return [[point(-half, 0), point(half, 0)], ...[[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => [point(a * half, 0), point(a * l, b * w)])];
}
