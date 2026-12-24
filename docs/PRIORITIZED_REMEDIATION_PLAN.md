# JETTYFLOW — Rencana Perbaikan Berprioritas (21-12-2026)

**JETTYFLOW — Jetty Management System** · Dibuat oleh Muhammad Adriansyah Agil Anugrah

Rencana ini **belum dikerjakan**. Setiap butir yang mengubah database, Auth, Cloudflare, Preview, Production, atau aturan bisnis tetap memerlukan persetujuan pemilik. Rujukan:

- temuan keamanan: `docs/SECURITY_AUDIT_REPORT.md` (SA-xx);
- status fitur: `docs/DEVELOPMENT_PROGRESS_REPORT.md`;
- pertanyaan terbuka: `docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md` (OQ-xx, branch `docs/business-rules`).

## P0 — CRITICAL SECURITY

**Tidak ada temuan P0.** Audit ini tidak menemukan celah yang memungkinkan akses ilegal, kebocoran data, atau manipulasi data. Dasarnya:

- uji matriks peran 31/0 dan end-to-end 128/0 di lokal;
- katalog Preview identik dengan repo;
- `anon` ditolak dan akun tanpa peran membaca 0 baris di Preview;
- tidak ada rahasia di Git maupun di bundle.

Catatan: kesimpulan ini **tidak** mencakup pengaturan Supabase Auth, yang belum bisa diperiksa (lihat P1-04).

## P1 — HIGH SECURITY & DATA INTEGRITY

### P1-01 Status FINAL dan penutupan aktivitas bersyarat

| Item                | Isi                                                                                                                                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Masalah             | "Tandai selesai" membuat aktivitas COMPLETED tanpa syarat (SA-01). Dashboard menyebut CSOF "Selesai hari ini"                                                                                        |
| Dampak              | Laporan dianggap final padahal laporan muatan atau Final Draft belum ada                                                                                                                             |
| Solusi              | Tambah tiga status terpisah (proses barging, kelengkapan, finalisasi). FINAL hanya bila CSOF + Cargo Report + Final Draft tersedia. Label Dashboard diganti "Barging selesai"                        |
| File                | `docs/jettflow/proposed-migrations/` (migration baru), `src/lib/activities.ts`, `src/lib/dashboard.ts`, `src/components/activity/activity-detail.tsx`, `src/components/dashboard/dashboard-page.tsx` |
| Migration           | **Ya**. Aktivitas lama yang sudah COMPLETED tidak diubah tanpa persetujuan (OQ-02)                                                                                                                   |
| Risiko implementasi | Sedang: mengubah arti status yang sudah dipakai filter dan Dashboard                                                                                                                                 |
| Test wajib          | Test DB baru (COMPLETED ditolak bila syarat kurang), `dashboard.test.tsx`, `dbtest.sql` 80/0, E2E 128/0, matriks peran 31/0                                                                          |
| Dependency          | OQ-01 (sebagian sudah dijawab: FINAL butuh CSOF), OQ-02, OQ-03, OQ-04; P2-01 untuk syarat Cargo Report                                                                                               |

### P1-02 Urutan Stop/Continue di jalur otomatis

| Item                | Isi                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Masalah             | Continue tanpa Stop terbuka atau Stop ganda tetap tercatat otomatis, dan downtime bisa salah (SA-04)                                              |
| Dampak              | Downtime dan kronologi DAR salah                                                                                                                  |
| Solusi              | Fungsi database memeriksa urutan sebelum mencatat. Urutan janggal → Review dengan alasan baru. Perhitungan downtime menandai pasangan janggal     |
| File                | Migration baru (`_apply_extraction_item` / penjaga 0008), `src/lib/activities.ts` `deriveLoadingPauses`, `src/lib/intake/types.ts` (label alasan) |
| Migration           | **Ya**                                                                                                                                            |
| Risiko implementasi | Sedang: pola di pembaca TS dan penjaga SQL harus sama                                                                                             |
| Test wajib          | `dbtest_guard*`, `guard_corpus` 151/0, `parser_pipeline` 71/0, E2E 128/0, test baru urutan                                                        |
| Dependency          | Keputusan pemilik: apakah jalur manual tetap hanya memberi peringatan (U-17/U-18)                                                                 |

