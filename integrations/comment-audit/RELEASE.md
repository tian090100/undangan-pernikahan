# Production release — audit ucapan

Build: `node scripts/build-production.cjs`. Test output:
`node --test scripts/test-production.cjs scripts/test-lizwan-share.cjs scripts/test-natal-variants.cjs scripts/test-comment-admin-build.cjs`.

Manifest mencakup semua template HTML root yang sudah tracked, lima undangan
pelanggan, tiga showcase, admin audit, dan halaman Rexy legacy yang masih menjadi
base URL undangan aktif. Build mengikuti base href dan referensi modul .mjs.
Hanya asset runtime yang reachable disalin; source backend, SQL, dokumen pelanggan,
file environment, tes, fixture dan mock preview tidak disajikan sebagai static.
Pengecualian legacy terbatas pada Rexy yang sudah publik, bukan seluruh folder draft.

API Node di api/ dibundel Vercel secara terpisah dan tidak disalin ke static output.
Pastikan proyek Vercel menggunakan konfigurasi outputDirectory dan buildCommand
ini sebelum deployment. Folder review/handoff/dist/node_modules/secret lokal di-ignore
Git. Jangan menggunakan git add .; pilih file sumber rilis dengan sengaja.

## Urutan cutover

1. Pastikan akses Vercel, project/domain yang benar, konfigurasi env server, dan
   snapshot deployment lama untuk rollback sebelum mengubah database.
2. Cadangkan seluruh RSVP dan audit asli di schema privat, dengan metadata jumlah,
   ID, is_hidden, dan hash isi sebelum migration; jangan masukkan backup ke Git.
3. Build production staged tanpa mengalihkan domain. Uji bundling API, static .mjs,
   auth dan data lama; jangan membuat ucapan publik untuk smoke test.
4. Terapkan migration teruji bersama cutover terkoordinasi. Migration menutup
   INSERT anonymous lama; tab frontend lama perlu refresh. Jangan terapkan SQL
   sendirian sebelum API baru siap menerima kiriman.
   Pada rilis bertahap, phase one memuat schema/RPC dari migration tanpa baris
   REVOKE INSERT terakhir. Setelah API produksi terverifikasi, phase two menerapkan
   REVOKE tersebut. Ini mempertahankan jalur lama selama perpindahan, lalu menutup
   bypass anonymous dengan kondisi akhir yang sama seperti migration sumber.
5. Buat akun pengelola daprita dan ACL khusus kokoh-jelita. Jangan memberi akses
   audit Kokoh–Jelita kepada akun customer lama rexyindah. Kredensial hanya dibagikan
   privat kepada pengelola; tidak ada password/service key di frontend atau Git.
6. Promosikan deployment, periksa semua URL undangan, kesamaan body HTML Kokoh–Jelita,
   jumlah/ID/isi/hidden ucapan lama, penolakan auth anonim, login admin, export, dan
   enrichment. Uji submit hanya dengan fixture held privat jika diperlukan.
7. Verifikasi issue keamanan, cookie, service-role ACL dan cache response. Catat
   revisi dan deployment ID; jangan klaim aktif sebelum pemeriksaan live berhasil.

Env backend dan perilaku enrichment dijelaskan di README.md dan IP-ENRICHMENT.md.
Provider ipwhois gratis tanpa key; status hosting tetap terpisah. Tidak melakukan
upgrade paket atau membuat branch database berbayar.
