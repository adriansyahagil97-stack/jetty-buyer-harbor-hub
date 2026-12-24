# JETTYFLOW — Laporan Status Preview (21-12-2026)

**JETTYFLOW — Jetty Management System** · Dibuat oleh Muhammad Adriansyah Agil Anugrah

Preview: https://jettyflow-preview.adriansyahagil97.workers.dev

Cara pemeriksaan: hanya baca. Konfigurasi Preview tidak diubah, tidak ada deploy, dan tidak ada data yang ditulis. Bukti lengkap ada di `docs/TEST_EVIDENCE.md` §3.

## 1. Jawaban singkat

| Pertanyaan                                  | Jawaban                                                                                                                                                                                            | Bukti                                                                                                      |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Deployment berhasil?                        | **Ya.** Kode Preview sama dengan `dev` @ `ac66fb6`                                                                                                                                                 | Laporan migration 0008 (20-12). Bundle Preview memuat judul dan kredit produk; semua rute merespons (T-17) |
| Aplikasi dapat dibuka?                      | **Ya**, di desktop dan Android (emulasi Pixel 7), tanpa error konsol                                                                                                                               | T-19                                                                                                       |
| Login bekerja?                              | **Belum diverifikasi oleh audit ini** (tidak ada kredensial). Bukti tidak langsung: admin membuat aktivitas lewat aplikasi pada 19-12-2026 (`PRIMA SAKTI 31`, sumber MANUAL, `created_by` = admin) | Preview §3.3                                                                                               |
| Halaman terlindungi aman tanpa login?       | **Ya.** `/dashboard`, `/intake`, `/review`, `/devices`, dan `/about` dialihkan ke `/auth`. Database menolak `anon` dan mengembalikan 0 baris untuk akun tanpa peran                                | T-16, T-19                                                                                                 |
| Dashboard memakai data nyata?               | **Ya.** Data dari database Preview (bukan data contoh), tetapi isinya data uji. Ada salah hitung: CSOF dihitung "Selesai hari ini"                                                                 | `src/lib/dashboard.ts`; SA-01                                                                              |
| Daily Activity dapat dibuka?                | **Ya** (kode dan data). Diuji tanpa login hanya sampai pengalihan ke `/auth`. Layar setelah login diuji di lokal (usability audit 20-12)                                                           | Data Preview: 3 aktivitas, 16 event                                                                        |
| Incoming Messages berjalan?                 | **Ya** untuk jalur tempel dan bagikan. Ada 8 pesan uji yang sudah diproses di Preview                                                                                                              | Preview §3.3                                                                                               |
| Review Center dapat digunakan?              | **Ya.** Ada 2 tugas Review terbuka. Fungsi `resolve_review_task` identik dengan repo                                                                                                               | T-15                                                                                                       |
| Data Preview terpisah dari Production?      | **Ya, untuk deploy saat ini.** Bundle Preview hanya berisi host Preview `zlwlf…`. Namun `.env` di repo menunjuk Production, sehingga pemisahan bergantung pada variabel build Cloudflare (SA-05)   | T-20                                                                                                       |
| Migration yang dibutuhkan sudah diterapkan? | **Ya, 0000–0008 semuanya.** Fungsi, policy, hak, dan trigger identik dengan repo. Tidak ada tabel pelacak migration (SA-12)                                                                        | T-15                                                                                                       |
| Ada error runtime?                          | **Tidak ditemukan** pada halaman tanpa login. Tidak bisa diperiksa setelah login                                                                                                                   | T-19                                                                                                       |
| Ada fitur dummy atau belum terhubung?       | **Ya, 6 menu bertanda "Segera"**: Live Operations, Rencana Kedatangan, Daily Activity Report (gabungan), Audit Trail, Users & Permissions, Settings                                                | `src/lib/navigation.ts`                                                                                    |
| Ada halaman gagal?                          | Tidak ada. `/master-data` → 404 memang bukan rute; rute yang benar `/master/…`                                                                                                                     | T-17                                                                                                       |

## 2. Konfigurasi Worker

| Item            | Nilai                                                                                                                                                | Sumber                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Nama Worker     | `jettyflow-preview`                                                                                                                                  | `wrangler.jsonc`           |
| `workers_dev`   | true                                                                                                                                                 | `wrangler.jsonc`           |
| `preview_urls`  | true                                                                                                                                                 | `wrangler.jsonc`           |
| Deploy          | Otomatis dari branch `dev` (Cloudflare Workers Builds)                                                                                               | Riwayat sesi, laporan 0008 |
| Variabel build  | `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` diatur di Cloudflare ke Preview. **Tidak bisa dibaca** dari sini; dibuktikan dari isi bundle | T-20                       |
| Header keamanan | HSTS, CSP (sebagian), XFO DENY, nosniff, Referrer-Policy, Permissions-Policy. HTTP → HTTPS 308                                                       | T-17                       |
| PWA             | Manifest `JETTYFLOW`, `start_url=/dashboard`, `share_target` GET `/share` (title/text/url), service worker `/sw.js`                                  | T-17                       |

## 3. Database Preview

| Item                      | Nilai                                                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Proyek                    | `zlwlfngsjnwqhcwslggn` (Preview)                                                                                                         |
| Migration                 | 0000–0008 (penanda dan sidik katalog)                                                                                                    |
| RLS                       | 30 dari 30 tabel                                                                                                                         |
| Mode perangkat Android    | Terkunci REVIEW_ONLY (`device_auto_mode.allowed = false`)                                                                                |
| Pengguna                  | 1 (admin)                                                                                                                                |
| Isi                       | 3 aktivitas (2 `UJI`, 1 `PRIMA SAKTI 31` buatan admin saat mencoba), 16 event, 8 pesan (semua `is_test`), 2 review terbuka, 56 audit log |
| Penghitung sandar 12/2026 | BBA 31, BC 3                                                                                                                             |
| Backup                    | Tidak bisa dibaca (izin `backups_read` tidak ada). Ekspor JSON lokal 20-12 sudah hilang bersama container lama                           |

## 4. Fitur yang belum lengkap di Preview

1. Status FINAL / MENUNGGU FINALISASI belum ada. "Tandai selesai" tidak punya syarat (SA-01).
2. Laporan muatan (Cargo Report) belum ada. COB dan Draft masih diisi manual.
3. Final Draft = COMP + 5 belum dihitung otomatis.
4. DAR gabungan belum ada (menu "Segera").
5. DATE di DAR bawaannya hari CSOF. Ini berbeda dengan keputusan terbaru: DATE = tanggal pekerjaan dimulai, dan tidak berubah setelah tengah malam (lihat `docs/DEVELOPMENT_PROGRESS_REPORT.md`).
6. Halaman Audit Trail, Users & Permissions, Settings, Rencana Kedatangan, dan Live Operations belum dibangun.
7. Penerima Android belum diuji di HP fisik (dibekukan, REVIEW_ONLY).

## 5. Keterbatasan pemeriksaan

- Tidak login. Semua kesimpulan tentang layar setelah login berasal dari uji lokal 20-12 dan dari kesetaraan kode.
- Pengaturan Supabase Auth dan Cloudflare tidak bisa dibaca.
- Tidak ada uji tulis di Preview. Pengecualiannya hanya permintaan yang ditolak Worker sebelum menyentuh database.
