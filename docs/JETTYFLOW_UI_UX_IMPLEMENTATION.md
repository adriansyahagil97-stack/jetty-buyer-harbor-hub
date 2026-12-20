# JETTYFLOW — UI/UX Implementation

## Phase 3 — Fondasi tampilan (branch `feature/ui-foundation`, commit `371b943`)

Status: **TESTED** (tes otomatis + pemeriksaan visual dengan data uji palsu). Belum di Preview karena belum digabung ke `dev`.

### Yang dikerjakan

| Bagian        | Isi                                                                                                                                                                        | File                                                                               |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Design tokens | Hijau hutan #174D38 (utama), hijau lembut #E7F0EA (aksen/aktif), latar #F6F7F5, permukaan putih, teks gelap, garis tipis, amber untuk "perlu perhatian", merah untuk galat | `src/styles.css`                                                                   |
| Huruf         | Inter (teks dan judul), IBM Plex Mono (angka waktu)                                                                                                                        | `src/styles.css`, `src/routes/__root.tsx`                                          |
| Identitas     | "JETTYFLOW — Jetty Management System" di judul tab, brand, manifest PWA (warna tema)                                                                                       | `src/components/brand.tsx`, `src/routes/__root.tsx`, `public/manifest.webmanifest` |
| Navigasi      | 5 kelompok: Overview, Operational Data, Automation & Validation, Data Management, System. Alamat halaman lama tidak berubah; halaman yang belum ada tetap "Segera"         | `src/lib/navigation.ts`                                                            |
| Dashboard     | Tongkang aktif, aktivitas hari ini, selesai hari ini (CSOF), perlu perhatian, status Jetty 1 & 2, ringkasan BBA/BC, event terbaru, Review terbuka, kesehatan sistem        | `src/lib/dashboard.ts`, `src/components/dashboard/dashboard-page.tsx`              |
| About         | Identitas produk, modul yang sudah ada, ketentuan operasional                                                                                                              | `src/routes/_authenticated/about.tsx`                                              |
| Atribusi      | "Dibuat oleh Muhammad Adriansyah Agil Anugrah" di footer setiap halaman (setelah login)                                                                                    | `src/components/app-footer.tsx`, `src/lib/product.ts`                              |
| Perbaikan     | Lonceng Review kini menautkan ke Review Center (sebelumnya menulis "tersedia tahap berikutnya")                                                                            | `src/components/app-header.tsx`                                                    |

### Aturan data Dashboard (tidak ada angka yang dikarang)

- Semua angka dihitung dari baris database yang dikembalikan; aktivitas **Dibatalkan diabaikan**.
- "Hari ini" = hari operasional WITA 00:00–24:00 (diuji: 00:30 WITA masuk, 23:59 WITA kemarin tidak).
- "Selesai hari ini" = CSOF tercatat hari ini (Cast Off dihitung sebagai CSOF).
- Status jetty = event **terakhir yang tercatat** untuk tongkang aktif di jetty itu; tongkang tanpa A/S tampil "Tiba, belum sandar"; setelah CSOF tidak tampil lagi.
- Jika daftar mencapai batas 500 aktivitas, Dashboard menulis bahwa angka hanya dari 500 aktivitas terbaru.
- Pembaruan **manual** (tombol Muat ulang) dan ditulis demikian — tidak diklaim real-time.
- Staf tidak melihat jumlah Review (sesuai hak akses); akun tanpa peran tidak melihat data operasional.

### Pemeriksaan visual

Server pengembangan dijalankan dengan alamat Supabase palsu (`mock.supabase.test`); semua permintaan data dijawab dengan data uji bertanda "UJI". Tercatat **0 permintaan** ke supabase.co. Tangkapan layar: `docs/ui-screenshots/` di branch `feature/ui-foundation` (HP Pixel 7, laptop 1440 px, menu HP). Huruf Inter terbukti termuat.

## Phase 4 — Belum dikerjakan (NOT STARTED)

Live Operations, Daily Activity Report per tanggal (semua aktivitas), detail Pesan Masuk (teks asli ↔ hasil bacaan ↔ validasi), Review Center yang menampilkan keputusan sebelumnya, Audit Trail, Users & Permissions, Settings, penyegaran tampilan halaman Barge Activities dan Master Data.
