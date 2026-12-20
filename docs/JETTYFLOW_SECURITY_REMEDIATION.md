# JETTYFLOW — Security Remediation (Phase 2)

Status per 20-12-2026. Semua perbaikan ada di branch `feature/f1-security-tahap3` (belum digabung ke `dev`). Temuan lengkap: `JETTYFLOW_SECURITY_AUDIT.md`.

## 1. Perbaikan kode (aktif setelah branch digabung ke `dev`)

| Temuan | Perbaikan                                                               | File                                     | Commit    | Bukti tes                                   | Status |
| ------ | ----------------------------------------------------------------------- | ---------------------------------------- | --------- | ------------------------------------------- | ------ |
| P-01   | HTTP → HTTPS 308 di Worker (POST tetap POST; localhost dikecualikan)    | `src/server.ts`                          | `9499107` | `security-headers.test.ts` (3 tes baru)     | TESTED |
| T3-02  | Header keamanan (frame-ancestors, nosniff, HSTS, referrer, permissions) | `src/server.ts`                          | `133bda2` | `security-headers.test.ts`                  | TESTED |
| T3-01  | `/share` butuh satu ketukan sebelum memproses teks dari link            | `src/components/intake/intake-page.tsx`  | `133bda2` | `intake-page.test.tsx`                      | TESTED |
| T3-04  | Filter riwayat perubahan hanya menerima UUID                            | `src/lib/activity-api.ts`                | `133bda2` | `change-log-query.test.ts`                  | TESTED |
| T3-06  | Dependensi dev rentan diperbarui                                        | `bun.lock`                               | `133bda2` | `bun audit`                                 | TESTED |
| —      | Form perangkat baru default REVIEW_ONLY                                 | `src/components/device/devices-page.tsx` | `133bda2` | `devices-page.test.tsx`                     | TESTED |
| T3-12  | Kata rencana yang disamarkan "E.T.A" dikenali pembaca aplikasi          | `src/lib/intake/rules-reader.ts`         | `a17eac1` | `intake-parser-regression.test.ts` (TAHAP3) | TESTED |

## 2. Perbaikan database (migration 0008 — APPROVAL REQUIRED)

File: `docs/jettflow/proposed-migrations/0008_reading_guard.sql` + `0008_reading_guard_down.sql`.

| Temuan | Isi                                                                                               | Bukti (database sementara PostgreSQL 16)                |
| ------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| F-1    | Database membaca ulang teks sumber untuk setiap event sebelum menyimpan                           | `dbtest_guard` 37/37, `guard_corpus` 151/0, E2E 128/128 |
| T3-12  | Normalisasi karakter tak terlihat/huruf lebar; aksara mirip → Review                              | `dbtest_guard_deep` D6                                  |
| T3-10  | INSERT langsung ke 3 tabel bukti dicabut; status pesan dilindungi trigger                         | `dbtest_guard_deep` D5                                  |
| T3-05  | Hak TRUNCATE/TRIGGER/REFERENCES dicabut; `search_path` dipasang                                   | Diff hak akses sebelum/sesudah                          |
| —      | Perangkat baru REVIEW_ONLY, AUTO dikunci (`device_auto_mode`), hanya Admin bisa membuka, tercatat | `dbtest_device` 55/55, `dbtest_guard_deep` D7           |

Diuji: jalan 2× tanpa error, rollback bersih (0 fungsi/trigger tersisa, hak akses kembali persis), hash data identik sebelum/sesudah/rollback, tugas Review lama tetap bisa diputuskan.

**Belum dijalankan di Preview atau Production.** Rencana saat disetujui: snapshot baca-saja → jalankan 0008 → uji serangan F-1 dan trik teks lewat Preview → bandingkan snapshot. Rollback tersedia.

## 3. Belum diperbaiki

| Temuan | Alasan                                                                     | Yang dibutuhkan                                        |
| ------ | -------------------------------------------------------------------------- | ------------------------------------------------------ |
| F-4    | Risiko rendah (hanya penundaan pemasangan HP); butuh rate limit Cloudflare | Persetujuan mengubah pengaturan Cloudflare             |
| T3-06b | `drizzle-kit` tidak dipakai; menghapusnya mengubah daftar paket            | Persetujuan menghapus paket                            |
| T3-11  | CSP penuh perlu pemetaan skrip inline SSR                                  | Pekerjaan teknis berikutnya (tanpa persetujuan khusus) |
| T3-09  | Android dibekukan sampai uji HP fisik                                      | HP cadangan + nomor uji                                |
| P-04   | CI GitHub Actions memakai kuota menit GitHub                               | Persetujuan                                            |
| P-05   | Pengaturan Supabase Auth                                                   | Pemilik memeriksa dashboard (11 butir)                 |
