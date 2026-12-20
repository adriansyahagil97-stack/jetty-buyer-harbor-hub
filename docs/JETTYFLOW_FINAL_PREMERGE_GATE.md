# JETTYFLOW — Final Pre-Merge Security & Integration Gate

Tanggal: 20-12-2026. Semua hasil di bawah dijalankan **ulang** pada commit terbaru untuk laporan ini; tidak ada angka yang disalin dari laporan lama. Database yang dipakai: PostgreSQL 16 sementara di sesi kerja. Preview hanya **dibaca** (hak akses, jumlah admin); Production tidak disentuh.

## 1. Ringkasan eksekutif

| Keputusan                | Hasil                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| Merge ke `dev`           | **READY TO MERGE WITH CONDITIONS**                                                          |
| Migration 0008 → Preview | **READY FOR PREVIEW MIGRATION** (setelah persetujuan pemilik, dengan prosedur di bagian 13) |

- Tidak ada kegagalan tes: aplikasi 336/336, database 8 rangkaian lulus penuh di 0008, 0007, dan setelah rollback, E2E 126/126 (0007) dan 128/128 (0008).
- Tidak ada temuan Critical/High yang terbuka **di kode yang diperiksa**. F-1 dan T3-12 ditutup oleh 0008 itu sendiri, sehingga baru tertutup di Preview setelah 0008 dijalankan.
- Dua temuan baru (Low), keduanya bukan pemblokir: G-01 (teks halaman Perangkat mendahului 0008) dan G-02 (Dashboard memuat ±40 detik saat server mati).

## 2. Branch dan commit yang diperiksa

| Branch                        | Commit    | Dicek di GitHub (`git ls-remote`) |
| ----------------------------- | --------- | --------------------------------- |
| `feature/f1-security-tahap3`  | `9499107` | ya                                |
| `feature/ui-foundation`       | `371b943` | ya                                |
| `feature/improvement-program` | `433d4e5` | ya                                |
| `dev` (dasar)                 | `c99d570` | ya, tidak berubah                 |
| `main`                        | `119b0e6` | ya, tidak berubah                 |

Ketiga branch berakar di `dev @ c99d570`. **Kandidat gabungan** dibuat lokal (tidak di-push): `dev` + keamanan + tampilan + dokumen, digabung berurutan dengan `--no-ff`. **Tidak ada konflik.** Isi `0008_reading_guard.sql` di kandidat identik byte-per-byte dengan `9499107`; sejak audit terakhir (`a17eac1`) branch keamanan hanya mengubah `src/server.ts`, tesnya, dan laporan.

## 3. Status regresi migration 0008 — SELESAI

| Masalah lama                       | Penyebab                                                                                                     | Penyelesaian (tanpa melonggarkan 0008)                                                                                                                        | Hasil sekarang             |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `dbtest_intake` 32/59              | Data uji buatan tangan tidak realistis: tanggal yang tidak tertulis di pesan; jam kejadian sesudah jam kirim | Fixture dibuat seperti hasil pembaca asli: tanggal hanya bila tertulis, jam kirim 18:00. 3 kasus diberi teks bukti yang lengkap (ARV kini menyebut "JETTY 1") | 59/59                      |
| `dbtest_device` berhenti langkah 1 | Tes membuat HP dengan mode AUTO, yang kini dikunci 0008                                                      | Tes mengenali 0008: memeriksa AUTO **ditolak**, lalu membuka kunci hanya di database sementara untuk menguji jalur otomatis                                   | 55/55 (0008), 49/49 (0007) |

Pemeriksaan bahwa validasi tetap ketat:

- Aturan 0008 tidak berubah sejak audit; perubahan fixture hanya di file tes.
- Kasus r15 sekarang menerima dua alasan Review (`TANGGAL_TIDAK_PASTI` atau `WAKTU_SESUDAH_PESAN`), tetapi **tetap mewajibkan status REVIEW dan tidak ada event tersimpan**.
- Kasus yang harus ditolak tetap ditolak atau masuk Review:
  - ETA, rencana, antre, belum, dan pertanyaan;
  - jam tidak tertulis, jam ambigu, dan rentang waktu;
  - ARV tanpa jetty, nama mirip, dan trik teks;
  - bacaan palsu: `guard_corpus` menolak 20/20 serangan dan 51/51 bacaan "pasti" yang dipalsukan.
