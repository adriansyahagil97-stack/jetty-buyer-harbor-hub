# JETTYFLOW — Phase 4B: Database Guard Alignment (Migration 0012)

Tanggal: 23-12-2026 (WITA). Lingkungan: **lokal saja** (PostgreSQL 17 sementara, dibuang setelah uji).
Preview dan Production **tidak diakses dan tidak diubah**. Tidak ada commit, push, merge, deploy, atau
migration jarak jauh. Mode Bayangan tetap berlaku dan Mode Otomatis tetap terkunci.

Catatan: pesan perintah Phase 4B terpotong di poin 3 ("Implementasi terkini `src/lib/int…`"). Bagian
yang tidak terbaca dikerjakan dengan langkah standar: inspeksi, migration dan rollback, uji di database
sementara, regresi penuh, lalu laporan. Bila ada syarat lain di bagian yang hilang, mohon dikirim ulang.

## 1. Masalah (temuan P4-3 dari Phase 4)

Pembaca (`src/lib/intake/rules-reader.ts`, `PLAN_WORDS`) sudah mengenali kata jadwal sejak Phase 4.
Pengaman database dari migration 0008 (`_reading_guard`, memakai daftar kata `_rg_plan_words()`) **belum**.
Akibatnya, pembacaan "yakin" yang dikirim langsung ke database lewat RPC lolos dan tercatat sebagai
kejadian nyata. Contoh pembacaan seperti itu: dari aplikasi lama di cache, atau dipalsukan oleh pengguna
yang login dengan peran operator.

## 2. Inspeksi sebelum implementasi

| Yang diperiksa                                         | Temuan                                                                                                                                        |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| 0008 `_reading_guard`                                  | Memakai `_rg_plan_words()` di 3 tempat: baris bukti, judul rencana di atas baris bukti, dan alasan Stop Loading. Ketiganya tidak perlu diubah |
| 0009, 0010, 0011                                       | Tidak ada yang mengganti `_rg_plan_words()` atau `_reading_guard`                                                                             |
| Pembaca `PLAN_WORDS`                                   | Kata baru: jadwal, dijadwalkan, terjadwal, schedule, scheduled, expected, expecting, proyeksi, projected. Semua kata boleh berakhiran "-nya"  |
| Daftar kata lain (menunggu, hari relatif, bukan jetty) | Sudah sama antara pembaca dan database                                                                                                        |
| Tes penjaga kesamaan                                   | **Belum ada.** Inilah sebabnya kedua daftar bisa berbeda tanpa ketahuan                                                                       |

Kesimpulan: perbaikan cukup dengan **mengganti satu fungsi daftar kata**. Tidak perlu mengubah apa pun di
luar fungsi pengaman.

## 3. Migration 0012

**File:**

- `docs/jettflow/proposed-migrations/0012_guard_plan_words.sql`
- `docs/jettflow/proposed-migrations/0012_guard_plan_words_down.sql` (rollback: mengembalikan daftar
  0008 persis)

**Isi:** hanya `create or replace function public._rg_plan_words()` dengan daftar kata yang sama persis
dengan pembaca. Fungsi ini tetap tidak bisa dipanggil oleh `anon` atau `authenticated`. `create or replace`
mempertahankan izin lama; baris `revoke` hanya menegaskan ulang.

**Yang tidak berubah:** tabel, kolom, data, RLS, kebijakan, role, grant, trigger, pengaturan, dan mode
perangkat.

## 4. Bukti

### 4.1 Sebelum dan sesudah (suite baru `dbtest_guard_plan_words.sql`, 30 pemeriksaan)

Setiap tongkang uji diberi ARV nyata dulu. Dengan begitu, bacaan A/S palsu **pasti** tercatat jika tidak
ada yang menahan, dan hanya cek kata jadwal yang bisa menahannya.

