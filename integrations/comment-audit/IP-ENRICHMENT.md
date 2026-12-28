# Enrichment IP gratis

Status terkini: aktif di produksi dengan provider ipwhois gratis, lihat DEPLOYED.md.
Catatan belum deploy di bawah merekam tahap pengembangan sebelumnya.

Belum commit/push/deploy atau menjalankan SQL pada database produksi. Halaman tamu
dan pengiriman ucapan tidak berubah. Konfigurasi server belum dipasang di Vercel.

## Provider dan biaya

Pilihan: endpoint HTTPS gratis `ipwho.is`, milik ipwhois.io, bukan ipwho.org.
Dokumentasi resmi yang diperiksa saat pengerjaan menyebut 1.000 request/hari per
IP pemanggil, penggunaan komersial diperbolehkan, tanpa signup/key/kartu. Kuota
berlebih mengembalikan429; tidak ada fallback ke layanan berbayar atau upgrade.
Biaya provider pada konfigurasi ini $0. Batas/biaya hosting Vercel terpisah.

- https://ipwhois.io/documentation
- https://ipwhois.io/pricing
- https://ipwhois.io/terms

Server env saat aktivasi setelah review:

```dotenv
AUDIT_IP_PROVIDER=ipwhois
AUDIT_IP_API_KEY=
```

`.env.example` adalah contoh, tidak otomatis dimuat dan bukan env produksi.
Provider kosong/tidak dikenal tetap dilewati. Tidak mendaftar akun atau menyetujui
langganan berbayar pada pekerjaan ini.

## Kapan terlihat di admin

1. Komentar tetap disimpan lebih dahulu, tanpa menghubungi provider saat submit.
2. Membuka detail audit otomatis memanggil POST `/api/comment-admin`:
   `{action:"enrich",token:"<session>",id:"<comment UUID>"}`.
3. Server memvalidasi sesi/ACL melalui RPC export yang ada, mengambil IP tersimpan
   dari audit, mengabaikan IP dari payload, lalu melakukan lookup dengan timeout4s.
4. Response200 `{enrichment:{...}}` mengisi kota/region/negara, ISP, ASN, provider,
   snapshot_at. Daftar yang sudah dimuat ikut diperbarui, tanpa reload halaman.
5. Snapshot disimpan pada audit sehingga list berikutnya/export bukti memuat hasil.
   Snapshot done dipertahankan; lookup gagal kemudian tidak menimpa bukti sukses.

Status/skema kegagalan: `{status:"failed",reason:"provider_unavailable"|"rate_limited",
retry_after:"<UTC>"}`; skipped untuk IP tidak ada/private/reserved/provider nonaktif.
Metadata kosong tetap kosong, bukan lokasi yang diarang. VPN/proxy selalu null
pada implementasi gratis ini; tidak ada koordinat, alamat, GPS atau data canvas.
Tidak mengirim nama/isi komentar/browser ID/token admin ke provider, hanya IP target.

Hanya admin berizin boleh lookup/export; caller anonim401 tanpa request provider.
ID tidak ada404; ID invalid400; DB/config503; provider gagal tetap200 dengan status
failed/skipped. Endpoint ini bukan proxy lookup IP publik. Tidak ada polling dan
tidak ada lookup semua record saat list dibuka; buka detail untuk memicu lookup
baru jika belum diproses oleh cron. Export sendiri tidak memicu lookup.

## Cache, kuota, dan batas

- Cache warm instance per IP/provider: hasil sukses24jam, gagal15menit; maksimal
  1.000 entry. Snapshot done per komentar disimpan mengikuti retensi audit90hari
  atau evidence hold. Ini snapshot historis, bukan janji lokasi terkini.
- Persisted retry_after mencegah detail yang sama terus meminta provider saat gagal.
- 429 mengikuti Retry-After, fallback24jam jika header tidak valid. Tidak berpindah
  server/provider untuk menghindari kuota. Cache/breaker warm instance bukan kuota
  global lintas worker/restart; provider tetap menegakkan batas aslinya.
- Enrichment/alert outbox harian tetap ada. Snapshot yang sudah done tidak ditimpa
  oleh hasil job berikutnya. Alert cron masih mengikuti jadwal, bukan realtime.
- Infrastruktur/CDN, VPN, seluler, atau IP bersama bisa menghasilkan kota perkiraan
  yang meleset; hasil bukan identitas atau alamat rumah pengirim.

## File dan SQL

`ip-enrichment.cjs` berisi provider/cache/filter IP dan whitelist hasil.
`server.cjs` menambah action enrich; `migration.sql` menambah cabang service-only
`save_enrichment` dalam RPC admin berizin dan mempertahankan snapshot sukses pada
job finish. Tidak menambah tabel baru. Migration utama masih belum diterapkan;
jangan re-run seluruh migration pada database yang sudah pernah menerapkannya.
Staging semacam itu perlu update fungsi yang direview terpisah.

Admin memakai adapter `enrich(id)` dan lookup saat openDetail, dengan penolakan
respons dari sesi lama setelah logout. Preview lokal hanya mock, tidak memanggil
provider dan tidak menampilkan data IP tamu sungguhan. Handoff ZIP lama tetap
snapshot kontrak sebelum tambahan action ini.

## Pemeriksaan

Pengujian provider memakai mock, termasuk HTTPS tanpa key, cache,429/Retry-After,
timeout, IP tidak cocok, IP private/reserved, field whitelist, auth sebelumlookup,
dan snapshot gagal/sukses. PGlite memeriksa penyimpanan privat, validasi status,
otorisasi dan pemeliharaan snapshot. Tes UI memeriksa hasil lookup serta logout.
Satu smoke test sungguhan memakai IP publik contoh 8.8.8.8 berhasil mengembalikan
Google LLC, ASN15169, San Jose/California/United States; bukan data kasus pelanggan.

Hasil revisi: 28 tes backend,16 tes admin,26 pemeriksaan PostgreSQL terisolasi,
15 script syntax/invariant dan build statis +2 tes output lulus. ESLint/TypeScript
tidak tersedia. Kegagalan manifest suite produksi lama tidak diperbaiki/diuji ulang
pada revisi ini; lihat laporan integrasi sebelumnya.

Belum diuji pada database staging/Vercel live; tidak ada data pelanggan yang dikirim
ke provider pada pengerjaan ini. Preview visual browser sebelumnya terbatas akses
localhost; tidak diklaim telah diverifikasi visual kembali pada revisi ini.
