# Status rilis produksi — 28 Desember 2026

Backend audit, admin dan enrichment IP gratis telah aktif pada daprita.web.id.
GPS perangkat bersifat opt-in dan membutuhkan persetujuan tamu; tidak dipanggil
saat halaman dibuka. Field RSVP dan isi/desain di luar blok GPS tetap sama.

- Admin: https://www.daprita.web.id/admin/comment-audit/
- Undangan: https://www.daprita.web.id/wedding/kokoh-jelita/
- Akun pengelola: daprita. Kredensial diserahkan privat, tidak berada di repo.
- Kode aplikasi rilis: 5b610d9000119fe70f515db3d5f1ec004ad9d318.
- Kunci server disimpan sebagai Secret pada Vercel, bukan frontend/Git.

Schema/RPC diterapkan dalam dua migration: comment_audit_security_mvp_phase_one
dan comment_audit_close_legacy_ingress. Cadangan data/policy/trigger lama disimpan
dalam schema privat sebelum perubahan; seluruh data lama diverifikasi identik.
INSERT anonymous langsung telah ditutup; pengiriman baru lewat /api/comments.
Tab undangan yang terbuka dengan script lama perlu dimuat ulang sebelum mengirim.

Pemeriksaan produksi baca-saja17 langkah lulus (login, akses, export dan semua
customer routes). Setelah izin eksplisit,25 pemeriksaan end-to-end lulus dengan
satu fixture privat held: submit, cookie/ID, penolakan publik viaRLS, enrichment
dengan kota+operator, exportJSON/CSV dan soft-delete. Keyword fixture dinonaktifkan;
ucapan fixture tidak pernah tampil publik. Tidak mengambil GPS nyata selama uji.

Pemeriksaan keamanan Supabase tidak melaporkan temuan warning/critical pada saat
rilis. Ini bukan jaminan keamanan absolut. IP/visitor/fingerprint/GPS adalah data
korelasi, bukan bukti identitas; data GPS client dapat salah atau dimanipulasi.

Enrichment dipicu saat detail admin dibuka jika belum ada snapshot sukses, serta
melalui outbox. Cron gratis berjalan harian; notifikasi cron bukan realtime. Provider
gratis tidak menyediakan flag VPN/proxy; nilai tidak diketahui tetap null.

Panduan teknis: README.md, API contract historis di paket handoff, GPS.md,
IP-ENRICHMENT.md dan RELEASE.md. Status lokal/review pada dokumen historis sudah
digantikan catatan rilis ini. Jangan menerapkan ulang migration awal ke produksi.
