# JETTYFLOW — Production Readiness

Status: **BELUM SIAP**. Dokumen ini mencatat syarat yang harus dipenuhi; tidak ada deployment Production yang dilakukan atau disiapkan tanpa persetujuan pemilik.

| Syarat                                                                 | Status      | Catatan                                                                                  |
| ---------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------- |
| Tidak ada temuan Critical/High terbuka **di lingkungan yang berjalan** | PREVIEW: YA | 0008 aktif di Preview 20-12-2026; F-1 dan T3-12 tertutup dan diuji. Production belum     |
| Medium/Low terdokumentasi dan diterima pemilik                         | SEBAGIAN    | Lihat Security Audit; F-4, T3-06b, T3-11 menunggu keputusan                              |
| Pengaturan Supabase Auth diperiksa                                     | BELUM       | 11 butir, perlu pemilik; pendaftaran publik masih terbuka (AUTH-01); MFA Admin (AUTH-03) |
| CSP, dependency tooling, CI                                            | BELUM       | SEC-01                                                                                   |
| Perubahan terverifikasi di Preview                                     | YA          | `dev @ c045a7e` + 0008; lihat `JETTYFLOW_PREVIEW_MIGRATION_0008.md`                      |
| Uji penerimaan operasional dengan pesan asli                           | BELUM       | Korpus pesan asli belum tersedia                                                         |
| Android diuji di HP fisik                                              | BELUM       | Butuh HP cadangan + nomor uji; tidak boleh di HP operasional                             |
| Backup dan pemulihan database Production diverifikasi                  | BELUM       | Tidak bisa diperiksa: tidak ada akses Production (dan memang tidak boleh)                |
| Rencana deployment + rollback Production tertulis                      | BELUM       | Disusun setelah Preview terverifikasi                                                    |
| Status migration Production diketahui                                  | BELUM       | Production belum pernah diperiksa; perlu akses baca-saja yang disetujui                  |
| Persetujuan eksplisit pemilik                                          | BELUM       | —                                                                                        |

## Urutan yang disarankan

1. ~~Pemilik menyetujui 0008 di Preview → dijalankan dengan snapshot sebelum/sesudah dan uji serangan.~~ Selesai 20-12-2026.
2. ~~Gabung branch keamanan + tampilan ke `dev`~~ Selesai 20-12-2026 → pemilik cek Preview di HP Android setelah login.
3. Pemilik memeriksa Supabase Auth; tutup pendaftaran publik; evaluasi MFA Admin; CSP/dependency/CI (persetujuan terpisah).
4. Phase 4 (halaman operasional) + uji dengan pesan operasional asli (diberi tanda data uji).
5. Uji HP fisik (HP cadangan).
6. Baru kemudian rencana Production: cek status migration Production, backup, langkah rollback, jendela waktu, persetujuan.
