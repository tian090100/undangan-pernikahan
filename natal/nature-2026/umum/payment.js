const copyAccount = document.getElementById('copy-account');
copyAccount.addEventListener('click', async () => {
  const status = document.getElementById('account-status');
  try {
    await navigator.clipboard.writeText('769976205');
    status.textContent = 'Nomor rekening berhasil disalin.';
  } catch {
    status.textContent = 'Silakan salin nomor rekening: 769976205.';
  }
});
const qrisDialog = document.getElementById('qris-dialog');
document.getElementById('show-qris').addEventListener('click', () => qrisDialog.showModal());
document.getElementById('close-qris').addEventListener('click', () => qrisDialog.close());
qrisDialog.addEventListener('click', event => {
  if (event.target !== qrisDialog) return;
  const bounds = qrisDialog.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) qrisDialog.close();
});
