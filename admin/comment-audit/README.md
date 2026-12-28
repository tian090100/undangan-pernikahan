# Admin Audit Ucapan Daprita — frontend

Status terkini: admin produksi sudah tersambung, lihat
`integrations/comment-audit/DEPLOYED.md` pada root repo. Keterangan belum live pada
laporan awal MuseAI di bawah adalah catatan historis, bukan status produksi sekarang.

Frontend admin statis (HTML/CSS/JavaScript module, tanpa framework dan tanpa
dependency runtime) untuk kontrak backend `POST /api/comment-admin` pada
`API.md` paket handoff. Backend belum aktif di produksi; frontend ini belum
terhubung ke data produksi dan tidak boleh dianggap sudah live.

## File

| File | Fungsi |
|---|---|
| `index.html` | Shell halaman login + admin (daftar ucapan, detail, watchlist) |
| `admin.css` | Desain responsif, termasuk breakpoint HP ≤760px |
| `admin.js` | Logika UI: login/logout, filter, pagination cursor, detail, moderasi, export, watchlist |
| `admin-client.mjs` | Adapter endpoint dari paket handoff, dipakai apa adanya |
| `helpers.mjs` | Fungsi murni: status, validasi watchlist, pesan error, pagination state |
| `fixtures.json` | Fixture dummy dari paket handoff |
| `preview.mjs` | Server preview lokal + mock API in-memory (240 record dummy). **Jangan deploy file ini** |
| `client.test.mjs` | Tes adapter dari paket handoff |
| `admin.test.mjs` | Tes helper, keamanan render, dan integrasi mock preview |

## Preview lokal (fixture, tanpa database)

Butuh Node 18+.

```bash
cd admin/comment-audit
node preview.mjs
# buka http://127.0.0.1:4173/
```

Login fixture: username `admin-fixture`, password `fixture`.
Skenario lain: `locked`/`fixture` menghasilkan 429, `noacl`/`fixture`
menghasilkan 403, password salah menghasilkan 401. Semua data preview dummy,
termasuk 240 ucapan untuk menguji pagination melewati 100 record pertama.
Mock preview hanya di memori proses; restart mengembalikan data awal.

Port lain: `PORT=8080 node preview.mjs`.

## Tes

```bash
cd admin/comment-audit
node --test client.test.mjs admin.test.mjs
```

## Integrasi ke repo utama

1. Salin folder ini ke `admin/comment-audit/` di repo utama, pada origin yang
   sama dengan backend. Endpoint dipanggil relatif ke `/api/comment-admin`;
   tidak ada CORS lintas domain dan tidak ada secret di frontend.
2. `preview.mjs`, `fixtures.json`, dan file `*.test.mjs` adalah alat
   pengembangan lokal. Putuskan saat review apakah ikut masuk repo; jangan
   deploy `preview.mjs` sebagai server produksi.
3. Pastikan routing/hosting menyajikan `index.html`, `admin.css`, `admin.js`,
   `admin-client.mjs`, dan `helpers.mjs` dengan MIME JavaScript yang benar
   untuk `.mjs`.
4. Backend staging, ACL admin, environment server, migration, dan cutover
   dikerjakan pengelola backend setelah review. Frontend ini tidak menjalankan
   migration dan tidak mengakses Supabase langsung.
5. Token sesi hanya hidup di memori (closure adapter). Refresh halaman berarti
   login lagi; tidak ada refresh-token endpoint pada kontrak saat ini.

## Perilaku yang mengikuti kontrak

- Filter `all` / `published` / `held` / `deleted` + toggle watchlist hits;
  cursor pagination direset setiap filter berubah, halaman berikutnya memakai
  `{created_at, id}` record terakhir persis seperti diterima.
- `deleted_at` adalah status utama bila terisi. Publish selalu meminta
  konfirmasi karena ucapan tampil publik lagi, termasuk dari soft-delete.
- Export JSON menyimpan field `record` dari backend; export CSV mengunduh Blob
  apa adanya dari backend.
- Watchlist memakai upsert `(type, value)`; tidak ada hapus permanen dan tidak
  ada hard-delete ucapan.
- Semua data record dirender sebagai teks (`textContent`), bukan HTML mentah.
- 401 membersihkan sesi dan data privat dari layar lalu kembali ke login;
  403/429/503 ditampilkan sebagai pesan yang bisa ditindaklanjuti manual.
  Mutasi moderasi tidak di-retry otomatis saat hasil jaringan tidak pasti;
  daftar dimuat ulang untuk memeriksa status terbaru.

## Keterbatasan

Catatan integrasi Codex: bagian keterbatasan sumber di bawah merupakan laporan
asli MuseAI. Pada integrasi lokal ini, kontrak telah dibandingkan dengan source
backend repo utama dan diuji melalui handler sebenarnya dengan store terisolasi.
Belum ada koneksi database produksi/staging atau deploy.

- Paket yang diterima saat pengerjaan hanya berisi file tingkat atas
  (`README.md`, `API.md`, `CONNECT.md`, `admin-client.mjs`, `fixtures.json`,
  `client.test.mjs`, `FILES.sha256`); folder `reference/` yang disebut
  `FILES.sha256` tidak ikut terunggah, jadi source backend/admin lama tidak
  bisa dibandingkan langsung. Implementasi mengikuti `API.md` + adapter.
- Pengujian memakai fixture/mock lokal, bukan backend sungguhan atau staging.
  Login ACL nyata, origin produksi, enrichment, alert, dan retensi belum diuji.
- Tidak ada total count, pencarian, realtime, atau polling pada kontrak
  backend; UI tidak mengarang fitur tersebut. Jumlah yang ditampilkan adalah
  jumlah yang sudah dimuat untuk filter aktif.
- IP, fingerprint, visitor ID, dan label tamu adalah petunjuk korelasi, bukan
  bukti identitas. Kota dari enrichment adalah perkiraan database IP.
  Source port memang tidak tersedia dari Vercel.

## Perbaikan integrasi lokal setelah menerima ZIP

- Memastikan `[hidden]` tidak ditimpa aturan display pada login/drawer/modal.
- Memasukkan dependensi `.mjs` ke traversal build; hanya lima file runtime admin
  yang masuk output statis, tanpa fixture, mock server, README, atau tes.
- Mengabaikan respons lama setelah pergantian filter/logout/sesi, termasuk error401
  lama yang tidak boleh menghapus sesi login baru. Logout segera membersihkan layar.
- Mencegah publish dari konfirmasi yang masih terbuka saat logout, serta download
  bukti dari sesi lama setelah logout.
- Memperbaiki batas host IPv6 pada validasi CIDR dan pembungkusan teks panjang.
- Menambahkan `runtime.test.mjs` untuk regresi race condition dan adapter ke handler
  backend aktual (database diganti store fixture, tidak ada data produksi).

Jalankan `node --test client.test.mjs admin.test.mjs runtime.test.mjs` dari folder ini.
Tes runtime integrasi membutuhkan repo utama; adapter/helper/mock dapat dijalankan
mandiri. Laporan pemeriksaan ada di `review/museai-integration.md` pada root repo.
