import { describe, expect, it } from 'vitest';
import { UndoHistory, applyDocPatch, applyGuarded, anchorOf, treeOf } from './undoHistory.js';
import * as actions from './boqActions.js';
import { blankState, ensureOrder } from '../utils/normalize.js';

/** Satu "perangkat": state seperti React + riwayat undo, dengan jam yang bisa dimajukan. */
function setup({ coalesceMs = 1500 } = {}) {
  let clock = 1000;
  let tx = 0;
  const history = new UndoHistory({ coalesceMs, clock: () => clock });
  const device = {
    history,
    state: ensureOrder(blankState('2026-01-01')),
    tick(ms) {
      clock += ms;
    },
    /** Edit lokal seperti `mutate` di BoQContext (dicatat ke riwayat). */
    edit(producer, { twice = false } = {}) {
      const id = ++tx;
      const prev = device.state;
      const run = () => {
        const next = ensureOrder(producer(prev));
        history.record(id, treeOf(prev), treeOf(next));
        return next;
      };
      if (twice) run(); // StrictMode memanggil updater dua kali
      device.state = run();
    },
    /** Perubahan dari pengguna lain (TIDAK dicatat ke riwayat). */
    remote(producer) {
      device.state = ensureOrder(producer(device.state));
    },
    undo() {
      const result = history.takeUndo(treeOf(device.state));
      if (result) device.state = applyDocPatch(device.state, result.patch);
      return result;
    },
    redo() {
      const result = history.takeRedo(treeOf(device.state));
      if (result) device.state = applyDocPatch(device.state, result.patch);
      return result;
    },
  };
  const [cat] = device.state.categories;
  device.cat = cat.id;
  device.item = cat.items[0].key;
  device.item2 = cat.items[1].key;
  device.volume = (key = device.item) => device.state.categories[0].items.find((it) => it.key === key)?.volume;
  return device;
}

