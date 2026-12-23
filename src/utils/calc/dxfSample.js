/** Gambar DXF contoh (mm): rumah 5 × 3 m, denah listrik di (0,0) dan denah plumbing yang sama 20 m di atasnya. Untuk uji otomatis. */
export function sampleDxf() {
  const out = [];
  const add = (...pairs) => out.push(...pairs);
  const line = (layer, x1, y1, x2, y2) => add(0, 'LINE', 8, layer, 10, x1, 20, y1, 11, x2, 21, y2);
  const insert = (layer, name, x, y) => add(0, 'INSERT', 8, layer, 2, name, 10, x, 20, y);
  const text = (layer, value, x, y) => add(0, 'TEXT', 8, layer, 10, x, 20, y, 40, 100, 1, value);
  const poly = (layer, ...points) => {
    add(0, 'LWPOLYLINE', 8, layer, 90, points.length, 70, 0);
    points.forEach(([x, y]) => add(10, x, 20, y));
  };
  add(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 4, 0, 'ENDSEC');
  add(0, 'SECTION', 2, 'BLOCKS');
  for (const name of ['M-LAMPU', 'M-SAKLAR-1', 'M-KK', 'M-PHB', 'P-KRAN', 'P-TITIK', 'P-METER']) add(0, 'BLOCK', 2, name, 10, 0, 20, 0, 0, 'CIRCLE', 8, '0', 10, 0, 20, 0, 40, 50, 0, 'ENDBLK');
  add(0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const y of [0, 20000]) {
    line('A-WALL', 0, y, 5000, y);
    line('A-WALL', 5000, y, 5000, y + 3000);
    line('A-WALL', 5000, y + 3000, 0, y + 3000);
    line('A-WALL', 0, y + 3000, 0, y);
  }
  insert('M-PANL', 'M-PHB', 0, 1000);
  insert('M-LITE', 'M-LAMPU', 2000, 1000);
  insert('M-LITE', 'M-SAKLAR-1', 2000, 0);
  insert('M-POWR', 'M-KK', 4000, 1000);
  insert('M-POWR', 'M-KK', 4000, 2500);
  text('M-POWR', '30', 4100, 1100);
  text('M-POWR', '110', 4100, 2600);
  text('M-LITE', 'L1', 2100, 1100);
  text('M-CIRC-LITE', 'G1', 1000, 1100);
  text('M-CIRC-POWR', 'G2', 3000, 900);
  line('M-CIRC-LITE', 50, 1000, 1900, 1000);
  line('M-CIRC-LITE', 2000, 900, 2000, 100);
  line('M-CIRC-POWR', 50, 1000, 3900, 1000);
  line('M-CIRC-POWR', 4000, 1100, 4000, 2400);
  insert('P-FIXT', 'P-METER', 5000, 20500);
  insert('P-FIXT', 'P-KRAN', 2000, 20500);
  insert('P-FIXT', 'P-TITIK', 3000, 22000);
  text('P-FIXT', 'KR +0.80', 2100, 20400);
  text('P-AB', '%%c1/2"', 3500, 20600);
  text('P-AK', '%%c4" (i 2%)', 4000, 22100);
  poly('P-AB', [5000, 20500], [3500, 20500], [2000, 20500]);
  line('P-AK', 3000, 22000, 5000, 22000);
  add(0, 'ENDSEC', 0, 'EOF');
  return `${out.join('\n')}\n`;
}
