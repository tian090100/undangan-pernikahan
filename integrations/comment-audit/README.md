# Audit log ucapan — Daprita

Status terkini: aktif di produksi sejak28Desember2026; lihat DEPLOYED.md. Catatan
lokal/review pada bagian historis di bawah merekam tahap pengembangan sebelumnya.

## Stack dan cakupan

Repo menggunakan HTML/CSS/JS statis, hosting Vercel, dan tabel Supabase
`public.kokoh_jelita_rsvp`. Tidak ada ORM atau aplikasi Node/React yang perlu diganti.
Audit lama berada di `kokoh_jelita_internal.submission_audit`. Login admin lama
berada di `rexy_registry_private`, dilayani RPC `rexy_registry_admin`.

Revisi ini hanya mengalihkan pengiriman Kokoh–Jelita; invitation lain dan endpoint
hadiahnya tidak diubah. Schema/server baru sudah memiliki `invitation_id`, tetapi
onboarding undangan lain bukan bagian revisi ini. Cloudflare tidak diperlukan dan
DNS/billing Cloudflare tidak disentuh.

## Alur

1. Saat halaman dibuka, `comment-fingerprint.js` memanggil GET `/api/comments`.
   Server mengirim UUID visitor bertanda tangan di cookie first-party Secure,
   HttpOnly, SameSite=Lax, Path=/, umur 180 hari; cookie session tidak memiliki
   Max-Age. Tidak ada fingerprint/canvas pada page view. Jika browser memblokir
   cookie atau menghapus storage, korelasi browser dapat berkurang.
2. Pada submit, canvas/WebGL sementara dihitung di memori. Hanya SHA-256 gabungan
   dan ringkasan layar, viewport, timezone, bahasa, platform yang dikirim. Data
   canvas mentah, hardwareConcurrency/deviceMemory mentah tidak dikirim/disimpan.
   Fingerprint yang gagal/invalid/terlalu besar menjadi null, bukan kegagalan RSVP.
   Tidak ada dependency frontend baru. PGlite hanya devDependency untuk pengujian.
3. POST same-origin `/api/comments` memvalidasi komentar, cookie, metadata, dan
   header IP milik ingress Vercel. IP dari body, `CF-Connecting-IP` yang tak
   terverifikasi, socket proxy, dan `x-forwarded-port` diabaikan. Rantai XFF ambigu
   menjadi null. Deployment yang didukung adalah Vercel langsung, bukan proxy baru.
4. RPC service-only menyimpan komentar + audit + hasil watchlist secara atomik.
   IP/CIDR/visitor/fingerprint/keyword cocok -> held dan is_hidden=true.
   Semua komentar menerima respons 201 dengan bentuk acknowledgement yang sama.
   Tidak ada field status held pada respons publik. Client membaca ulang daftar
   publik, tidak menempelkan acknowledgement private ke daftar ucapan.
5. Enrichment tersedia lewat outbox dan lookup privat saat admin membuka detail.
   Gangguan provider/konfigurasi
   kosong tidak menunda pengiriman komentar. Hit juga langsung ditulis ke server
   log privat. Tanpa kanal notifikasi lama untuk komentar, ini menjadi fallback.

Body HTML tamu di luar satu blok GPS opsional tetap identik, begitu juga field RSVP
dan teks sukses/error. User kemudian secara eksplisit meminta GPS dengan izin;
lihat GPS.md untuk alur opt-in, flag, batas dan pengujiannya. Pemberitahuan privasi
dipertahankan; tidak ada kamera, mikrofon, WebRTC, keylogger atau clipboard.

## Isi migration

`migration.sql` harus di-review dan diuji pada salinan staging terlebih dahulu:

- Menambah `moderation_status` dan `deleted_at` pada RSVP; tidak menghapus komentar
  lama. Hidden lama dipetakan held; komentar lama tanpa audit tetap dapat tampil.
