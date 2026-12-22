import { describe, expect, it } from 'vitest';
import { matchScore, normalizeText, queryTokens, searchItems, searchProjects } from './search.js';

describe('pencarian global', () => {
  it('normalisasi & skor: semua kata harus ada, awal kata lebih tinggi', () => {
    expect(normalizeText('  Pásangan   BATA ')).toBe('pasangan bata');
    expect(queryTokens('bata  merah')).toEqual(['bata', 'merah']);
    expect(matchScore('Pasangan bata merah', queryTokens('bata kayu'))).toBe(0);
    expect(matchScore('Pasangan bata merah', queryTokens('bata'))).toBeGreaterThan(matchScore('Pasanganbata merah', queryTokens('bata')));
    expect(matchScore('Bata merah', queryTokens('bata'))).toBeGreaterThan(matchScore('Pasangan bata merah', queryTokens('bata')));
  });

  it('proyek: nama, klien, lokasi', () => {
    const library = [
      { id: 'a', name: 'Rumah Pak Budi', client: 'Budi', location: 'Semarang' },
      { id: 'b', name: 'Ruko Solo', client: 'PT Maju', location: 'Solo' },
      { id: 'c', name: 'Gudang', client: 'Budi Santoso', location: 'Kudus' },
    ];
    expect(searchProjects(library, 'budi').map((r) => r.project.id)).toEqual(['a', 'c']);
    expect(searchProjects(library, 'solo').map((r) => r.project.id)).toEqual(['b']);
    expect(searchProjects(library, '')).toEqual([]);
  });

  it('item lintas proyek: hanya bervolume secara bawaan, kode & kategori ikut dicari', () => {
    const sources = [
      {
        projectId: 'a',
        projectName: 'Rumah A',
        categories: [
          { id: 'dinding', name: 'Pekerjaan Dinding', items: [
            { key: 'i1', code: 'A.4.4.1.10', uraian: 'Pasangan bata merah 1:4', satuan: 'm2', volume: 20, harga: 150000 },
            { key: 'i2', code: '', uraian: 'Plesteran 1:4', satuan: 'm2', volume: 0, harga: 60000 },
          ] },
        ],
      },
      {
        projectId: 'b',
        projectName: 'Ruko B',
        categories: [{ id: 'dinding', name: 'Pekerjaan Dinding', items: [{ key: 'i1', uraian: 'Pasangan bata merah 1:2', satuan: 'm2', volume: 50, harga: 160000 }] }],
      },
    ];
    const bata = searchItems(sources, 'bata merah');
    expect(bata.total).toBe(2);
    expect(bata.results.map((r) => r.projectName)).toEqual(['Ruko B', 'Rumah A']); // skor sama → nilai terbesar dulu
    expect(bata.results[1]).toMatchObject({ catName: 'Pekerjaan Dinding', itemKey: 'i1', total: 3000000, satuan: 'm2' });
    expect(searchItems(sources, 'plester').total).toBe(0);
    expect(searchItems(sources, 'plester', { includeEmpty: true }).total).toBe(1);
    expect(searchItems(sources, 'A.4.4.1').results[0].projectId).toBe('a');
    expect(searchItems(sources, 'dinding').total).toBe(2);
  });
});
