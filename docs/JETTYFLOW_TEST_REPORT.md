# JETTYFLOW — Test Report

Semua angka di bawah berasal dari perintah yang benar-benar dijalankan pada 20-12-2026. Database yang dipakai hanya **PostgreSQL 16 sementara di sesi kerja** — bukan Preview, bukan Production.

## 1. Aplikasi (Vitest, typecheck, lint, build)

| Kode yang diuji                                       | Vitest        | `tsc --noEmit` | ESLint + Prettier (file yang berubah) | `vite build` |
| ----------------------------------------------------- | ------------- | -------------- | ------------------------------------- | ------------ |
| `feature/f1-security-tahap3 @ 9499107`                | 324/324 lulus | bersih         | bersih                                | berhasil     |
| `feature/ui-foundation @ 371b943`                     | 326/326 lulus | bersih         | bersih                                | berhasil     |
| Gabungan uji coba keamanan + tampilan (tidak di-push) | 336/336 lulus | bersih         | —                                     | —            |

Gabungan uji coba dibuat di folder kerja sementara: **tidak ada konflik** antara kedua branch. Catatan: `eslint src` untuk seluruh folder sudah gagal di `dev` sebelum misi ini, semuanya aturan format (`prettier/prettier`): 982 dari ±1000 galat ada di file bawaan `src/integrations/supabase/*` (tidak boleh diedit, aturan AGENTS.md), sisanya di beberapa file lama yang belum diformat (mis. `master-data-page.tsx`). Tidak ada galat logika. File yang diubah misi ini bersih.

## 2. Database (PostgreSQL 16 sementara, migration 0000–0008)

Dari putaran akhir Tahap 3 (rincian di `docs/jettflow/tahap-3-security-audit.md`, branch keamanan):

| Rangkaian              | 0000–0008           | 0000–0007 | 0008 lalu rollback |
| ---------------------- | ------------------- | --------- | ------------------ |
| `dbtest`               | 80/80               | 80/80     | 80/80              |
| `dbtest_intake`        | 59/59               | 59/59     | 59/59              |
| `dbtest_review`        | 23/23               | 23/23     | 23/23              |
| `dbtest_device`        | 55/55               | 49/49     | 49/49              |
| `dbtest_guard`         | 37/37               | —         | —                  |
| `dbtest_guard_deep`    | 49/49               | —         | —                  |
| `guard_corpus`         | 151 lulus / 0 gagal | —         | —                  |
| `parser_pipeline`      | 71/71               | —         | —                  |
| E2E Worker + PostgREST | 128/128             | —         | —                  |

## 3. Keamanan yang diuji

Akses tanpa login, peran yang tidak berhak, permintaan palsu ke RPC, pemalsuan metadata pesan, pengiriman ulang (replay) dan duplikat, trik teks (karakter tak terlihat, huruf mirip), percobaan melewati REVIEW_ONLY, keputusan Review oleh peran yang tidak berhak, metode HTTP salah (GET → 405 di Preview), source map (404 di Preview), HTTP → HTTPS (tes unit).

## 4. Tampilan

- Tes komponen Dashboard: angka dari data uji, Review hanya untuk peran berhak, akun tanpa peran tanpa data, batas hari WITA.
- Pemeriksaan visual HP dan laptop dengan Supabase palsu (lihat `JETTYFLOW_UI_UX_IMPLEMENTATION.md`).

## 5. Belum diuji

- Preview setelah penggabungan (belum digabung — menunggu persetujuan).
- Migration 0008 di Preview.
- Aplikasi Android di HP fisik.
- Pengaturan Supabase Auth.