### P1-03 Pengaman konfigurasi Preview vs Production dan CI

| Item                | Isi                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Masalah             | `.env` di repo menunjuk Production. Preview benar hanya karena variabel build Cloudflare (SA-05). Tidak ada CI (SA-06)                                                                                                                                                                                                                                         |
| Dampak              | Salah konfigurasi bisa membuat Preview menulis data uji ke Production; test tidak dipaksa berjalan                                                                                                                                                                                                                                                             |
| Solusi              | (a) GitHub Actions: vitest, tsc, build, dan suite DB lokal pada setiap push ke `dev` dan PR. (b) Pemeriksaan setelah build: bundle Preview **harus** memuat ID Preview dan **tidak boleh** memuat ID Production; gagalkan deploy bila tidak. (c) Pertimbangkan memindahkan `.env` Production keluar dari repo (AGENTS.md melarang menyentuh `.env` tanpa izin) |
| File                | `.github/workflows/*.yml` (baru), skrip pemeriksa bundle (baru)                                                                                                                                                                                                                                                                                                |
| Migration           | Tidak                                                                                                                                                                                                                                                                                                                                                          |
| Risiko implementasi | Rendah. Memakai kuota menit GitHub Actions                                                                                                                                                                                                                                                                                                                     |
| Test wajib          | CI hijau pada `dev` saat ini; uji negatif (bundle berisi ID Production → gagal)                                                                                                                                                                                                                                                                                |
| Dependency          | Persetujuan pemilik (kuota GitHub, perubahan `.env`)                                                                                                                                                                                                                                                                                                           |

### P1-04 Pengerasan Supabase Auth

| Item                | Isi                                                                                                                                                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Masalah             | Pendaftaran publik terbuka (SA-02); 11 pengaturan Auth belum terverifikasi (SA-03); MFA Admin belum ada; form daftar membocorkan email terdaftar (SA-09)                                                                                           |
| Dampak              | Orang luar bisa membuat akun. Akun itu tidak bisa melihat data, tetapi kebijakan undangan dilanggar. Risiko pengaturan lemah tidak diketahui                                                                                                       |
| Solusi              | Pemilik memeriksa 11 butir di dashboard Supabase (daftar di `docs/JETTYFLOW_SECURITY_AUDIT.md` §5), mematikan pendaftaran publik, dan menyalakan MFA untuk Admin bila paket mendukung. Di aplikasi: sembunyikan mode "Daftar" dan samakan pesannya |
| File                | Pengaturan Supabase (oleh pemilik); `src/routes/auth.tsx`                                                                                                                                                                                          |
| Migration           | Tidak                                                                                                                                                                                                                                              |
| Risiko implementasi | Rendah. Perlu memastikan cara mengundang pengguna baru (halaman Users & Permissions belum ada)                                                                                                                                                     |
| Test wajib          | Uji daftar ditolak (setelah diubah), uji login dan reset, `app-routing.test.tsx`                                                                                                                                                                   |
| Dependency          | Keputusan pemilik; dilakukan untuk Preview dulu, lalu Production                                                                                                                                                                                   |

### P1-05 Kotak "Pesan uji" tidak tercentang bawaan

| Item                | Isi                                                          |
| ------------------- | ------------------------------------------------------------ |
| Masalah             | Pesan asli bisa tersimpan sebagai pesan uji (SA-10)          |
| Dampak              | Data nyata tercampur dengan data uji                         |
| Solusi              | Bawaan `false`. Bila tetap tercentang, tampilkan tanda jelas |
| File                | `src/components/intake/intake-page.tsx`                      |
| Migration           | Tidak                                                        |
| Risiko implementasi | Rendah                                                       |
| Test wajib          | `intake-page.test.tsx`                                       |
| Dependency          | —                                                            |

### P1-06 Alasan ETA pada jalur perangkat (G-03)

