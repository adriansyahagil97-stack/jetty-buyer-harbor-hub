# JETTYFLOW — Phase B1 Pre-flight: Migration 0009 + 0010 ke Preview

Tanggal: 22-12-2026 (WITA, BERAU)
Target: Preview, Supabase project `zlwlfngsjnwqhcwslggn`
Keputusan: **BERHENTI SEBELUM PENERAPAN.** Tidak ada migration yang diterapkan.

Alasan: tanpa deploy aplikasi, migration 0010 membuat daftar "Pesan terakhir" di halaman Pesan Masuk Preview gagal dimuat untuk semua pengguna, termasuk Admin. Instruksi B1: "jika penerapan migration saja berisiko membuat aplikasi Preview tidak berfungsi, JANGAN LANJUTKAN."

---

## 1. Identitas dan kesesuaian dengan snapshot B0 (baca-saja)

| Pemeriksaan                                                                              | Hasil                                                                            |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Project ref (tertulis tetap di alat query Management API)                                | `zlwlfngsjnwqhcwslggn`                                                           |
| Mode transaksi                                                                           | `transaction_read_only = on`                                                     |
| PostgreSQL                                                                               | 17.12                                                                            |
| Penanda Preview (objek 0007 dan 0008)                                                    | ada                                                                              |
| 0009 / 0010                                                                              | belum ada (`review read` = `has_any_role`, kolom `processing_outcome` tidak ada) |
| md5 `apply_message_extraction`                                                           | `023ed161…`, sama dengan B0 dan dengan versi yang diuji                          |
| Jumlah baris (10 tabel)                                                                  | **sama dengan B0**                                                               |
| RLS (30 tabel), policy (54), izin tabel (30), izin kolom (12), fungsi (68), trigger (17) | **sama persis dengan B0**                                                        |
| Hash data (12, termasuk `raw_text` dan `processing_result`)                              | **sama dengan B0**                                                               |

Tidak ada perubahan tak terduga sejak B0.

## 2. File migration

md5 file di folder kerja sama dengan versi di commit `a3d42d5` (branch `fix/review-tasks-rls` di GitHub):

| File                                       | md5 (12 karakter) |
| ------------------------------------------ | ----------------- |
| `0009_review_tasks_reviewer_read.sql`      | `7fa61af8523c`    |
| `0009_review_tasks_reviewer_read_down.sql` | `47c3d28d5f94`    |
| `0010_message_result_privacy.sql`          | `4c02e5835fdb`    |
| `0010_message_result_privacy_down.sql`     | `26e1a004ab45`    |

## 3. Dampak tanpa deploy aplikasi (bukti nyata)

Aplikasi Preview yang berjalan dibangun dari `dev` @ `ac66fb6`. Kueri "Pesan terakhir" di sana (`src/lib/intake/intake-api.ts:47`) masih meminta kolom `processing_result`. Bila kueri gagal, halaman menampilkan pesan error di bagian daftar (`intake-page.tsx:329-330`).

Kueri persis dari aplikasi itu dijalankan sebagai **Admin** (satu-satunya akun di Preview) ke database lokal PostgreSQL 17.12 lewat PostgREST:

| Fitur aplikasi Preview saat ini          | Hanya 0009 | 0009 + 0010                                |
| ---------------------------------------- | ---------- | ------------------------------------------ |
| Pesan Masuk — daftar "Pesan terakhir"    | 200 normal | **403 "permission denied"** → daftar gagal |
| Dashboard — pesan terakhir               | 206 normal | 206 normal                                 |
| Perangkat — hitung pesan                 | 200 normal | 200 normal                                 |
| Review Queue — terbuka                   | 200 normal | 200 normal                                 |
| Review Queue — riwayat keputusan         | 200 normal | 200 normal                                 |
| ReviewBell / hitung Review di Dashboard  | 200 normal | 200 normal                                 |
| Kirim pesan (`apply_message_extraction`) | 200 normal | 200 normal                                 |

Kesimpulan:

- **0009 saja: aman** untuk aplikasi Preview saat ini. Semua fitur Admin berjalan normal. Preview tidak punya akun Staff/Creator, jadi tidak ada pengguna yang kehilangan akses.
- **0010 tanpa aplikasi baru: TIDAK aman.** Daftar "Pesan terakhir" gagal untuk semua pengguna sampai aplikasi baru (`fix/review-tasks-rls`) di-deploy. Fitur lain tetap berjalan. Tidak ada data yang rusak atau hilang.
- Aplikasi baru juga **tidak bisa** di-deploy lebih dulu: ia membaca kolom `processing_outcome`, yang baru ada setelah 0010. Jadi 0010 dan aplikasi baru harus diterapkan berdekatan.

## 4. Pilihan untuk pemilik proyek

| Pilihan                                               | Hasil                                                                                                                                                       | Butuh izin tambahan                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **A. Terapkan 0009 saja sekarang**                    | Temuan utama (Review Queue terbaca semua role) tertutup di Preview tanpa gangguan. R-1 (detail Review lewat `processing_result`) tetap terbuka sampai 0010. | Persetujuan menerapkan 0009 saja                                                             |
| B. 0009 + 0010 + deploy aplikasi baru dalam satu sesi | Semua tertutup. Jeda sekitar 2–3 menit: daftar "Pesan terakhir" gagal sampai deploy selesai.                                                                | Izin merge `fix/review-tasks-rls` → `dev` dan push (Cloudflare membangun Preview dari `dev`) |
| C. 0009 + 0010 sekarang, deploy aplikasi nanti        | Daftar "Pesan terakhir" gagal sampai deploy. Bertentangan dengan syarat B1.                                                                                 | Tidak disarankan                                                                             |

Rekomendasi: **A sekarang**, lalu **B** saat Anda siap mengizinkan merge ke `dev`. Bila ingin langsung tuntas, pilih **B**.

## 5. Konfirmasi

- **Tidak ada migration yang diterapkan.** Preview hanya dibaca (transaksi read-only). Production tidak disentuh.
- Tidak ada akses ke Google, GitHub (selain membaca branch), Cloudflare, atau Lovable. Tidak ada kredensial baru. Tidak ada perubahan pengaturan.
- Tidak ada perubahan kode, branch, commit, merge, atau deploy.
- Pengujian dampak memakai database lokal sementara (sudah dimatikan).
- Data mentah pre-flight: `/tmp/claude-0/s/241717331604/scratchpad/b1/pre/`.