- Pesan asli tidak bisa diubah: E2E "R-creator: teks asli pesan tidak bisa diubah" lulus, dan tidak ada hak UPDATE pada `incoming_messages` untuk anon/authenticated.
- Setiap event mengutip teks pesannya: E2E "setiap kejadian dari pesan mengutip teks yang ada di pesannya" dan "setiap kejadian di laporan ada di database dan punya pesan sumber" lulus.

## 4. Audit database security

Diperiksa pada database sementara 0000–0008 yang hak aksesnya disamakan persis dengan Preview (56 hak tabel anon/authenticated dibaca dari Preview):

| Pemeriksaan                                                                                          | Hasil                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tabel tanpa RLS                                                                                      | 0                                                                                                                                                        |
| Fungsi SECURITY DEFINER                                                                              | 45, **semua** dengan `search_path` tetap                                                                                                                 |
| Fungsi yang bisa dipanggil `anon`                                                                    | 4: `ingest_device_pair/config/push` (memeriksa HMAC + nonce + waktu sendiri), `norm_name` (fungsi teks murni)                                            |
| Fungsi pembantu `_*` yang bisa dipanggil `authenticated`                                             | 0                                                                                                                                                        |
| Hak INSERT/UPDATE/DELETE/TRUNCATE authenticated pada tabel bukti, event, nomor sandar, audit, Review | 0 (semua lewat fungsi)                                                                                                                                   |
| Hak dicabut oleh 0008 (dibanding Preview)                                                            | 15: INSERT pada `incoming_messages`, `ai_extractions`, `activity_message_links`; TRUNCATE/TRIGGER/REFERENCES pada `ai_usage_daily`, `berthing_sequences` |
| Pemalsuan bacaan oleh perangkat (RPC langsung)                                                       | Ditolak (E2E "F-1 ... -> ditolak")                                                                                                                       |
| Pemalsuan metadata pesan                                                                             | Ditolak (`dbtest_guard_deep` D5, 9 pemeriksaan)                                                                                                          |
| Replay dan duplikat                                                                                  | Nonce dipakai ulang → 409; kirim ulang → tercatat satu kali (E2E D4, H2)                                                                                 |
| Multi-event satu pesan                                                                               | Setiap event diperiksa sendiri (D1)                                                                                                                      |
| Dijalankan 2×                                                                                        | Tanpa error                                                                                                                                              |
| Rollback 2×                                                                                          | Selisih hak tabel **0**, selisih hak fungsi **0**, sisa fungsi/trigger/setting 0008 **0**, skema sama (selisih hanya token acak `pg_dump`)               |
| Data historis                                                                                        | Hash data identik: sebelum, sesudah 0008 ×2, sesudah rollback ×2, sesudah dijalankan lagi                                                                |
| Review lama (dibuat sebelum 0008)                                                                    | 20 tugas terbuka; satu diputuskan sesudah 0008 → REJECTED, berhasil                                                                                      |

Database tetap menjadi lapisan validasi utama:

- hasil bacaan dari browser atau perangkat diperiksa ulang terhadap teks pesan di dalam database;
- tidak ada jalur menulis langsung ke tabel.

## 5. Status Android REVIEW_ONLY — TERKUNCI (setelah 0008)

Uji langsung di database sementara dengan 0008 (kunci aktif):

| Percobaan                                            | Hasil                                                        |
| ---------------------------------------------------- | ------------------------------------------------------------ |
| Admin membuat HP baru (tanpa memilih mode)           | Dibuat dengan **REVIEW_ONLY**                                |
| Admin membuat HP dengan mode AUTO                    | `AUTO_MODE_LOCKED`                                           |
| Admin mengubah HP ke AUTO                            | `AUTO_MODE_LOCKED`                                           |
| Koordinator / Staf mengubah mode                     | `FORBIDDEN`                                                  |
| Koordinator / Staf membuka kunci (`app_settings`)    | 0 baris berubah (RLS: hanya Admin)                           |
| Tanpa login mengubah mode                            | `permission denied`                                          |
| Mengubah tabel `ingest_devices` langsung (siapa pun) | `permission denied`                                          |
| Perangkat sendiri                                    | Fungsi perangkat tidak punya parameter mode; tidak ada jalur |

Ditambah `dbtest_device` 55/55 dan `dbtest_guard_deep` D7: 5 pesan HP yang jelas semuanya masuk Review, dengan 0 aktivitas, 0 event, dan 0 nomor sandar. Membuka kunci hanya bisa dilakukan Admin dan tercatat di audit.

**Catatan:** jalur otomatis HP di E2E (S2–S8 "PROCESSED") diuji dengan kunci dibuka **khusus di database sementara**. Tidak ada HP operasional yang dipakai.

