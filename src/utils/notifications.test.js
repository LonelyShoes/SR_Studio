import { describe, expect, it } from 'vitest';
import { describeProjectRequest, freshItems } from './notifications.js';

describe('pemberitahuan', () => {
  it('tidak memberi tahu daftar awal; hanya item baru setelahnya', () => {
    let state = freshItems(null, [{ key: 'a' }, { key: 'b' }]);
    expect(state.fresh).toEqual([]);
    state = freshItems(state.seen, [{ key: 'a' }, { key: 'b' }, { key: 'c' }]);
    expect(state.fresh).toEqual([{ key: 'c' }]);
    state = freshItems(state.seen, [{ key: 'c' }]);
    expect(state.fresh).toEqual([]);
    expect(freshItems(state.seen, [{ key: 'a' }]).fresh).toEqual([{ key: 'a' }]);
  });

  it('kalimat permintaan', () => {
    expect(describeProjectRequest({ name: 'Vina', role: 'lapangan', projectName: 'Rumah A' })).toBe('Vina meminta akses Tim Lapangan di "Rumah A"');
  });
});