- Memperluas `submission_audit` dengan invitation_id, port/status port, visitor dan
  session UUID, hash/ringkasan fingerprint, Client Hints, Accept-Language, URL slug,
  label `?to=`, hasil watchlist, snapshot enrichment, outbox, dan penanda bukti.
- Menambah tabel private `comment_watchlist`, `comment_admin_access`,
  `moderation_events`, `audit_runtime_settings`, semua default-deny dengan RLS.
- Menambah RPC invoker service-role-only `audit_submit_comment`,
  `audit_comment_admin`, `audit_comment_jobs`, `audit_comment_config`.
- Menyesuaikan trigger audit; UUID submit di-lock agar retry idempotent, dan
  watchlist dievaluasi di transaksi database. Role publik tidak dapat mengirim
  langsung ke tabel setelah cutover, atau membaca/mengubah metadata private.
- Seed watchlist tepat seperti permintaan: IP `27.121.112.176` dan CIDR
  `27.121.112.0/24`, reason `kasus teror customer 27 Des 2026`.

Seluruh SQL tersedia di migration; ini bukan migration yang sudah dijalankan
di Supabase. Tidak ada password, key, token sesi, atau data kasus asli dalam fixture.

## Port dan kekuatan bukti

Vercel yang dipakai tidak mengekspos port sumber pengunjung yang terverifikasi.
`source_port` tetap NULL dan `source_port_status=not_exposed_by_vercel`. Tidak ada
angka port yang dikarang. Request ID, IP dan waktu server UTC tetap dicatat.
Browser cookie/fingerprint/Client Hints dapat dipalsukan; IP dapat dipakai bersama.
Kecocokan merupakan petunjuk moderasi, bukan bukti identitas atau kesalahan orang.
CIDR /24 dapat menahan komentar tamu lain pada jaringan sama: admin perlu meninjau.

## Admin

Halaman `/admin/comment-audit/` hanyalah shell login statis tanpa data privat.
Data, export, moderasi, dan watchlist hanya tersedia setelah otorisasi endpoint
dan pengecekan sesi + ACL SQL. Login memakai akun admin lama; tidak otomatis
memberikan seluruh admin hadiah akses ke komentar.

Setelah review, tentukan username admin yang boleh mengakses, lalu jalankan
sebagai administrator database (bukan dari client):

```sql
insert into kokoh_jelita_internal.comment_admin_access(username,invitation_id)
values ('USERNAME_ADMIN_YANG_DISETUJUI','kokoh-jelita') on conflict do nothing;
```

Halaman menyediakan filter held/deleted/published dan watchlist hits, pagination
100 baris, detail teknis, export satu komentar CSV/JSON, hide/publish, soft-delete,
dan pengelolaan watchlist. Token hanya di memori halaman; reload/logout mengakhiri
akses lokal. Backend menolak sesi kedaluwarsa atau tanpa ACL. CSV menetralkan
formula injection. Audit/log asli tidak ditampilkan di endpoint publik.

## Konfigurasi server