describe('UndoHistory', () => {
  it('membatalkan dan mengulang edit volume', () => {
    const d = setup();
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item, '7'));
    expect(d.history.getSnapshot()).toMatchObject({ canUndo: true, canRedo: false, undoLabel: 'Volume "Pekerja"' });

    const undone = d.undo();
    expect(undone).toMatchObject({ skipped: 0, label: 'Volume "Pekerja"' });
    expect(d.volume()).toBe(0);
    expect(d.history.getSnapshot()).toMatchObject({ canUndo: false, canRedo: true });

    d.redo();
    expect(d.volume()).toBe(7);
    expect(d.history.getSnapshot()).toMatchObject({ canUndo: true, canRedo: false });
  });

  it('menggabung ketikan beruntun pada field yang sama menjadi satu langkah', () => {
    const d = setup();
    for (const typed of ['1', '12', '125']) {
      d.edit((s) => actions.setItemVolume(s, d.cat, d.item, typed));
      d.tick(300);
    }
    expect(d.history.getSnapshot().size).toBe(1);
    d.undo();
    expect(d.volume()).toBe(0);

    // Diketik lalu dihapus lagi → tidak ada langkah yang tersisa.
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item2, '4'));
    d.tick(200);
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item2, ''));
    expect(d.history.getSnapshot().size).toBe(0);
  });

  it('tidak menggabung field berbeda atau edit yang berjeda lama', () => {
    const d = setup();
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item, '2'));
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item2, '3'));
    d.tick(5000);
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item2, '9'));
    expect(d.history.getSnapshot().size).toBe(3);
    d.undo();
    expect(d.volume(d.item2)).toBe(3);
  });

  it('melewati path yang sudah diubah pengguna lain (tidak menimpa pekerjaan mereka)', () => {
    const d = setup();
    // Satu langkah yang mengubah dua item sekaligus.
    d.edit((s) => actions.setItemVolume(actions.setItemVolume(s, d.cat, d.item, '5'), d.cat, d.item2, '6'));
    d.remote((s) => actions.setItemVolume(s, d.cat, d.item, '50')); // orang lain mengubah item pertama

    const result = d.undo();
    expect(result.skipped).toBe(1);
    expect(d.volume(d.item)).toBe(50); // milik orang lain tetap
    expect(d.volume(d.item2)).toBe(0); // milik kita dibatalkan

    // Redo hanya menerapkan ulang path yang tadi dibatalkan.
    const redone = d.redo();
    expect(redone.skipped).toBe(1);
    expect(d.volume(d.item)).toBe(50);
    expect(d.volume(d.item2)).toBe(6);
  });

  it('tidak menghidupkan setengah item yang sudah dihapus pengguna lain', () => {
    const d = setup();
    d.edit((s) => actions.addCustomItem(s, d.cat, actions.normalizeCustomItemInput('Item Baru', 'm2', 1000, 2)));
    const key = d.state.categories[0].items.at(-1).key;
    d.tick(5000);
    d.edit((s) => actions.setItemVolume(s, d.cat, key, '0'));
    d.remote((s) => actions.deleteOrResetItem(s, d.cat, key));

    d.undo(); // ingin mengembalikan volume 2 pada item yang sudah dihapus orang lain
    const tree = treeOf(d.state);
    const items = tree.cats[Object.keys(tree.cats)[0]].items;
    expect(Object.values(items).every((item) => typeof item.order === 'number')).toBe(true);
    expect(d.state.categories[0].items.some((it) => it.key === key)).toBe(false);
  });

  it('undo penambahan item dilewati bila item itu sudah disunting orang lain', () => {
    const d = setup();
    d.edit((s) => actions.addCustomItem(s, d.cat, actions.normalizeCustomItemInput('Item Baru', 'm2', 1000, 2)));
    const key = d.state.categories[0].items.at(-1).key;
    d.remote((s) => actions.setItemVolume(s, d.cat, key, '8'));
    expect(d.undo().skipped).toBe(1);
    expect(d.volume(key)).toBe(8);
  });

  it('menghapus & memulihkan item kustom lewat undo', () => {
    const d = setup();
    d.edit((s) => actions.addCustomItem(s, d.cat, actions.normalizeCustomItemInput('Bekisting', 'm2', 85000, 3)));
    const key = d.state.categories[0].items.at(-1).key;
    d.tick(5000);
    d.edit((s) => actions.deleteOrResetItem(s, d.cat, key));
    expect(d.history.getSnapshot().undoLabel).toBe('Hapus item "Bekisting"');
    d.undo();
    const restored = d.state.categories[0].items.find((it) => it.key === key);
    expect(restored).toMatchObject({ uraian: 'Bekisting', volume: 3, harga: 85000, custom: true });
  });

  it('pemanggilan ganda updater (StrictMode) tidak menggandakan langkah', () => {
    const d = setup();
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item, '5'), { twice: true });
    d.tick(5000);
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item, '6'), { twice: true });
    expect(d.history.getSnapshot().size).toBe(2);
    d.undo();
    expect(d.volume()).toBe(5);
    d.undo();
    expect(d.volume()).toBe(0);
  });

  it('edit baru mengosongkan tumpukan redo; perubahan tampilan tidak dicatat', () => {
    const d = setup();
    d.edit((s) => actions.setItemVolume(s, d.cat, d.item, '5'));
    d.undo();
    expect(d.history.getSnapshot().canRedo).toBe(true);
    d.edit((s) => actions.toggleCategoryExpand(s, d.cat)); // hanya tampilan → bukan langkah
    expect(d.history.getSnapshot()).toMatchObject({ canUndo: false, canRedo: true });
    d.edit((s) => actions.togglePpn(s));
    expect(d.history.getSnapshot()).toMatchObject({ canUndo: true, canRedo: false, undoLabel: 'PPN' });
  });

  it('applyDocPatch mempertahankan kategori terbuka & tautan Library', () => {
    const d = setup();
    d.remote((s) => ({ ...actions.toggleCategoryExpand(s, d.cat), project: { ...s.project, libraryId: 'proj_x' } }));
    d.edit((s) => actions.setProjectField(s, 'name', 'Rumah Contoh'));
    d.undo();
    expect(d.state.project).toMatchObject({ name: '', libraryId: 'proj_x' });
    expect(d.state.categories[0].expanded).toBe(true);
  });
});

describe('applyGuarded', () => {
  it('anchorOf menunjuk record induk', () => {
    expect(anchorOf('cats/a/items/b/volume')).toBe('cats/a/items/b');
    expect(anchorOf('cats/a/items/b')).toBe('cats/a');
    expect(anchorOf('cats/a')).toBe('');
    expect(anchorOf('project/name')).toBe('project');
    expect(anchorOf('ppn')).toBe('');
  });

  it('membuang path yang induknya hilang', () => {
    const tree = { cats: { a: { order: 0, name: 'A', items: { x: { order: 0, uraian: 'X' } } } } };
    const result = applyGuarded(tree, { 'cats/a/items/y/volume': 3, 'cats/a/items/x/volume': 2, 'cats/b/items/z': { order: 1 } });
    expect(result.dropped).toBe(2);
    expect(result.tree.cats.a.items).toEqual({ x: { order: 0, uraian: 'X', volume: 2 } });
  });
});
