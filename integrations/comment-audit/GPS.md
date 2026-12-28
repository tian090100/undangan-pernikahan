# GPS opsional dengan persetujuan

Status terkini: aktif di produksi, lihat DEPLOYED.md. Status belum deploy pada
catatan tahap pengembangan di bawah bersifat historis.

User secara eksplisit meminta GPS dan mengizinkan browser meminta izin. Ini
menggantikan batasan awal tanpa GPS hanya untuk fitur opt-in yang dijelaskan di sini.
Belum deploy, mengubah database produksi, atau mengaktifkan pencatatan tamu nyata.

## Alur tamu

- Form ucapan tidak lagi menampilkan blok penjelasan lokasi, tombol
  `Setuju & bagikan lokasi`, status lokasi, atau paragraf keamanan panjang.
  Yang tersisa satu baris kecil: “Data teknis dicatat untuk keamanan buku
  tamu.” Baris ini masih dapat diubah pengelola.
- Prompt izin lokasi browser dipicu sekali saat tamu klik `Buka Undangan`,
  bukan saat page load dan bukan dari form. Prompt browser adalah langkah
  persetujuannya; menolak, timeout, atau sensor tidak tersedia tidak
  menghalangi membuka undangan maupun mengirim ucapan.
- Satu koordinat perangkat diperoleh dengan getCurrentPosition, timeout
  10 detik, maximumAge0. Tidak memakai watchPosition, pelacakan berulang,
  storage lokal, atau lookup pihak ketiga. Tidak ada koordinat
  default/contoh/fallback: koordinat hanya berasal dari callback geolocation
  sesi/perangkat yang sama, lengkap accuracy dan timestamp capture.
- Koordinat hanya di memori sampai submit dan tidak dikirim ke server hanya
  karena tamu membuka undangan. Payload lokasi baru dikirim bersama ucapan;
  dibersihkan setelah konfirmasi sukses. Lokasi lebih dari 5 menit tidak
  dikirim apa adanya: saat submit, posisi hanya diperbarui diam-diam bila
  izin browser sudah granted, sehingga submit tidak memicu prompt kedua.
  Coba ulang komentar yang sama tetap idempotent dan mempertahankan metadata
  kiriman pertama, bukan memperbarui lokasi diam-diam.

## Penyimpanan dan admin

Server flag `AUDIT_GPS_ENABLED=true` serta audit enabled harus aktif. GET konfigurasi
memberi gpsEnabled untuk pemicu klik Buka Undangan; server mengabaikan GPS jika
flag tidak aktif. Jika flag mati, tidak ada prompt dan ucapan tetap dapat dikirim.

Payload tervalidasi membutuhkan consent=true, purpose=guestbook_security,
notice_version=gps-v1 (tetap dipertahankan agar kompatibel dengan constraint
database produksi; menaikkan versi pemberitahuan memerlukan migration
constraint terlebih dahulu), latitude/longitude finite dalam batas, accuracy_m0..100000,
dan captured_at UTC segar. Payload berlebih/invalid menjadi null, bukan gagal submit.
Server hanya menyimpan field whitelist dan source=browser_geolocation.

Migration lokal menambah JSONB `gps` di submission_audit, bukan tabel RSVP publik.
Admin/export privat menampilkan koordinat, perkiraan akurasi meter, waktu capture,
versi pemberitahuan dan tujuan persetujuan. Respons kiriman/public list tidak memuat
GPS. Komentar lama tetap ada dengan gps=null. Retensi dan evidence hold mengikuti
audit; fitur ini tidak menciptakan koordinat untuk ucapan historis.

Browser geolocation dapat memakai satelit, Wi-Fi atau jaringan. Presisi bergantung
perangkat/izin, dan data client dapat dipalsukan. Ini bukan bukti identitas atau
jaminan alamat rumah; accuracy_m juga laporan browser, bukan verifikasi server.
Pengelola tidak diberi tautan peta otomatis yang mengirim koordinat ke pihak ketiga.

## File dan uji

- wedding/kokoh-jelita/guest-location.js; baris privasi kecil di index.html
  (guest-location.css dihapus bersama panelnya).
- wishes.js mengirim GPS opsional; fingerprint helper mengekspos gpsEnabled saja.
- gps.cjs, server.cjs, migration.sql, detail admin dan export privat.
- gps-ui-fragment.html adalah snapshot baris privasi yang disetujui. Check
  membuktikan body di luar baris ini tetap identik dengan rilis pra-audit dan
  panel GPS tidak dirender; bukan klaim tidak ada perubahan UI.

Test backend/browser GPS mencakup tidak ada prompt saat pageview, prompt sekali
saat klik Buka Undangan, izin ditolak, flag mati, posisi kedaluwarsa yang hanya
diperbarui bila izin sudah granted, callback terlambat setelah clear, panel
tidak tampil, validasi dan respons publik tanpa GPS.
29pemeriksaan PostgreSQL terisolasi lulus, termasuk GPS privat/export dan data lama.
18script syntax/invariant dan15tes produksi/output/share lulus. Build25halaman,
233file,179.03MiB. Admin regression terpisah lulus; belum ada uji izin GPS nyata di
perangkat fisik, atau deployment/staging. Browser permission nyata harus diuji
oleh tamu uji yang bersedia, bukan merekam lokasi pengelola otomatis.

Rilis tetap mengikuti RELEASE.md. Vercel sedang menunggu login/2FA pengelola;
jangan menerapkan migration sendirian sebelum backend baru siap cutover.