## 6. Kompatibilitas UI dan keamanan

| Pertanyaan                                | Jawaban dan bukti                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI butuh struktur dari 0008?              | Tidak. Dashboard hanya membaca tabel yang sudah ada sejak 0004–0007                                                                                                                                                                                                                                           |
| Kode baru jalan di database tanpa 0008?   | Ya: E2E 126/126 dengan Worker kandidat pada database 0007; kueri Dashboard berhasil untuk keempat peran                                                                                                                                                                                                       |
| Kontrak API/tipe bertentangan?            | Tidak: `tsc` bersih pada kandidat; tidak ada konflik gabung                                                                                                                                                                                                                                                   |
| Rute lama                                 | `app-routing.test.tsx` 6/6 (termasuk `/activities`, `/activities/new`, detail, `/about`); alamat lama tidak berubah                                                                                                                                                                                           |
| Dashboard membaca data asli dengan benar? | Kueri Dashboard yang sebenarnya dijalankan lewat gateway lokal sebagai Admin/Koordinator/Pembuat/Staf, lalu dibandingkan dengan hitungan SQL langsung: aktif 6, hari ini 0, CSOF hari ini 0, belum lengkap 6, BBA 3/BC 3, Jetty 1: 0 sandar/2 tiba, Jetty 2: 1 sandar/1 tiba, Review terbuka 17 — **identik** |
| Tanpa login                               | Semua kueri Dashboard ditolak                                                                                                                                                                                                                                                                                 |
| Tombol Muat ulang                         | Diuji di browser: permintaan data 1 → 2 setelah ditekan, angka berubah 1 → 3 mengikuti data baru                                                                                                                                                                                                              |
| Loading / kosong / galat / tanpa peran    | Ada; tes komponen + browser. Lihat G-02 untuk lamanya galat muncul                                                                                                                                                                                                                                            |
| Angka dibuat-buat                         | Tidak ada; semua dari baris database                                                                                                                                                                                                                                                                          |

### G-01 (Low) — Teks halaman Perangkat mendahului 0008

Branch keamanan mengubah halaman Perangkat:

- HP baru default REVIEW_ONLY;
- ada tulisan "Mode otomatis dikunci";
- tombol "Ganti ke otomatis" tetap ada (yang menolak adalah database).

Bila kode ini digabung tetapi 0008 belum dijalankan, database Preview (0007) **masih menerima** AUTO, sehingga tulisan "dikunci" belum benar. Sebaliknya, bila 0008 dijalankan sebelum kode digabung, form lama yang default AUTO akan gagal membuat HP (gagal aman).

**Syarat:** gabungkan branch keamanan, lalu jalankan 0008 di sesi yang sama. Risiko nyata kecil, karena di Preview hanya ada 1 perangkat dan statusnya REVOKED.

### G-02 (Low, UX) — Dashboard memuat ±40 detik saat server mati

Diukur di browser: pesan "Data operasional gagal dimuat" baru muncul setelah ±40 detik dan 17 percobaan. Penyebabnya dua lapis percobaan ulang:

- `postgrest-js` mencoba ulang 503/520 dan galat jaringan;
- React Query mencoba ulang 3× (bawaan `new QueryClient()` di `src/router.tsx`).

Sifat ini **sudah ada sebelumnya** di semua halaman, bukan khusus Dashboard. Tidak ada data salah yang ditampilkan: kerangka memuat tetap terlihat.

Usulan untuk Phase 4: tampilkan "Masih mencoba menghubungi server…" setelah ±8 detik, atau batasi percobaan ulang. Belum diubah, sesuai aturan "laporkan dulu".

## 7. Daftar test suite dan hasilnya (kandidat gabungan)

### Aplikasi (Vitest) — 336 lulus, 0 gagal, 0 dilewati

| File                         | Lulus | File                             | Lulus |
| ---------------------------- | ----: | -------------------------------- | ----: |
| activities.test.ts           |    22 | intake-page.test.tsx             |     6 |
| activity-list.test.ts        |     5 | intake-parser-regression.test.ts |   148 |
| activity-permissions.test.ts |     7 | intake-pipeline.test.ts          |     9 |
| app-routing.test.tsx         |     6 | intake-rules-reader.test.ts      |    14 |
| change-log-query.test.ts     |     2 | intake-share.test.ts             |     8 |
| daily-report.test.ts         |    12 | intake-whatsapp.test.ts          |     4 |
| dashboard.test.tsx           |    11 | master-data.test.ts              |    10 |
| device-ingest.test.ts        |    19 | permissions.test.ts              |    10 |
| devices-page.test.tsx        |     8 | report-panel.test.tsx            |     2 |
| intake-claude-reader.test.ts |     6 | review-queue.test.tsx            |     4 |
| intake-display.test.ts       |     8 | security-headers.test.ts         |     6 |
| wita-input.test.ts           |     7 | wita.test.ts                     |     2 |