Isi hanya di environment server, jangan di client atau Git:

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY` (format server key baru; disarankan)
- `SUPABASE_SERVICE_ROLE_KEY` (fallback JWT lama jika secret key baru tidak diisi)
- `AUDIT_COOKIE_SECRET` (minimal 32 karakter acak; ubah hanya saat rotasi terencana)
- `AUDIT_LOG_ENABLED` (opsional, default true; false mematikan metadata/watchlist baru)
- `AUDIT_GPS_ENABLED` (default false; true mengizinkan fitur GPS opt-in yang diminta kemudian)
- `AUDIT_PUBLIC_ORIGINS` (opsional; default dua origin produksi daprita)
- `AUDIT_IP_PROVIDER` (opsional: `ipwhois` atau `ipinfo`)
- `AUDIT_IP_API_KEY` (kosong untuk ipwhois gratis; wajib untuk provider ipinfo)
- `AUDIT_ALERT_WEBHOOK_URL` (opsional; belum ada kanal komentar existing)
- `AUDIT_ALERT_WEBHOOK_TOKEN` (opsional)
- `CRON_SECRET` (melindungi pemrosesan outbox/cleanup)

Provider enrichment hanya dua host yang ditetapkan server; URL provider arbitrary
tidak diterima dari tamu. Alert webhook HTTPS hanya ke kanal admin yang nanti
disetujui. Flag VPN/proxy tetap null bila provider tidak memberi datanya, bukan
dianggap false. Snapshot provider tidak dijadikan bukti lokasi presisi.

Perubahan env di Vercel biasanya memerlukan deployment baru. Untuk kill switch
langsung tanpa deployment, jalankan di database administratif:

```sql
update kokoh_jelita_internal.audit_runtime_settings set enabled=false where singleton;
-- Aktifkan lagi dengan enabled=true. Setting ini dibaca setiap GET/POST baru.
```

Saat flag off, komentar tetap disimpan, tetapi tidak ada audit/watchlist baru;
data audit lama tidak dihapus. Cookie tetap berfungsi untuk sesi/idempotency.

## Outbox, alert dan retensi

Vercel config lokal mengusulkan cron sekali sehari `0 3 * * *` (UTC), kompatibel
dengan batas Hobby. Satu batch memproses maksimum tiga job; backlog memerlukan
trigger tambahan terautentikasi atau jadwal lebih sering pada paket yang mendukung.
Jadi notifikasi webhook/outbox tidak dijanjikan real-time pada jadwal gratis.
Lookup saat detail admin dibuka tidak perlu menunggu cron (lihat IP-ENRICHMENT.md).
Hit tetap langsung ada di admin dan server log saat submit. Tidak menambahkan
Telegram/email baru atau mengirim pesan ke pihak luar selama pengembangan.

Job menggunakan lease, retry maksimum tiga kali, dan timeout provider. Cleanup
menghapus audit biasa berumur >90 hari; komentar aslinya tetap ada. Audit yang
`evidence_preserved=true` tidak dibersihkan. Flag ini otomatis aktif untuk hidden
lama, hit baru, hide/soft-delete admin. Ini mempertahankan bukti kasus yang diminta.
Pelepasan bukti perlu keputusan pengelola; setelah dilepas, cleanup 90 hari berlaku.

Jika cron belum diaktifkan setelah review, query manual minimum:

```sql
delete from kokoh_jelita_internal.submission_audit
where received_at < now()-interval '90 days' and not evidence_preserved;
```

Jangan menaruh secret cron di URL/query string. Gunakan header Authorization dari
server terjadwal. Tidak ada cleanup yang dijalankan pada produksi saat pengerjaan.

## Pengujian lokal aman

```text
cd integrations/comment-audit
npm ci --ignore-scripts
npm test
npm run check
npm run test:db
```

PGlite adalah PostgreSQL WASM terisolasi dengan pgcrypto, role/RLS, schema lama
berbasis fixture, migration baru dan RPC sebenarnya. Seluruh data berada di memori
dan dibuang sesudah tes. Tidak ada koneksi Supabase produksi, data pelanggan,
komentar teror publik, atau enrichment/alert sungguhan pada pengujian.

Pengujian manual staging setelah review:

1. Buat salinan staging schema + akun fixture; terapkan migration di sana.
2. Beri ACL hanya pada admin fixture, isi env staging, gunakan domain preview pada
   `AUDIT_PUBLIC_ORIGINS`. Jangan salin kredensial/data kasus produksi ke fixture.
3. Buka undangan: periksa cookie HttpOnly/Secure/Lax dan tidak ada prompt baru.
4. Kirim ucapan sopan `uji normal` -> tampil, acknowledgement sukses biasa.
5. Tambahkan keyword watchlist `uji tahan`, lalu kirim ucapan sopan yang mengandung
   frasa tersebut -> respons sama, tidak tampil publik, ada audit + alasan di admin.
   Jangan menyetel IP dari payload/header browser untuk memalsukan IP Vercel.
6. Buat provider enrichment gagal -> submit tetap sukses; job failed/retry di server.
7. Akses list/export tanpa login, sesi palsu, sesi expired atau tanpa ACL -> ditolak.
8. Unduh CSV/JSON; soft-delete fixture -> bukti tetap dapat diekspor. Uji retensi
   pada baris fixture >90 hari; evidence-preserved harus tetap ada.
9. Pastikan komentar lama tanpa audit tetap tampil; uji desktop/HP dan pagination.

## Release dan batas verifikasi

Tidak ada commit/push/deploy atau migration produksi pada revisi ini. File
`PRODUCTION.md`, `production-pages.json`, `scripts/build-production.cjs`,
`scripts/test-production.cjs`, `vercel.json`, dan `dist-production/` sudah ada
sebagai file lokal untracked sebelum tugas ini. Perubahan config/build di revisi
ini masih usulan review, bukan konfigurasi dashboard Vercel yang telah diverifikasi.
Manifest lokal sebelumnya hanya menargetkan Kokoh–Jelita; jangan gunakan manifest
itu untuk menggantikan release seluruh undangan tanpa memulihkan allowlist lengkap.

API baru sengaja berada di `api/`, bukan disalin ke direktori statis. Build hanya
mengizinkan tiga function yang disebutkan, dan server helpers/SQL tidak boleh
masuk output publik. Validasi deployment bundling Node Functions/outputDirectory
masih perlu Vercel preview setelah persetujuan; build statis saja tidak membuktikannya.

Migration mencabut INSERT anonymous untuk menutup bypass. Cutover harus bersama
deployment API + frontend yang sudah teruji; tab lama yang masih memuat JS lama
perlu refresh. Jangan jalankan migration itu sendirian pada produksi. Backup
schema/data terlebih dahulu dan pertahankan akses administratif untuk forward fix.

Fase 2 tidak dipaksakan: tautan tamu sekarang hanya `?to=`, bukan token terverifikasi.
Nama pada query dicatat sebagai data yang dikirim client, bukan identitas terpercaya.

Tidak ada konfigurasi lint atau TypeScript root pada repo ini. `npm run check`
menjalankan pemeriksaan sintaks dan invariant body HTML, bukan klaim ESLint/tsc.
Suite produksi lama mengharapkan undangan Lizwan/Dani/Tanjung di luar manifest lokal,
sehingga hasil lengkapnya harus dilaporkan terpisah dari suite fitur audit baru.

Konfigurasi gratis dan perubahan endpoint terbaru dijelaskan di `IP-ENRICHMENT.md`.
Angka pemeriksaan di bagian historis di bawah berlaku pada revisi awal; hasil revisi
enrichment dicatat pada dokumen tersebut.

## Hasil pemeriksaan revisi lokal

- Unit/handler/browser: 20/20 lulus.
- Migration, RLS, dan RPC pada PostgreSQL PGlite terisolasi: 22/22 lulus.
- Pemeriksaan sintaks 11 script dan invariant body HTML tamu: lulus.
- Build statis: lulus, 2 halaman dan 29 file.
- Suite produksi lama: 10/13 lulus; 3 gagal karena halaman Lizwan, Dani, dan
  Tanjung tidak ada dalam manifest lokal yang sebelumnya hanya memuat Kokoh–Jelita.
- Tidak tersedia konfigurasi ESLint/typecheck TypeScript; keduanya tidak dijalankan.
- Preview visual browser lokal belum terverifikasi: browser tidak dapat menjangkau
  server localhost (timeout). Server fixture telah dihentikan. Pengujian HP dan
  bundling Vercel Functions tetap perlu preview staging setelah review.
- Tidak ada file staged; HEAD tetap 5c50036. Tidak ada commit/push/deploy atau
  migration database produksi pada pekerjaan ini.
