# JETTYFLOW — Improvement Progress

Diperbarui: 20-12-2026 (setelah merge ke `dev` dan migration 0008 di Preview). Label: NOT STARTED · IN PROGRESS · BLOCKED · IMPLEMENTED · TESTED · VERIFIED · APPROVAL REQUIRED. "VERIFIED" hanya dipakai bila sudah dibuktikan di Preview.

| #   | Aliran kerja                   | Status      | Bukti / catatan                                                                                                                                  |
| --- | ------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Repository dan baseline        | TESTED      | `JETTYFLOW_BASELINE_AUDIT.md`; baseline `dev @ c99d570`; `main @ 119b0e6` tidak berubah                                                          |
| 2   | Security audit                 | TESTED      | `JETTYFLOW_SECURITY_AUDIT.md`; riwayat git bebas secret; RLS 30/30 tabel                                                                         |
| 3   | Security remediation (kode)    | VERIFIED    | Digabung ke `dev` (`c045a7e`); HTTPS redirect 308 dan header keamanan terbukti di Preview                                                        |
| 4   | Database security (0008)       | VERIFIED    | 0008 aktif di Preview 18:24 WITA; run ulang identik; 15 hak akses dicabut; uji `[UJI]` 63/64 (G-03), lihat `JETTYFLOW_PREVIEW_MIGRATION_0008.md` |
| 5   | Authentication & authorization | IN PROGRESS | Otorisasi per peran diuji; pengaturan Supabase Auth **BLOCKED** (butuh pemilik memeriksa dashboard)                                              |
| 6   | Frontend redesign (fondasi)    | VERIFIED    | Live di Preview; halaman dilindungi mengarah ke `/auth`, tanpa error JS; cek tampilan setelah login oleh pemilik di HP                           |
| 7   | Operational UI (Phase 4)       | NOT STARTED | Live Operations, DAR per tanggal, detail pesan, Audit Trail, Users, Settings                                                                     |
| 8   | Automation reliability         | VERIFIED    | Penjaga database 0008 aktif di Preview; ETA/rencana/antre/pertanyaan/ETA tersamar ditolak ke Review; pesan valid tetap tercatat                  |
| 9   | Android security               | BLOCKED     | Butuh HP cadangan + nomor WhatsApp uji; kode dibekukan                                                                                           |
| 10  | Regression testing             | TESTED      | Setelah merge: Vitest 336/0/0, `tsc`, lint, build bersih; gerbang: DB 0007/0008/rollback lulus, E2E 126/128                                      |
| 11  | Preview verification           | VERIFIED    | Merge `c045a7e` live; migration 0008 + uji keamanan di Preview selesai                                                                           |
| 12  | Production readiness           | NOT STARTED | `JETTYFLOW_PRODUCTION_READINESS.md`                                                                                                              |

## Riwayat masalah (tidak dihapus)

| Masalah                                                             | Ditemukan     | Status                                                           |
| ------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------- |
| Regresi `dbtest_intake` 32/59 di bawah 0008                         | Tahap 3       | **Selesai** — fixture diperbaiki, 59/59 (dicek ulang di gerbang) |
| Regresi `dbtest_device` berhenti di langkah 1 di bawah 0008         | Tahap 3       | **Selesai** — 55/55 (0008), 49/49 (0007)                         |
| T3-12 trik teks menyamarkan ETA                                     | Tahap 3       | **Selesai** — 0008 aktif di Preview, uji E1–E5 lulus             |
| T3-10 pemalsuan metadata pesan                                      | Tahap 3       | **Selesai** — 0008 aktif di Preview, uji I1–I14 lulus            |
| P-01 HTTP tanpa HTTPS                                               | Phase 1       | **Selesai** — 308 ke https terbukti di Preview                   |
| G-01 teks halaman Perangkat mendahului 0008                         | Gerbang akhir | **Selesai** — 0008 dijalankan ±3 menit setelah Preview live      |
| F-1 bacaan palsu lolos ke timeline                                  | Tahap 2       | **Selesai di Preview** — uji F1–F11, D13–D17 lulus               |
| G-02 Dashboard menampilkan galat setelah ±40 detik saat server mati | Gerbang akhir | **Terbuka** (Low, UX) — Phase 4                                  |
| G-03 peringatan penjaga tidak tampil untuk pesan HP REVIEW_ONLY     | Uji Preview   | **Terbuka** (Low) — butuh migration kecil + persetujuan          |
| AUTH-01 pendaftaran publik masih terbuka (kebijakan: undangan)      | Pemilik       | **Terbuka** — wajib sebelum Production                           |
| AUTH-02 11 pengaturan Supabase Auth belum diverifikasi              | Phase 1       | **Terbuka** — wajib sebelum Production                           |
| AUTH-03 MFA Admin belum dievaluasi                                  | Pemilik       | **Terbuka** — wajib sebelum Production                           |
| SEC-01 CSP, dependency tooling, CI                                  | Phase 1       | **Terbuka** — wajib sebelum Production                           |

## Commit misi ini

| Commit    | Branch                        | Isi                                                        |
| --------- | ----------------------------- | ---------------------------------------------------------- |
| `9499107` | `feature/f1-security-tahap3`  | HTTP → HTTPS (P-01)                                        |
| `b8099ef` | `feature/improvement-program` | Baseline + security audit                                  |
| `371b943` | `feature/ui-foundation`       | Fondasi tampilan, Dashboard, About, footer                 |
| `5ea431e` | `feature/improvement-program` | Laporan Final Pre-Merge Gate                               |
| `c045a7e` | `dev`                         | Merge ketiga branch (urutan keamanan → tampilan → dokumen) |

## Menunggu keputusan pemilik

Sudah dilaksanakan 20-12-2026 atas persetujuan pemilik: (1) merge ketiga branch ke `dev`, (2) migration 0008 di Preview.

1. Pekerjaan keamanan wajib sebelum Production: AUTH-01 (tutup pendaftaran publik), AUTH-02 (11 pengaturan Auth), AUTH-03 (MFA Admin), SEC-01 (CSP, dependency tooling, CI). Perubahan Supabase Auth butuh persetujuan terpisah.
2. G-03: setujui atau tolak migration kecil agar peringatan penjaga ikut tampil pada pesan HP.
3. Phase 4 (termasuk G-02).
4. Opsional: rate limit Cloudflare (F-4).