### Database (PostgreSQL 16 sementara, database baru untuk setiap rangkaian)

| Rangkaian           | 0000–0008     | 0000–0007        | 0008 lalu rollback | Gagal |
| ------------------- | ------------- | ---------------- | ------------------ | ----- |
| `dbtest`            | 80/80         | 80/80            | 80/80              | 0     |
| `dbtest_intake`     | 59/59         | 59/59            | 59/59              | 0     |
| `dbtest_review`     | 23/23         | 23/23            | 23/23              | 0     |
| `dbtest_device`     | 55/55         | 49/49            | 49/49              | 0     |
| `dbtest_guard`      | 37/37         | n/a (butuh 0008) | n/a                | 0     |
| `dbtest_guard_deep` | 49/49         | n/a (butuh 0008) | n/a                | 0     |
| `guard_corpus`      | LULUS 151 / 0 | n/a              | n/a                | 0     |
| `parser_pipeline`   | 71/71         | —                | —                  | 0     |

### Integrasi ujung-ke-ujung (Worker kandidat + PostgREST lokal + gateway)

| Database  | Hasil     |
| --------- | --------- |
| 0000–0007 | 126/0/126 |
| 0000–0008 | 128/0/128 |

Mencakup ARV, A/S, HCI & IDS (A/S +5), COMM (A/S +10), Stop/Continue dengan Gunung dari pesan, urutan Stop/Continue terbalik, COMP, Final Draft (tanpa jam → Review), CSOF, nomor sandar BBA berurutan, ETA → Review dan tidak bisa disetujui sebagai kejadian, ARV tanpa Jetty → Review, replay, kirim ulang, database mati, serta Daily Activity Report (kronologis, WITA, tanpa ETA, setiap baris punya pesan sumber).

**Tidak dijalankan:**

- aplikasi Android di HP fisik (butuh HP cadangan);
- uji Android unit (kode Android tidak berubah sejak 23/23 terakhir dan dibekukan);
- apa pun di Preview atau Production (dilarang tanpa persetujuan).

## 8. Typecheck, lint, build (kandidat)