| Item                | Isi                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------ |
| Masalah             | Tugas Review dari HP REVIEW_ONLY tidak mencantumkan `RENCANA_BUKAN_KEJADIAN` (SA-11) |
| Dampak              | Reviewer tidak diberi tahu bahwa isinya rencana                                      |
| Solusi              | Jalankan penjaga 0008 juga untuk bacaan mode bayangan                                |
| File                | Migration baru (fungsi perangkat)                                                    |
| Migration           | **Ya** (kecil)                                                                       |
| Risiko implementasi | Rendah                                                                               |
| Test wajib          | `dbtest_device` 55/0, `preview_security_0008.sql` D16                                |
| Dependency          | Persetujuan migration                                                                |

## P2 — CORE OPERATIONAL FUNCTION

| ID    | Masalah                                                                                                                                                         | Dampak                                                        | Solusi                                                                                                                                     | File                                                                                | Migration              | Risiko                           | Test wajib                                                      | Dependency                                                             |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ---------------------- | -------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| P2-01 | Cargo Report belum ada                                                                                                                                          | Syarat FINAL tidak bisa diperiksa; data muatan diketik manual | Tabel laporan muatan (LOT, Cargo MT, Draft FWD/MD/AFT, surveyor, waktu, `message_id`, versi); pembaca dan penjaga; keputusan Review khusus | Migration baru, `rules-reader.ts`, penjaga SQL, `activity-detail.tsx`               | Ya                     | Tinggi (pola baru di dua tempat) | `guard_corpus`, `parser_pipeline`, test baru dengan contoh asli | OQ-04, OQ-05, OQ-06, contoh pesan asli (OQ-12)                         |
| P2-02 | Final Draft = COMP + 5 belum ada                                                                                                                                | Final Draft harus diisi atau dikirim manual                   | Event AUTO saat COMP; ikut bergeser bila COMP dikoreksi; tidak menimpa yang diubah orang                                                   | Migration (`add_activity_event`, `update_activity_event`), `activities.ts`          | Ya                     | Sedang                           | `dbtest.sql` + test baru                                        | OQ-07 (bila pesan menyebut jam lain)                                   |
| P2-03 | Baris non-muat (P5M, P2H, A2B, Ran Aground, Fuel Empty, Barge Shifting yang berdiri sendiri) tidak bisa disimpan; "Setujui" pada item tanpa event gagal (UX-06) | Kejadian hilang dari DAR                                      | Keputusan Review "Simpan sebagai REMARK" (teks asli, jam, `message_id`); sembunyikan "Setujui" bila tidak ada jenis event                  | Migration (`resolve_review_task`), `review-decision-dialog.tsx`, `review-queue.tsx` | Ya                     | Sedang                           | `dbtest_review` + test baru, `review-queue.test.tsx`            | OQ-13                                                                  |
| P2-04 | DATE DAR = hari CSOF (bertentangan aturan no. 10); SHIFT dan Master Jetty tidak disimpan                                                                        | Tanggal laporan salah setelah tengah malam                    | DATE = tanggal pekerjaan dimulai/ditetapkan; simpan DATE, SHIFT, Master Jetty                                                              | `daily-report.ts` `defaultReportDate`, `report-panel.tsx`, migration kolom          | Ya (untuk penyimpanan) | Rendah–Sedang                    | `daily-report.test.ts`, `report-panel.test.tsx`                 | Pastikan arti "dimulai/ditetapkan" (ARV, A/S, COMM, atau shift); OQ-11 |
| P2-05 | "No Loading Activity" tidak dikenali; Continue tanpa Gunung ditolak                                                                                             | Pesan sah menumpuk di Review                                  | Tambah pola di pembaca **dan** penjaga; Gunung opsional bila diputuskan                                                                    | `rules-reader.ts`, migration penjaga, `0004` constraint                             | Ya                     | Sedang                           | `guard_corpus`, `intake-parser-regression.test.ts`              | OQ-08, OQ-09                                                           |
| P2-06 | DAR gabungan belum ada                                                                                                                                          | Atasan membuka laporan satu per satu                          | Halaman baru dengan filter tanggal, perusahaan, jetty; kelompok BBA-J1/J2, BC-J1/J2; memakai `buildDailyReport`                            | `src/routes/_authenticated/…` (baru), `navigation.ts`                               | Tidak                  | Rendah                           | Test unit baru                                                  | OQ-14, P2-04                                                           |
| P2-07 | Hitungan Dashboard ("Tongkang aktif" ikut yang sudah CSOF)                                                                                                      | Status jetty membingungkan                                    | Pisahkan "sedang di jetty" dari status aktivitas                                                                                           | `dashboard.ts`                                                                      | Tidak                  | Rendah                           | `dashboard.test.tsx`                                            | P1-01                                                                  |

