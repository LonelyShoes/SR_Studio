import { describe, expect, it, vi } from 'vitest';
import { confirmDialog, copyDialog, currentConfirm, settleConfirm, subscribeConfirm } from './confirm';

describe('confirmDialog', () => {
  it('menjawab true/false sesuai pilihan dan menutup dialog', async () => {
    const listener = vi.fn();
    const stop = subscribeConfirm(listener);
    const answer = confirmDialog({ title: 'Hapus?' });
    expect(currentConfirm()).toMatchObject({ title: 'Hapus?', confirmLabel: 'Lanjutkan', cancelLabel: 'Batal', danger: false });
    settleConfirm(currentConfirm().id, true);
    expect(await answer).toBe(true);
    expect(currentConfirm()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it('mengantrekan permintaan kedua dan mengabaikan jawaban ganda', async () => {
    const first = confirmDialog({ title: 'Satu' });
    const second = copyDialog({ title: 'Dua', value: 'https://contoh' });
    const { id } = currentConfirm();
    settleConfirm(id, false);
    settleConfirm(id, true);
    expect(await first).toBe(false);
    expect(currentConfirm()).toMatchObject({ title: 'Dua', copyValue: 'https://contoh' });
    settleConfirm(currentConfirm().id, true);
    expect(await second).toBe(true);
  });
});
