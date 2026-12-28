# GPS opsional dengan persetujuan

Status terkini: aktif di produksi, lihat DEPLOYED.md. Status belum deploy pada
catatan tahap pengembangan di bawah bersifat historis.

User secara eksplisit meminta GPS dan mengizinkan browser meminta izin. Ini
menggantikan batasan awal tanpa GPS hanya untuk fitur opt-in yang dijelaskan di sini.
Belum deploy, mengubah database produksi, atau mengaktifkan pencatatan tamu nyata.

## Alur tamu

- Satu blok tambahan di form ucapan menjelaskan tujuan keamanan, akses privat
  pengelola, retensi90hari dan pengecualian bukti kasus. Bagian undangan lain sama.
- Tombol `Setuju & bagikan lokasi` adalah pilihan terpisah; bukan syarat membuka
  undangan, melihat lokasi acara, atau mengirim ucapan. Tidak ada prompt saat pageview.
- Sesudah klik, browser meminta izin (atau memakai izin sebelumnya). Satu koordinat
  perangkat diperoleh dengan getCurrentPosition, timeout10detik, maximumAge0.
  Tidak memakai watchPosition, pelacakan berulang, storage lokal, atau lookup pihak ketiga.
- Koordinat hanya di memori sampai submit. Tombol batalkan menghapusnya, termasuk
  mengabaikan callback yang datang terlambat. Izin ditolak/error tidak memblokir RSVP.
- Tidak ada request lokasi ke server pada klik tombol. Payload lokasi baru dikirim
  bersama ucapan jika bersedia; dibersihkan setelah konfirmasi sukses. Lokasi lebih
  dari5menit tidak dikirim. Coba ulang komentar yang sama tetap idempotent dan
  mempertahankan metadata kiriman pertama, bukan memperbarui lokasi diam-diam.

## Penyimpanan dan admin

Server flag `AUDIT_GPS_ENABLED=true` serta audit enabled harus aktif. GET konfigurasi
memberi gpsEnabled untuk tombol; server mengabaikan GPS jika flag tidak aktif.
Jika flag mati, tombol menjelaskan GPS belum tersedia dan ucapan tetap dapat dikirim.

Payload tervalidasi membutuhkan consent=true, purpose=guestbook_security,
notice_version=gps-v1, latitude/longitude finite dalam batas, accuracy_m0..100000,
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

- wedding/kokoh-jelita/guest-location.js + .css; blok opt-in di index.html.
- wishes.js mengirim GPS opsional; fingerprint helper mengekspos gpsEnabled saja.
- gps.cjs, server.cjs, migration.sql, detail admin dan export privat.
- gps-ui-fragment.html adalah snapshot blok yang disetujui. Check membuktikan body
  di luar blok ini tetap identik dengan HEAD; bukan klaim tidak ada perubahan UI.

33tes backend/browser GPS lulus, termasuk tidak ada prompt saat pageview, izin
ditolak, flag mati, batal/callback terlambat, validasi dan respons publik tanpaGPS.
29pemeriksaan PostgreSQL terisolasi lulus, termasuk GPS privat/export dan data lama.
18script syntax/invariant dan15tes produksi/output/share lulus. Build25halaman,
233file,179.03MiB. Admin regression terpisah lulus; belum ada uji izin GPS nyata di
perangkat fisik, atau deployment/staging. Browser permission nyata harus diuji
oleh tamu uji yang bersedia, bukan merekam lokasi pengelola otomatis.

Rilis tetap mengikuti RELEASE.md. Vercel sedang menunggu login/2FA pengelola;
jangan menerapkan migration sendirian sebelum backend baru siap cutover.
