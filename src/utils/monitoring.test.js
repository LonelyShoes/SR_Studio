import { describe, expect, it } from 'vitest';
import { connectionStatus, createReportGate, fingerprint, formatBytes, groupErrors, normalizeError } from './monitoring.js';

describe('pemantauan', () => {
  it('normalisasi: pesan & jejak ringkas, parameter URL dibuang', () => {
    const error = new Error('Gagal memuat https://x.app/a.js?token=rahasia#k');
    error.stack = `Error: Gagal\n    at f (https://x.app/assets/index-abc.js?v=1:10:20)\n${'    at g (x.js:1:1)\n'.repeat(20)}`;
    const normal = normalizeError(error);
    expect(normal.message).toBe('Gagal memuat https://x.app/a.js');
    expect(normal.stack.split('\n')).toHaveLength(8);
    expect(normal.stack).not.toContain('token');
    expect(normalizeError('teks').message).toBe('teks');
    expect(normalizeError({ message: 'objek' }).message).toBe('objek');
    expect(normalizeError(null).message).toBe('null');
    expect(normalizeError(new Error('x'.repeat(900))).message).toHaveLength(500);
  });

  it('pembatas: sekali per sidik error, maksimal per jendela waktu', () => {
    const gate = createReportGate({ limit: 2, windowMs: 1000 });
    const a = { message: 'A', stack: 'Error: A\n    at f (x.js:1:2)' };
    const b = { message: 'B', stack: '' };
    const c = { message: 'C', stack: '' };
    expect(gate(a, 0)).toBe(true);
    expect(gate({ ...a, stack: 'Error: A\n    at f (x.js:9:9)' }, 10)).toBe(false); // sama kecuali baris/kolom
    expect(gate(b, 20)).toBe(true);
    expect(gate(c, 30)).toBe(false); // batas jendela
    expect(gate(c, 1500)).toBe(true); // jendela bergeser
    expect(fingerprint(a)).toBe('A|at f (x.js');
  });

  it('kelompok error untuk Master', () => {
    const groups = groupErrors([
      { id: '1', at: 10, message: 'A', stack: '', uid: 'u1', name: 'Edi', version: '4.16.0' },
      { id: '2', at: 30, message: 'A', stack: '', uid: 'u2', name: 'Vina', version: '4.16.1', route: '#/proyek/p/rab' },
      { id: '3', at: 20, message: 'B', stack: '', uid: 'u1', name: 'Edi', version: '4.16.1' },
    ]);
    expect(groups.map((g) => [g.message, g.count, g.users.join(','), g.versions.join(','), g.last])).toEqual([
      ['A', 2, 'Edi,Vina', '4.16.0,4.16.1', 30],
      ['B', 1, 'Edi', '4.16.1', 20],
    ]);
    expect(groups[0].ids).toEqual(['1', '2']);
    expect(groups[0].route).toBe('#/proyek/p/rab');
  });

  it('kuota koneksi & format byte', () => {
    expect(connectionStatus(40).level).toBe('aman');
    expect(connectionStatus(82).level).toBe('waspada');
    expect(connectionStatus(95).level).toBe('kritis');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1,5 KB');
    expect(formatBytes(13 * 1024 * 1024)).toBe('13,0 MB');
  });
});
