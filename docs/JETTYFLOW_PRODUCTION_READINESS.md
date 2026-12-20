# JETTYFLOW — Production Readiness

Status: **BELUM SIAP**. Dokumen ini mencatat syarat yang harus dipenuhi; tidak ada deployment Production yang dilakukan atau disiapkan tanpa persetujuan pemilik.

| Syarat                                                                 | Status   | Catatan                                                                    |
| ---------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------- |
| Tidak ada temuan Critical/High terbuka **di lingkungan yang berjalan** | BELUM    | F-1 dan T3-12 sudah diperbaiki di 0008, tetapi 0008 belum aktif di Preview |
| Medium/Low terdokumentasi dan diterima pemilik                         | SEBAGIAN | Lihat Security Audit; F-4, T3-06b, T3-11 menunggu keputusan                |
| Pengaturan Supabase Auth diperiksa                                     | BELUM    | 11 butir, perlu pemilik                                                    |
| Perubahan terverifikasi di Preview                                     | BELUM    | Branch keamanan dan tampilan belum digabung ke `dev`                       |
| Uji penerimaan operasional dengan pesan asli                           | BELUM    | Korpus pesan asli belum tersedia                                           |
| Android diuji di HP fisik                                              | BELUM    | Butuh HP cadangan + nomor uji; tidak boleh di HP operasional               |
| Backup dan pemulihan database Production diverifikasi                  | BELUM    | Tidak bisa diperiksa: tidak ada akses Production (dan memang tidak boleh)  |
| Rencana deployment + rollback Production tertulis                      | BELUM    | Disusun setelah Preview terverifikasi                                      |
| Status migration Production diketahui                                  | BELUM    | Production belum pernah diperiksa; perlu akses baca-saja yang disetujui    |
| Persetujuan eksplisit pemilik                                          | BELUM    | —                                                                          |

## Urutan yang disarankan

1. Pemilik menyetujui 0008 di Preview → dijalankan dengan snapshot sebelum/sesudah dan uji serangan.
2. Gabung branch keamanan + tampilan ke `dev` → cek Preview di HP Android.
3. Pemilik memeriksa Supabase Auth.
4. Phase 4 (halaman operasional) + uji dengan pesan operasional asli (diberi tanda data uji).
5. Uji HP fisik (HP cadangan).
6. Baru kemudian rencana Production: cek status migration Production, backup, langkah rollback, jendela waktu, persetujuan.
