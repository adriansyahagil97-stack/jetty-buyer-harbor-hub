# JETTYFLOW — UI/UX Audit (sebelum redesign)

Diperiksa pada `dev @ c99d570`, 20-12-2026.

## Yang sudah baik (dipertahankan)

- Bahasa Indonesia konsisten; waktu selalu `WITA (BERAU)`, DD-MM-YYYY, 24 jam (`src/lib/wita.ts`).
- Label "Perusahaan", bukan "Buyer", di menu dan halaman (dicek tes `permissions.test.ts`).
- Menu disaring per peran; halaman yang belum ada ditandai "Segera", bukan tautan mati.
- Daftar aktivitas sudah punya pencarian (BG, TB, nomor sandar, kode), filter Perusahaan/Jetty/status, dan tampilan kartu di HP (`mobile-card-list.tsx`).
- Status kosong dan gagal muat sudah ada di sebagian besar halaman (`data-states.tsx`).
- Laporan Daily Activity disusun dari event tersimpan, bisa disalin.

## Masalah yang ditemukan

| #    | Masalah                                                                                                                                                                                                          | Dampak                                                 |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| U-01 | Beranda hanya berisi sambutan + data akun, tanpa angka operasional                                                                                                                                               | Pengguna harus membuka daftar untuk tahu kondisi jetty |
| U-02 | Palet hijau terang (#15803D) + sidebar hijau penuh + huruf condensed lebar                                                                                                                                       | Kesan "admin template", kurang tenang untuk kerja lama |
| U-03 | Menu dikelompokkan "Operasional / Data Master / Administrasi", berbeda dengan struktur yang diminta                                                                                                              | Modul otomatisasi tidak terlihat sebagai satu kelompok |
| U-04 | Lonceng Review menulis "Halaman Review Queue tersedia pada tahap berikutnya" padahal halamannya sudah ada                                                                                                        | Informasi salah                                        |
| U-05 | Tidak ada halaman About dan atribusi pembuat                                                                                                                                                                     | Identitas produk belum jelas                           |
| U-06 | Daily Activity Report hanya ada per aktivitas (di detail), belum per tanggal untuk semua aktivitas                                                                                                               | Laporan harian gabungan belum bisa dibuat              |
| U-07 | Tidak ada Live Operations, Audit Trail, Users & Permissions, Settings                                                                                                                                            | Fitur yang diminta belum ada                           |
| U-08 | Pesan Masuk sudah menampilkan daftar pesan terakhir (status, baris pertama, ringkasan hasil), tetapi belum ada tampilan detail per pesan: teks asli lengkap, field hasil bacaan, dan hasil validasi berdampingan | Sulit memeriksa beda teks sumber dan hasil bacaan      |

U-01 s.d. U-05 dikerjakan di Phase 3 (lihat `JETTYFLOW_UI_UX_IMPLEMENTATION.md`). U-06 s.d. U-08 adalah Phase 4.
