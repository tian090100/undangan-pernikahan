// The public invitation shares the donor design, with a separate payment section.
const fs = require('node:fs');
const path = require('node:path');
const base = path.resolve(__dirname, '../natal/nature-2026');
let html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
html = html.replace(/\b(src|href)="(?![a-z][a-z\d+.-]*:|\/|#)([^"]+)"/gi, '$1="../$2"');
html = html.replaceAll('"https://www.daprita.web.id/natal/nature-2026/"', '"https://www.daprita.web.id/natal/nature-2026/umum/"');
html = html.replace('</head>', '  <link rel="stylesheet" href="payment.css?v=20261202">\n</head>');
const payment = `
      <section class="support" aria-labelledby="support-title">
        <div class="rule" aria-hidden="true"></div>
        <p class="support-kicker">BERSAMA DALAM SUKACITA</p>
        <h3 id="support-title">Dukungan Perayaan Natal</h3>
        <p class="support-intro">Bagi Bapak/Ibu/Saudara/i yang ingin memberikan dukungan untuk perayaan Natal, dapat melalui rekening atau QRIS panitia berikut.</p>
        <article class="bank-card" aria-label="Rekening panitia Bank BNI">
          <div class="bank-top"><span>REKENING PANITIA</span><strong>BNI</strong></div>
          <p class="account-number">769976205</p>
          <p class="account-owner">a.n. Lena Susianti Sitorus</p>
          <button type="button" class="copy-account" id="copy-account"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>Salin Nomor Rekening</button>
          <p id="account-status" role="status"></p>
        </article>
        <article class="qris-card">
          <p class="qris-label">QRIS PANITIA NATURE</p>
          <button class="qris-preview" id="show-qris" type="button" aria-label="Perbesar QRIS panitia NATURE"><img src="qris-nature.png" alt="Kode QRIS panitia NATURE dari GoPay Merchant"></button>
          <p class="qris-caption">Ketuk QR untuk memperbesar.</p>
          <a class="qris-download" href="qris-nature.png" download="QRIS-Panitia-NATURE.png">Unduh QRIS</a>
          <p class="qris-note">QRIS atas nama NATURE. Pastikan nama penerima sesuai sebelum menyelesaikan pembayaran.</p>
        </article>
      </section>
`;
const anchor = '      <h3 class="closing">';
if (!html.includes(anchor)) throw new Error('Closing section not found');
html = html.replace(anchor, payment + '\n' + anchor);
html = html.replace('</body>', `<dialog id="qris-dialog" aria-labelledby="qris-dialog-title"><div class="qris-dialog-top"><h2 id="qris-dialog-title">QRIS Panitia NATURE</h2><button id="close-qris" type="button" aria-label="Tutup QRIS">×</button></div><img src="qris-nature.png" alt="QRIS asli panitia NATURE, NMID ID1026640745679"><a href="qris-nature.png" download="QRIS-Panitia-NATURE.png">Unduh QRIS</a></dialog>\n<script src="payment.js?v=20261202"></script>\n</body>`);
fs.mkdirSync(path.join(base, 'umum'), {recursive:true});
fs.writeFileSync(path.join(base, 'umum/index.html'), html);
console.log('Built natal/nature-2026/umum/index.html');