## P3 — RELIABILITY

| ID    | Masalah                                                             | Solusi                                                                                                                                 | File                                    | Migration | Risiko                                   | Test wajib                                            | Dependency             |
| ----- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | --------- | ---------------------------------------- | ----------------------------------------------------- | ---------------------- |
| P3-01 | Tidak ada tabel pelacak migration (SA-12)                           | Catat setiap migration yang diterapkan (tabel catatan sendiri atau `supabase_migrations`), dan simpan sidik katalog sebagai pembanding | Migration kecil + skrip sidik           | Ya        | Rendah                                   | Sidik Preview = repo                                  | Persetujuan            |
| P3-02 | Backup Preview tidak bisa diverifikasi                              | Pemilik memeriksa jadwal backup di dashboard Supabase; ekspor JSON sebelum setiap migration disimpan di tempat tetap                   | —                                       | Tidak     | Rendah                                   | —                                                     | Pemilik                |
| P3-03 | Galat Dashboard ±40 detik saat server mati (G-02)                   | Batas waktu permintaan dan pesan "server tidak dapat dihubungi" yang lebih cepat                                                       | `dashboard-page.tsx`, `activity-api.ts` | Tidak     | Rendah                                   | Uji gateway `/__down`                                 | —                      |
| P3-04 | CSP belum membatasi skrip (SA-07)                                   | Petakan skrip inline SSR, lalu tambah `script-src` dengan nonce/hash, `default-src 'self'`, dan izinkan Supabase serta Google Fonts    | `src/server.ts`                         | Tidak     | Sedang (bisa merusak halaman bila salah) | `security-headers.test.ts`, uji browser semua halaman | —                      |
| P3-05 | Kunci pemasangan HP global (SA-08) dan RPC tanpa batas laju (SA-13) | Rate limit Cloudflare per IP untuk `/api/device/pair`                                                                                  | Pengaturan Cloudflare                   | Tidak     | Rendah                                   | Uji 31 kode salah dari 2 IP                           | Persetujuan Cloudflare |
| P3-06 | Dependensi dev `esbuild` (SA-14)                                    | Hapus `drizzle-kit` bila tidak dipakai                                                                                                 | `package.json`, `bun.lock`              | Tidak     | Rendah                                   | Build dan semua test                                  | Persetujuan            |
| P3-07 | Pemantauan error di Preview                                         | Kumpulkan error klien dan Worker (`error-capture.ts` sudah ada) ke log yang bisa dibaca                                                | `src/lib/error-capture.ts`              | Tidak     | Rendah                                   | —                                                     | —                      |

## P4 — UI/UX

Arah yang disetujui: **Modern Minimalist — Balanced Priority**. Perbandingan token tema (`src/styles.css`, dikonversi dari oklch) dengan palet yang disetujui:

| Token                  | Disetujui        | Saat ini                               | Status                                      |
| ---------------------- | ---------------- | -------------------------------------- | ------------------------------------------- |
| Primary (forest green) | #174D38          | #174D38                                | Sesuai                                      |
| Soft green (accent)    | #E7F0EA          | #E7F0EA                                | Sesuai                                      |
| Background             | #F6F7F5          | #F6F7F5                                | Sesuai                                      |
| Surface                | #FFFFFF          | #FFFFFF                                | Sesuai                                      |
| Text                   | #252D29          | #17211C                                | Berbeda (lebih gelap)                       |
| Secondary text         | #737D76          | #5B6660                                | Berbeda (lebih gelap, kontras lebih tinggi) |
| Border                 | #E4E9E5          | #E2E6E2                                | Hampir sama                                 |
| Success                | #238653          | (tidak ada token)                      | Belum ada                                   |
| Warning                | #D99A2B          | `--signal` #FEF3C7 / #B45307           | Berbeda                                     |
| Danger                 | #C94C4C          | #B42318                                | Berbeda                                     |
| Info                   | #3978B9          | (tidak ada token)                      | Belum ada                                   |
| Font                   | Inter atau Geist | Inter (Google Fonts)                   | Sesuai                                      |
| Radius                 | 8–12 px          | 8 px (`--radius: 0.5rem`)              | Sesuai                                      |
| Bayangan               | Minimal          | `shadow-sm/md/lg` dipakai di 25 tempat | Perlu ditinjau                              |