| Database                                                           | Hasil                   | Arti                                                                                                                                        |
| ------------------------------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 0000–0010 **tanpa** 0012 (skema yang sama dengan Preview sekarang) | 13 lulus / **17 gagal** | 13 bacaan palsu kata jadwal **tercatat sebagai kejadian nyata** (APPLIED), juga judul "Jadwal besok:" dan alasan Stop "expected heavy rain" |
| 0000–0010 + 0012                                                   | **30/30**               | Semua bacaan palsu ditahan: REVIEW dengan alasan RENCANA_BUKAN_KEJADIAN, 0 kejadian                                                         |
| 0000–0011 + 0012                                                   | **30/30**               | Sama                                                                                                                                        |

Yang diuji:

- **14 bacaan palsu:** Schedule, Scheduled, Dijadwalkan, Terjadwal, Jadwal, Jadwalnya, Rencananya,
  Perkiraannya, Expected, Expecting, Projected, Proyeksi, SCHEDULE (huruf besar), dan ETA sebagai pembanding.
- **Judul rencana:** "Jadwal besok:" di atas baris A/S.
- **Kejadian nyata tetap tercatat:**
  - ARV;
  - A/S dengan kata "penjadwalan" (bukan kata "jadwal");
  - Stop Loading "menunggu assist tug".
- **Rollback di dalam suite:**
  - setelah 0012 dibatalkan, bacaan palsu "Schedule alongside" **lolos lagi**; ini membuktikan tes
    benar-benar melihat celahnya;
  - 0012 dipasang lagi dua kali (bisa dijalankan berulang), lalu bacaan palsu ditahan lagi.
- **Fungsi:** tidak bisa dipanggil `anon` dan `authenticated`, tetap `immutable`, `search_path` tetap.

### 4.2 Tidak ada perubahan di luar fungsi pengaman

Seluruh isi database dibandingkan sebelum dan sesudah 0012: 872 objek, terdiri dari fungsi beserta isi
dan izinnya, kolom tabel, status RLS, kebijakan RLS, grant tabel, trigger, dan isi `app_settings`.

| Perbandingan                             | Objek berbeda                                                                     |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| 0000–0011 vs 0000–0011 + 0012            | **1**: isi `_rg_plan_words()` saja (hash `d45deeff…` → `61f80266…`). Izinnya sama |
| 0000–0010 vs 0000–0010 + 0012            | **1**: sama                                                                       |
| 0000–0011 vs 0000–0011 + 0012 + rollback | **0**: identik                                                                    |

### 4.3 Tes kesamaan pembaca dan database (baru)

`src/test/guard-plan-words-parity.test.ts`, 25 tes:

- daftar kata di 0012 **sama persis dan berurutan sama** dengan `PLAN_WORDS` pembaca;
- bagian "tidak jadi" dan "e.t.a" juga sama;
- 15 kalimat rencana tertangkap oleh pola database dan juga oleh pembaca;
- 7 kalimat kejadian nyata tidak tertangkap.

Tes ini akan gagal jika suatu saat satu daftar diubah tanpa yang lain.

### 4.4 Regresi penuh

| Suite                                      |                   0000–0010 + 0012 | 0000–0011 + 0012 |
| ------------------------------------------ | ---------------------------------: | ---------------: |
| `dbtest_guard_plan_words.sql` (baru)       |                              30/30 |            30/30 |
| `dbtest.sql`                               |                              80/80 |            80/80 |
| `dbtest_intake.sql`                        |                              59/59 |            59/59 |
| `dbtest_review.sql`                        |                              23/23 |            23/23 |
| `dbtest_review_rls.sql`                    |                              31/31 |            31/31 |
| `dbtest_message_privacy.sql`               |                              45/45 |            45/45 |
| `dbtest_device.sql`                        |                              55/55 |            55/55 |
| `dbtest_guard.sql`                         |                              37/37 |            37/37 |
| `dbtest_guard_deep.sql`                    |                              49/49 |            49/49 |
| `dbtest_group_identity.sql`                |                                  — |            14/14 |
| `guard_corpus.ts`                          |                      151 lulus / 0 |    151 lulus / 0 |
| `parser_pipeline.ts`                       |                              71/71 |            71/71 |
| `stage2_e2e.ts` (Worker lokal)             |                            140/140 |          141/141 |
| `phase4_corpus_e2e.ts` (Worker lokal)      |                              79/79 |            79/79 |
| Vitest (27 file)                           | 470/470 (445 sebelumnya + 25 baru) |                  |
| TypeScript                                 |                            0 error |                  |
| ESLint dan Prettier pada file yang berubah |                             bersih |                  |
| `bun run build`                            |                           berhasil |                  |