| Pemeriksaan                       | Hasil                                                                                                                                                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsc --noEmit`                    | Bersih                                                                                                                                                                                                              |
| ESLint, 35 file TS yang berubah   | 0 galat, 0 peringatan                                                                                                                                                                                               |
| Prettier, semua file yang berubah | Bersih                                                                                                                                                                                                              |
| ESLint seluruh `src`              | 1025 galat format + 6 peringatan, **semuanya sudah ada** di `dev` (1037 galat + 6 peringatan yang sama). 982 di file bawaan `src/integrations/supabase/*` yang tidak boleh diedit. Kandidat tidak menambah satu pun |
| `vite build` (Worker produksi)    | Berhasil                                                                                                                                                                                                            |

## 9. Status Supabase Auth

Fakta dari kode:

- Aplikasi **menyediakan pendaftaran publik** (mode "daftar" di `/auth`).
- Akun baru **tidak mendapat peran**. Semua data operasional memerlukan peran (RLS `has_any_role`), dan ini sudah diuji: akun tanpa peran tidak melihat data apa pun.
- Admin pertama hanya diberikan ke alamat email yang ditetapkan **dan sudah terverifikasi**, dan **hanya bila belum ada Admin**. Preview (dibaca): sudah ada 1 Admin, 1 akun, 0 akun tanpa peran, 0 akun belum terverifikasi.

| #   | Pengaturan                      | Bisa dicek dari kode                                        | Harus dicek di Dashboard | Butuh izin/akses admin untuk diubah |
| --- | ------------------------------- | ----------------------------------------------------------- | :----------------------: | :---------------------------------: |
| 1   | Pendaftaran publik              | Sebagian: UI menawarkan daftar; dampak dibatasi RLS         |            ✔             |                  ✔                  |
| 2   | Konfirmasi email wajib          | Tidak (penting untuk aturan Admin pertama)                  |            ✔             |                  ✔                  |
| 3   | Panjang/syarat kata sandi       | Sebagian: UI minimal 8 karakter (server bisa lebih longgar) |            ✔             |                  ✔                  |
| 4   | Perlindungan kata sandi bocor   | Tidak                                                       |            ✔             |                  ✔                  |
| 5   | Site URL                        | Tidak                                                       |            ✔             |                  ✔                  |
| 6   | Redirect URLs                   | Sebagian: kode memakai `origin/reset-password` dan `origin` |            ✔             |                  ✔                  |
| 7   | Masa JWT + rotasi refresh token | Tidak                                                       |            ✔             |                  ✔                  |
| 8   | Rate limit email/OTP            | Tidak                                                       |            ✔             |                  ✔                  |
| 9   | Penyedia login lain             | Sebagian: kode hanya memakai email + kata sandi             |            ✔             |                  ✔                  |
| 10  | MFA untuk Admin                 | Tidak dipakai di kode                                       |            ✔             |                  ✔                  |
| 11  | Template email reset            | Tidak                                                       |            ✔             |                  ✔                  |

Semua 11 butir **belum diperiksa** di Dashboard. Izin akses saya tidak mencakup pengaturan Auth, dan tidak diminta.

## 10. Risiko yang masih tersisa

| Risiko                                                        | Tingkat        | Status                                   |
| ------------------------------------------------------------- | -------------- | ---------------------------------------- |
| F-1 / T3-12 / T3-10 terbuka di Preview sampai 0008 dijalankan | Medium–High    | Ditutup oleh 0008 (menunggu persetujuan) |
| G-01 teks Perangkat mendahului 0008                           | Low            | Syarat merge (bagian 12)                 |
| G-02 galat Dashboard muncul ±40 detik                         | Low            | Usulan Phase 4                           |
| F-4 penundaan pemasangan HP                                   | Low            | Diterima sementara                       |
| T3-06b `drizzle-kit`/esbuild (hanya alat dev)                 | Moderate (dev) | Menunggu keputusan                       |
| T3-11 CSP penuh                                               | Low            | Terbuka                                  |
| Supabase Auth belum diperiksa (termasuk konfirmasi email)     | Unknown        | Pemilik                                  |
| Android belum diuji di HP fisik                               | —              | Terblokir HP cadangan                    |
| Tidak ada CI                                                  | Low            | Menunggu keputusan                       |

## 11. Blocker yang wajib diperbaiki

**Tidak ada blocker kode** untuk merge ke `dev`. Yang wajib adalah **urutan dan syarat** di bagian 12 dan 13, serta persetujuan pemilik.

## 12. Rekomendasi merge ke `dev` — READY TO MERGE WITH CONDITIONS

1. Urutan merge `--no-ff`: `feature/f1-security-tahap3` → `feature/ui-foundation` → `feature/improvement-program`.
2. Setelah merge: jalankan ulang Vitest + `tsc` + build di `dev` sebelum push.
3. Jalankan 0008 di Preview **di sesi yang sama**, segera setelah Cloudflare selesai membangun `dev` (menutup G-01).
4. `main` tidak disentuh.

## 13. Rekomendasi migration 0008 ke Preview — READY FOR PREVIEW MIGRATION

Syarat dan prosedur:

1. Persetujuan eksplisit pemilik.
2. Snapshot baca-saja sebelum: jumlah baris, hash data, hak akses, dan daftar fungsi.
3. Jalankan `0008_reading_guard.sql`, lalu ulangi sekali untuk membuktikan aman dijalankan ulang.
4. Snapshot sesudah: data harus identik, hak akses berubah persis 15 baris seperti bagian 4.
5. Uji serangan lewat Preview dengan pesan bertanda `[UJI]`: F-1 RPC langsung, ETA tersamar, dan INSERT langsung. Pesan uji ditandai dan bisa dibersihkan lewat fungsi yang ada.
6. Rollback siap: `0008_reading_guard_down.sql`. Catatan: rollback membuka F-1 lagi.
7. Kredensial baca Preview berakhir sekitar 26-12-2026, jadi lakukan sebelum tanggal itu.

## 14. Pengujian Preview setelah merge

1. Build Cloudflare `dev` berhasil; halaman terbuka di HP Android.
2. Header keamanan ada; `http://` dialihkan ke `https://` (308).
3. Login, menu baru, Dashboard (angka dibandingkan dengan hitungan SQL baca-saja), About, dan footer.
4. Barge Activities, Incoming Messages (tempel pesan `[UJI]`), Review Center (Setujui/Ubah/Tolak), dan Daily Activity Report per aktivitas.
5. Perangkat Penerima: HP baru REVIEW_ONLY; AUTO ditolak (setelah 0008).
6. Tombol "Bagikan" Android masih menampilkan JETTYFLOW.