Komponen tidak memakai warna Tailwind langsung (0 kelas `text-emerald-*`, `bg-blue-*`, dan sejenisnya), jadi penyesuaian palet cukup dilakukan di token.

| ID    | Masalah                                                     | Solusi                                                                          | File                                | Test                   |
| ----- | ----------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------- | ---------------------- |
| P4-01 | Token warna belum sama dengan palet; success/info belum ada | Sesuaikan token; tambah `--success`, `--warning`, `--info`; cek kontras WCAG AA | `src/styles.css`                    | Uji visual dan kontras |
| P4-02 | Bahasa campur (UX-07)                                       | Satu kamus istilah                                                              | Banyak komponen                     | Test teks              |
| P4-03 | Pesan tidak tertaut ke aktivitas di layar (UX-05)           | Tautan "Lihat pesan asli" di linimasa                                           | `activity-detail.tsx`               | Test komponen          |
| P4-04 | Input tanggal dan jam mengikuti locale browser (UX-10)      | Tampilkan format DD-MM-YYYY 24 jam yang konsisten                               | Form aktivitas                      | `wita-input.test.ts`   |
| P4-05 | Teks offline khusus "pesan dibagikan" (UX-12)               | Teks offline umum                                                               | `public/sw.js`                      | Uji offline            |
| P4-06 | "Review Queue" vs "Review Center"                           | Samakan nama                                                                    | `review-queue.tsx`, `navigation.ts` | —                      |
| P4-07 | 6 menu "Segera" membingungkan pengguna awam                 | Sembunyikan untuk Staff, atau beri penjelasan                                   | `navigation.ts`                     | `app-routing.test.tsx` |

Rincian lain ada di `docs/JETTYFLOW_PREVIEW_PRODUCT_USABILITY_AUDIT.md` (branch `docs/usability-audit`).

## P5 — FUTURE ENHANCEMENTS

| ID    | Pekerjaan                                                              | Dependency                                              |
| ----- | ---------------------------------------------------------------------- | ------------------------------------------------------- |
| P5-01 | Penerima Android: uji HP fisik, lalu mode AUTO                         | HP cadangan, nomor uji, izin tertulis perusahaan, P1-02 |
| P5-02 | Pembaca AI (Claude) sebagai pembantu baca (aturan tetap deterministik) | Contoh pesan asli, persetujuan biaya                    |
| P5-03 | Halaman Users & Permissions (undangan)                                 | P1-04                                                   |
| P5-04 | Halaman Audit Trail                                                    | —                                                       |
| P5-05 | Rencana Kedatangan (daftar ETA, terpisah dari event)                   | Aturan bisnis ETA                                       |
| P5-06 | Live Operations                                                        | P1-01, P2-07                                            |
| P5-07 | Production: migration 0004–0008 dan deploy                             | Semua P1, persetujuan eksplisit pemilik                 |

## Urutan yang disarankan

1. **P1-04** (Auth, oleh pemilik di dashboard) dan **P1-05** (kecil).
2. **P1-03** (CI dan pengaman bundle), supaya semua perubahan berikutnya dites otomatis.
3. Pemilik menjawab **OQ-02, OQ-03, OQ-04, OQ-07** dan memastikan arti DATE DAR, lalu mengirim contoh pesan dan DAR asli.
4. **P1-01** + **P2-01** + **P2-02**, karena ketiganya terkait finalisasi.
5. **P1-02** + **P2-05** (Stop/Continue), lalu **P2-03** (REMARK dari Review).
6. **P2-04** + **P2-06** (DAR).
7. **P3**, lalu **P4**.
8. **P5**, setelah semua di atas selesai dan pemilik menyetujui. Termasuk Production.
