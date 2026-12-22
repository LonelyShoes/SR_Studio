import { describe, expect, it } from 'vitest';
import { describeRecords, revertPatch, summarizePatch } from './changes.js';
import { stateToDoc } from './codec.js';
import { applyPatch, diffTree, sanitizeTree } from './tree.js';
import { encodeKey } from './keys.js';
import * as actions from '../../context/boqActions.js';
import { blankState, ensureOrder } from '../../utils/normalize.js';

const tree = (state) => sanitizeTree(stateToDoc(state));

function change(producer) {
  const before = ensureOrder(blankState('2026-01-01'));
  const after = ensureOrder(producer(before));
  const beforeTree = tree(before);
  const patch = diffTree(beforeTree, tree(after));
  return { before, after, beforeTree, afterTree: tree(after), patch, records: summarizePatch(beforeTree, patch) };
}

describe('summarizePatch', () => {
  it('perubahan field item: dari → ke, dengan nama item & kategori', () => {
    const { before, records } = change((s) => {
      const [cat] = s.categories;
      return actions.setItemPrice(actions.setItemVolume(s, cat.id, cat.items[0].key, '4'), cat.id, cat.items[0].key, '150000');
    });
    const [cat] = before.categories;
    expect(records).toEqual([
      {
        ref: `item:${cat.items[0].key}`,
        kind: 'item',
        op: 'update',
        itemKey: cat.items[0].key,
        catId: cat.id,
        catName: cat.name,
        label: 'Pekerja',
        changes: { volume: { from: 0, to: 4 }, harga: { from: 145000, to: 150000 } },
      },
    ]);
    expect(describeRecords(records)).toBe('Ubah item "Pekerja"');
  });

  it('tambah & hapus item menyimpan snapshot untuk pemulihan', () => {
    const added = change((s) =>
      actions.addCustomItem(s, s.categories[0].id, actions.normalizeCustomItemInput('Bekisting', 'm2', 85000, 3))
    );
    expect(added.records).toHaveLength(1);
    expect(added.records[0]).toMatchObject({ kind: 'item', op: 'add', label: 'Bekisting' });
    expect(added.records[0].snapshot).toMatchObject({ uraian: 'Bekisting', volume: 3, custom: true });

    const key = added.records[0].itemKey;
    const patch = diffTree(added.afterTree, tree(actions.deleteOrResetItem(added.after, added.after.categories[0].id, key)));
    const removed = summarizePatch(added.afterTree, patch);
    expect(removed[0]).toMatchObject({ op: 'remove', label: 'Bekisting', snapshot: { uraian: 'Bekisting' } });
    expect(describeRecords(removed)).toBe('Hapus item "Bekisting"');
  });

  it('kategori, data proyek, PPN, dan antrian', () => {
    expect(change((s) => actions.renameCategory(s, s.categories[1].id, 'Tanah')).records[0]).toMatchObject({
      kind: 'category',
      op: 'update',
      changes: { name: { from: 'Pekerjaan Tanah & Pondasi', to: 'Tanah' } },
    });
    const removedCat = change((s) => actions.removeCategory(s, s.categories[1].id)).records;
    expect(removedCat).toHaveLength(1);
    expect(removedCat[0]).toMatchObject({ kind: 'category', op: 'remove', label: 'Pekerjaan Tanah & Pondasi' });
    expect(removedCat[0].itemCount).toBeGreaterThan(0);

    const project = change((s) => actions.setProjectField(s, 'location', 'Semarang')).records;
    expect(project).toEqual([
      { ref: 'project', kind: 'project', op: 'update', label: 'Data proyek', changes: { location: { from: '', to: 'Semarang' } } },
    ]);
    expect(describeRecords(project)).toBe('Lokasi proyek');
    expect(describeRecords(change(actions.togglePpn).records)).toBe('PPN');

    const queued = change((s) => actions.enqueueItems(s, actions.formatQueueItems([{ label: 'Semen', jumlah: 3 }])));
    expect(queued.records.map((record) => record.kind)).toEqual(['queue']);
  });

  it('banyak item dengan field sama diringkas', () => {
    const { records } = change((s) => {
      const [cat] = s.categories;
      return cat.items.slice(0, 3).reduce((acc, item) => actions.setItemVolume(acc, cat.id, item.key, '2'), s);
    });
    expect(describeRecords(records)).toBe('Volume 3 item');
  });
});

describe('revertPatch', () => {
  it('mengembalikan nilai lama, membuat ulang item terhapus, dan menolak bila tidak mungkin', () => {
    const edited = change((s) => actions.setItemVolume(s, s.categories[0].id, s.categories[0].items[0].key, '9'));
    const [record] = edited.records;
    const back = revertPatch(record, edited.afterTree);
    expect(back.patch).toEqual({ [`cats/${encodeKey(record.catId)}/items/${encodeKey(record.itemKey)}/volume`]: 0 });

    const added = change((s) =>
      actions.addCustomItem(s, s.categories[0].id, actions.normalizeCustomItemInput('Bekisting', 'm2', 85000, 3))
    );
    const key = added.records[0].itemKey;
    const afterDelete = tree(actions.deleteOrResetItem(added.after, added.after.categories[0].id, key));
    const removed = summarizePatch(added.afterTree, diffTree(added.afterTree, afterDelete))[0];
    const recreate = revertPatch(removed, afterDelete);
    expect(applyPatch(afterDelete, recreate.patch)).toEqual(added.afterTree);
    expect(revertPatch(removed, added.afterTree).reason).toMatch(/sudah ada/);
    expect(revertPatch(record, { cats: {} }).reason).toMatch(/tidak ada/);
  });
});