Android tidak diubah, jadi tidak diuji ulang. Hasil terakhirnya di Phase 4: 34/34, lint bersih.

### 4.5 Kegagalan selama pengerjaan (semuanya di tes saya, bukan di 0012)

1. Pemeriksaan rollback awalnya gagal. Penyebabnya, A/S butuh aktivitas yang sudah ada, jadi bacaan
   palsu tertahan karena AKTIVITAS_TIDAK_DITEMUKAN, bukan karena kata jadwal. Perbaikannya: setiap
   tongkang uji diberi ARV nyata dulu. Tes menjadi lebih ketat, tidak lebih longgar.
2. Fungsi bantu tes sempat dibuat dengan peran yang salah (`permission denied for schema t`). Fungsi itu
   dipindah ke bagian pemilik database.

## 5. Risiko yang tersisa

- 0012 belum ada di Preview. Sampai diterapkan, celah P4-3 masih terbuka di Preview: hanya untuk
  pengguna yang login dengan peran operator, yang memang sudah bisa menambah kejadian lewat form.
- Daftar kata tetap daftar. Kata rencana yang belum pernah terlihat (singkatan lokal, salah ketik)
  belum dikenali, dan perlu contoh pesan asli.
- Kata "expected" di dalam alasan Stop ("Stop loading expected heavy rain") sekarang masuk Review.
  Perilaku ini sama dengan pembaca dan disengaja (aman), tetapi bisa menambah Review bila operator
  menulis seperti itu.

## 6. Usulan prosedur penerapan ke Preview (belum dijalankan, menunggu persetujuan)

1. Read-only: catat hash `_rg_plan_words()` di Preview. Diharapkan `d45deeff…` (versi 0008). Jika berbeda,
   berhenti.
2. Snapshot read-only seperti 4.2 (fungsi, RLS, kebijakan, grant, trigger).
3. Terapkan `0012_guard_plan_words.sql` saja.
4. Read-only: hash menjadi `61f80266…`, izin fungsi tetap, dan snapshot berbeda hanya pada satu baris itu.
5. Uji [UJI] di Preview dengan satu bacaan palsu "Schedule alongside" pada tongkang uji: harus REVIEW
   dengan alasan RENCANA_BUKAN_KEJADIAN. Data uji tidak dihapus.
6. Rollback bila perlu: `0012_guard_plan_words_down.sql`, lalu hash kembali `d45deeff…`.

## 7. File yang berubah di Phase 4B

| File                                                               | Status                                  |
| ------------------------------------------------------------------ | --------------------------------------- |
| `docs/jettflow/proposed-migrations/0012_guard_plan_words.sql`      | baru                                    |
| `docs/jettflow/proposed-migrations/0012_guard_plan_words_down.sql` | baru                                    |
| `docs/jettflow/db-tests/dbtest_guard_plan_words.sql`               | baru                                    |
| `src/test/guard-plan-words-parity.test.ts`                         | baru                                    |
| `docs/jettflow/db-tests/README.md`                                 | satu baris tabel                        |
| `docs/reports/JETTYFLOW-PHASE-4-AUTOMATION-AUDIT.md`               | catatan bahwa P4-3 ditutup secara lokal |
| `docs/reports/JETTYFLOW-PHASE-4B-GUARD-ALIGNMENT.md`               | baru (laporan ini)                      |

Pekerjaan lokal Phase 1–4 tetap utuh dan tidak ditimpa.

## 8. Status

| Hal                          | Status                                                   |
| ---------------------------- | -------------------------------------------------------- |
| P4-3 (lokal)                 | **Ditutup.** Diuji 30/30 di dua skema, rollback terbukti |
| P4-3 (Preview)               | Terbuka sampai 0012 diterapkan dengan persetujuan        |
| Security (penilaian Phase 4) | Tetap **PARTIAL** sampai 0012 ada di Preview             |
| Mode Otomatis                | **Tidak siap**, tetap terkunci                           |
