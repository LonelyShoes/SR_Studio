import { describe, expect, it } from 'vitest';
import { colorFor, describeRemote, editingByRow, summarizeRemote } from './collab.js';

describe('kolaborasi', () => {
  it('penyunting lain per baris (dokumen sama, bukan sesi sendiri, tidak basi)', () => {
    const now = 1_000_000;
    const sessions = [
      { sessionId: 's1', uid: 'u1', name: 'Edi', docId: 'd1', focus: 'c1/i1', focusAt: now - 1000 },
      { sessionId: 's2', uid: 'u2', name: 'Vina', docId: 'd1', focus: 'c1/i1', focusAt: now - 2000 },
      { sessionId: 's3', uid: 'u3', name: 'Lain', docId: 'd2', focus: 'c1/i1', focusAt: now },
      { sessionId: 'me', uid: 'u0', name: 'Saya', docId: 'd1', focus: 'c1/i2', focusAt: now },
      { sessionId: 's4', uid: 'u4', name: 'Basi', docId: 'd1', focus: 'c1/i3', focusAt: now - 11 * 60 * 1000 },
      { sessionId: 's5', uid: 'u5', name: 'Diam', docId: 'd1' },
    ];
    const map = editingByRow(sessions, { docId: 'd1', mySessionId: 'me', now });
    expect([...map.keys()]).toEqual(['c1/i1']);
    expect(map.get('c1/i1').map((e) => e.name)).toEqual(['Edi', 'Vina']);
    expect(map.get('c1/i1')[0].color).toBe(colorFor('u1'));
    expect(editingByRow(sessions, { docId: null })).toEqual(new Map());
  });

  it('ringkasan perubahan orang lain', () => {
    const { authors, rows } = summarizeRemote([
      { by: { name: 'Edi' }, kind: 'item', catId: 'c1', itemKey: 'i1', label: 'Pasangan bata', at: 5 },
      { by: { name: 'Edi' }, kind: 'item', catId: 'c1', itemKey: 'i2', label: 'Beton K-250', at: 6 },
      { by: { name: 'Edi' }, kind: 'item', catId: 'c2', itemKey: 'i9', label: 'Plester', at: 7 },
      { by: { name: 'Vina' }, kind: 'project', label: 'Nama proyek', at: 8 },
    ]);
    expect(authors.map((a) => [a.name, a.count])).toEqual([
      ['Edi', 3],
      ['Vina', 1],
    ]);
    expect([...rows.keys()]).toEqual(['c1/i1', 'c1/i2', 'c2/i9']);
    expect(describeRemote(authors[0])).toBe('Edi mengubah 3 isian RAB: Pasangan bata, Beton K-250, …');
  });
});
