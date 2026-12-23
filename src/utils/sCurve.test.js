import { describe, expect, it } from 'vitest';
import { curvePoints, finishWeek, monotonePath, termMarkers, weeksElapsed } from './sCurve';

/** Mengurai path menjadi segmen Bézier: [x0,y0,x1,y1,x2,y2,x3,y3]. */
function segments(path) {
  const n = path.match(/-?\d+(\.\d+)?/g).map(Number);
  const out = [];
  for (let i = 0; i + 8 <= n.length; i += 6) out.push(n.slice(i, i + 8));
  return out;
}
const at = (s, t, axis) => {
  const u = 1 - t;
  return u ** 3 * s[axis] + 3 * u * u * t * s[2 + axis] + 3 * u * t * t * s[4 + axis] + t ** 3 * s[6 + axis];
};

describe('curvePoints', () => {
  it('diawali 0% di minggu 0 dan melewati minggu tanpa laporan', () => {
    expect(curvePoints([null, 12, null, 30])).toEqual([{ week: 0, value: 0 }, { week: 2, value: 12 }, { week: 4, value: 30 }]);
    expect(curvePoints([null, null])).toEqual([]);
  });
});

describe('monotonePath', () => {
  const values = [0, 4, 9, 20, 38, 60, 78, 90, 97, 100, 100];
  const points = values.map((value, i) => ({ x: i * 50, y: value }));

  it('melewati setiap titik data', () => {
    segments(monotonePath(points)).forEach((s, i) => {
      expect([s[0], s[1]]).toEqual([points[i].x, points[i].y]);
      expect([s[6], s[7]]).toEqual([points[i + 1].x, points[i + 1].y]);
    });
  });

  it('tidak pernah turun dan tidak melewati 100%', () => {
    let previous = 0;
    for (const s of segments(monotonePath(points))) {
      for (let t = 0; t <= 1; t += 0.05) {
        const y = at(s, t, 1);
        expect(y).toBeGreaterThanOrEqual(previous - 0.02);
        expect(y).toBeLessThanOrEqual(100.01);
        previous = y;
      }
    }
  });

  it('progres merata digambar lurus, bukan anak tangga', () => {
    const line = [0, 25, 50, 75, 100].map((value, i) => ({ x: i * 40, y: value }));
    for (const s of segments(monotonePath(line))) {
      for (const t of [0.1, 0.25, 0.5, 0.9]) expect(at(s, t, 1)).toBeCloseTo((at(s, t, 0) / 40) * 25, 1);
    }
  });

  it('kurang dari dua titik → kosong', () => {
    expect(monotonePath([{ x: 0, y: 0 }])).toBe('');
  });
});

describe('penanda', () => {
  it('finishWeek: minggu pertama 100%', () => {
    expect(finishWeek([50, 100, 100])).toBe(2);
    expect(finishWeek([0, 0])).toBeNull();
  });

  it('termin di minggu yang sama digabung, yang tak tercapai dilewati', () => {
    const rows = [
      { label: 'Termin I', progress: 25, plannedWeek: 1 },
      { label: 'Termin II', progress: 50, plannedWeek: 1 },
      { label: 'Termin III', progress: 75, plannedWeek: 2 },
      { label: 'Termin IV', progress: 100, plannedWeek: null },
    ];
    expect(termMarkers(rows, [50, 90])).toEqual([
      { week: 1, value: 50, labels: ['Termin I', 'Termin II'] },
      { week: 2, value: 90, labels: ['Termin III'] },
    ]);
  });

  it('weeksElapsed: posisi hari ini, null di luar jadwal', () => {
    expect(weeksElapsed('2026-12-01', 12, new Date(2026, 11, 15))).toBeCloseTo(2, 5);
    expect(weeksElapsed('2026-12-01', 12, new Date(2026, 10, 30))).toBeNull();
    expect(weeksElapsed('2026-12-01', 2, new Date(2026, 11, 25))).toBeNull();
  });
});
