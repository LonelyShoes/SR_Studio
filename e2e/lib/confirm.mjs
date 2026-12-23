/** Menyetujui dialog konfirmasi aplikasi (components/common/ConfirmHost.jsx) yang baru dibuka. */
export async function acceptConfirm(page) {
  const dialog = page.getByRole('alertdialog');
  await dialog.waitFor({ timeout: 8000 });
  await dialog.locator('[data-confirm-ok]').click();
  await dialog.waitFor({ state: 'detached', timeout: 8000 });
}
