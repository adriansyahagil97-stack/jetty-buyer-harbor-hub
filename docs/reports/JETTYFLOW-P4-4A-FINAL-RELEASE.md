# JETTYFLOW — P4-4a Final Implementation & Preview Release

| Item          | Isi                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Tanggal       | 24-12-2026 (WITA)                                                                                                      |
| Keputusan     | P4-4 (23-12-2026), P4-4a (23-12-2026, diperjelas 24-12-2026), aturan waktu 24-12-2026                                  |
| Aturan bisnis | BR-T-11, BR-T-12 (diperjelas), BR-T-13 (baru) — `docs/JETTYFLOW_BUSINESS_RULES.md` v1.3 (branch `docs/business-rules`) |
| Lingkungan    | Lokal (PostgreSQL 17 sementara), Supabase **Preview** `zlwlfngsjnwqhcwslggn`, Cloudflare Worker `jettyflow-preview`    |
| Production    | **Tidak disentuh**                                                                                                     |
| Mode AUTO     | **Tetap terkunci** (`device_auto_mode.allowed = false`; perangkat REVIEW_ONLY/ACTIVE dan AUTO/REVOKED tidak berubah)   |

Laporan ini menggantikan `JETTYFLOW-P4-4A-MIGRATION-0013.md` (versi lokal dengan tafsiran ketat opsi C).

## 1. Branch dan commit

| Branch                           | Commit                                                        | Isi                                                                                      |
| -------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `feature/whatsapp-intake-phase1` | `9ba34fa` (dibuat dari `dev` @ `87d2782`)                     | Migration 0013 final, aplikasi, tes, dan pekerjaan lokal Phase 1–4D yang belum di-commit |
| `dev`                            | `9ba34fa` lalu commit laporan ini (fast-forward, tanpa force) | Rilis Preview                                                                            |
| `docs/business-rules`            | `3d3e078`                                                     | Aturan bisnis v1.3, log keputusan, gap analysis                                          |
| `main`                           | `119b0e6` (tidak berubah)                                     | —                                                                                        |

APK `artifacts/android/JETTYFLOW-Penerima-UJI-0.2.0.apk` tidak di-commit.

## 2. Aturan yang diterapkan

**Normalisasi waktu (BR-T-13).** Semua waktu dalam WITA. Detik dibuang lebih dulu.

- A/S selalu dibulatkan **naik** ke kelipatan 5 menit.
- Kejadian lain (ARV, HCI & IDS, COMM, STOP, CONTINUE, COMP, FINAL DRAFT, CSOF) dibulatkan ke kelipatan 5 menit **terdekat**.
- Fungsi database `_jf_round_time` dipakai oleh semua jalur tulis: formulir buat aktivitas, koreksi BG/ARV, tambah/ubah kejadian, pesan masuk, Review. Trigger `activity_events_round_time` menangani penulis lain.
- Waktu asli (diketik atau tertulis di pesan) disimpan di kolom baru `activity_events.source_occurred_at`. Waktu penerimaan pesan tetap di `incoming_messages`. Teks pesan tidak pernah diubah.
- Aplikasi memakai aturan yang sama (`roundEventTime` di `src/lib/activities.ts`) hanya untuk menampilkan "Dicatat sebagai …". Penentu akhirnya tetap database.

**AUTO dan laporan aktual.**

- A/S membuat HCI & IDS AUTO pada A/S + 5 dan COMM AUTO pada A/S + 10 (dari A/S yang sudah dibulatkan).
- Bila pesan atau Review yang disetujui melaporkan HCI & IDS / COMM dengan jam berbeda, baris AUTO **diganti pada baris yang sama**: id sama, tidak ada baris kedua. Sumbernya menjadi AI, pesan ditautkan, dan audit mencatat `AUTO hh:mm -> AI hh:mm`.
- Jam aktual yang sama dengan AUTO tidak mengubah waktu. Statusnya DUPLICATE, dan pesannya ditautkan ke baris.
- Laporan kedua dengan jam lain masuk Review (KONFLIK).

**Koreksi A/S (BR-T-12).**

- A/S baru dibulatkan naik. HCI & IDS / COMM yang masih AUTO ikut dihitung ulang. Yang manual atau yang sudah diganti laporan aktual tidak digeser.
- Koreksi diperbolehkan selama kronologi akhir A/S → HCI & IDS → COMM sah.
- Bila kronologi akhir tidak sah, koreksi ditolak seluruhnya (`AS_KOREKSI_KONFLIK`). Detailnya menyebut kejadian dan sumbernya, dan tidak ada perubahan sebagian.
- A/S lain yang datang dari pesan masuk Review.

**Urutan ketat.** HCI & IDS harus sesudah A/S dan sebelum COMM. Menit yang sama dianggap tidak sah.

## 3. File yang berubah (inti P4-4a)

| File                                                                                | Perubahan                                                                                                                                          |
| ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/jettflow/proposed-migrations/0013_hci_ids_chronology.sql` (+ `_down.sql`)     | Migration final: pembulatan, kolom `source_occurred_at`, pemeriksaan kronologi + trigger deferred, `_record_reported_event`, intake/Review, grants |
| `src/lib/activities.ts`                                                             | `roundEventTime`, `roundingNote`, `eventBlockers` (simulasi kronologi akhir), `asCorrectionPreview` (A/S dibulatkan), pesan error                  |
| `src/components/activity/activity-dialogs.tsx`                                      | Formulir menampilkan "Dicatat sebagai …", hitung ulang AUTO, alasan penolakan                                                                      |
| `src/components/activity/activity-detail.tsx`, `src/lib/activity-api.ts`            | Timeline menampilkan "(dilaporkan hh:mm)"                                                                                                          |
| `src/components/intake/intake-page.tsx`, `src/lib/intake/types.ts`                  | Pesan Masuk menampilkan jam laporan dan jam AUTO yang digantikan                                                                                   |
| `docs/jettflow/db-tests/dbtest_hci_chronology.sql`                                  | Ditulis ulang: 108 pemeriksaan                                                                                                                     |
| `docs/jettflow/db-tests/dbtest_hci_concurrency.sh`                                  | 9 pemeriksaan, termasuk dua laporan COMM bersamaan                                                                                                 |
| `docs/jettflow/db-tests/dbtest_hci_ids.sql`, `dbtest.sql`                           | Disesuaikan secara terbuka (komentar di file): pembulatan mengubah 5a/5b; 5d/5e ditambahkan                                                        |
| `src/test/hci-chronology-0013.test.ts`, `src/test/event-dialog-chronology.test.tsx` | Tes Vitest aturan final                                                                                                                            |
| `docs/jettflow/db-tests/README.md`, `docs/jettflow/daily-activity-spec-v2.md`       | Dokumentasi                                                                                                                                        |

## 4. Hasil tes (semua dijalankan ulang 24-12-2026)

**Database lokal**

Basis A = katalog Preview (0000–0010 + 0012) + 0013. Basis B = dengan 0011 + 0013. Setiap suite memakai database baru.

| Suite                                    | Basis A     | Basis B |
| ---------------------------------------- | ----------- | ------- |
| dbtest                                   | 80/80       | 80/80   |
| dbtest_intake                            | 59/59       | 59/59   |
| dbtest_review                            | 23/23       | 23/23   |
| dbtest_review_rls                        | 31/31       | 31/31   |
| dbtest_message_privacy                   | 45/45       | 45/45   |
| dbtest_device                            | 55/55       | 55/55   |
| dbtest_guard                             | 37/37       | 37/37   |
| dbtest_guard_deep                        | 49/49       | 49/49   |
| dbtest_guard_plan_words                  | 30/30       | 30/30   |
| dbtest_hci_ids                           | 23/23       | 23/23   |
| dbtest_hci_chronology                    | 108/108     | 108/108 |
| dbtest_group_identity                    | —           | 14/14   |
| dbtest_hci_concurrency.sh                | 9/9         | —       |
| guard_corpus.ts                          | LULUS 151/0 | —       |
| parser_pipeline.ts                       | 71/71       | —       |
| stage2_e2e.ts (PostgREST + Worker lokal) | 140/140     | 141/141 |
| phase4_corpus_e2e.ts                     | 79/79       | 79/79   |

**Aplikasi**

- Vitest 530/530 (30 file). `tsc --noEmit` bersih. ESLint bersih pada file yang berubah. Prettier bersih. `bun run build` berhasil.

**Kontrol tanpa 0013**

- `dbtest_hci_chronology` berhenti di 29 lulus / 57 gagal dari 86, jadi celahnya nyata.
- `dbtest_hci_ids` 21/2 (5d, 5e).

`dbtest_hci_chronology` mencetak tiga baris `ERROR` dengan sengaja (E34–E34c): penulisan langsung yang ditolak trigger saat commit.

## 5. Bukti utama (nama pemeriksaan dari `dbtest_hci_chronology.sql`, semuanya `true`)

**Pembulatan**

- R1: A/S 21:54→21:55, 21:55→21:55, 21:56→22:00, 21:58→22:00. R1b: A/S tidak pernah dibulatkan turun.
- R2: kejadian lain 21:51→21:50, 21:52→21:50, 21:53→21:55, 21:56→21:55, 21:57→21:55, 21:58→22:00, 21:59→22:00.
- R3: berlaku ARV..CSOF. R4: pergantian hari, bulan dan tahun. R5/R5b: hasil sama di zona server Asia/Kolkata dan America/New_York.
- R12: A/S 30-11 23:57 → 01-12 00:00, nomor sandar bulan Desember.
- E6–E6c: lewat tengah malam (A/S 23:58 → 20-12 00:00, HCI & IDS 00:05, COMM 00:10).

**AUTO digantikan laporan aktual**

- AU1: A/S 21:50 → HCI & IDS 21:55 AUTO, COMM 22:00 AUTO.
- AU2: laporan HCI & IDS 21:55 = AUTO → DUPLICATE, waktu tidak berubah.
- AU3/AU3b/AU3c: COMM 22:10 menggantikan COMM AUTO 22:00 pada baris yang sama; satu COMM; sumber AI, pesan tertaut, jam laporan tersimpan.
- AU4: audit `COMM AUTO 22:00 -> AI 22:10`.
- AU5/AU6: laporan sama → DUPLICATE; jam lain → Review.
- AU12–AU14: satu pesan multi-kejadian; kirim ulang; pesan identik diproses sekali.
- AU16: persetujuan Review menghasilkan REPLACED_AUTO pada baris yang sama.
- Konkurensi K3: dua pesan COMM bersamaan → satu mengganti AUTO, satu ke Review, tetap satu baris COMM.

**Koreksi A/S**

- K1: 08:30 → 09:00 membuat HCI & IDS 09:05 dan COMM 09:10 (AUTO). K3: id baris sama.
- K4: 09:01 → 09:05 menjadi 09:10 / 09:15.
- K5: sesudah COMM aktual, A/S 21:58 (→ 22:00) diperbolehkan; HCI & IDS AUTO → 22:05; COMM aktual tidak digeser.
- K6/K6b: A/S 22:03 (→ 22:05) ditolak `AS_KOREKSI_KONFLIK`, tanpa perubahan dan tanpa audit.
- K8b: A/S → 08:35 dengan HCI & IDS manual 08:40 dan COMM manual 08:50 **diperbolehkan**.
- K9/K10: ditolak hanya bila urutan akhir salah. Alasannya menyebut kejadian manual tersebut.

**Keamanan dan atomisitas**

- E1–E5:
  - setiap perubahan tercatat di audit;
  - fungsi internal tidak dapat dipanggil `anon`/`authenticated`;
  - DML langsung ditolak;
  - peran tanpa izin mendapat FORBIDDEN;
  - policy tidak berubah.
- E34: penulisan langsung oleh pemilik tabel ditolak saat commit.
- Konkurensi K1/K2: kunci baris; permintaan kedua menunggu.

## 6. Preview — migration database

**Sebelum** (read-only, 24-12-2026):

- 0000–0010 + 0012 terpasang; **0011 belum**; 0013 belum.
- Katalog Preview identik dengan basis lokal A. Perbedaannya hanya ekstensi Supabase (`pg_stat_statements`, `supabase_vault`, `uuid-ossp`) dan fungsi Supabase `rls_auto_enable()`.
- Data: 3 aktivitas, 16 kejadian, 9 pesan, 2 review, 56 audit, 8 ekstraksi. Tidak ada pelanggaran kronologi.
- Satu waktu lama belum bulat (PRIMA SAKTI 31 STOP 19:52 MANUAL). Waktu itu dibiarkan dan baru dibulatkan bila diubah.

**Diterapkan:** hanya `0013_hci_ids_chronology.sql`. Migration lain tidak dijalankan.

- SHA-256: `e03e970bf4771e189cbc493c5c2ffd3cf447a82b8a9147b4dad140a771fd8f09`
- Satu transaksi; hasil `[]`, tanpa error.

**Sesudah** (read-only):

- Katalog (fungsi + ACL, kolom, policy, RLS, grant, trigger) identik dengan basis lokal A + 0013 yang lulus semua tes: 0 baris berbeda.
- Data tabel, `auth.users`, `app_settings` dan perangkat **tidak berubah** (fingerprint sama).
- Policy, RLS dan grant tabel tidak berubah.
- Fungsi internal baru tidak dapat dijalankan `anon` maupun `authenticated`. Fungsi publik tetap hanya untuk `authenticated`.
- Trigger `activity_events_hci_chronology` (deferrable, initially deferred) dan `activity_events_round_time` aktif.
- `_jf_round_time` di Preview memberi hasil sama dengan contoh pemilik.
- `_check_hci_chronology` lulus untuk ketiga aktivitas.

Uji tulis tidak dijalankan di Preview, termasuk transaksi yang di-rollback, karena penomoran sandar memakai counter yang tidak ikut rollback. Uji tulis dijalankan pada katalog lokal yang terbukti identik.

## 7. Rollback

- `0013_hci_ids_chronology_down.sql` (SHA-256 `e1c1619f46e63442c7f7836c3dc16c369793d7d1aab9fb04b287ee59d505b8ea`) mengembalikan definisi fungsi persis seperti sebelum 0013, lalu menghapus trigger, fungsi baru dan kolom `source_occurred_at`.
- Diuji pada database berisi data:
  - snapshot sebelum = sesudah up ×2 lalu down ×2;
  - up lagi menghasilkan katalog yang sama dengan up pertama.
- Waktu yang sudah dibulatkan tetap bulat. Jam laporan asli hilang bila rollback.
- Catatan: menjalankan ulang 0004/0005/0008/0010 sesudah 0013 mengembalikan fungsi lamanya. Jalankan 0013 lagi sesudahnya.
  - Diuji: sesudah 0010 dijalankan ulang, hanya `reported_at` untuk non-reviewer yang hilang. Sifatnya fail-closed, tidak ada kebocoran (privacy 44/1).
  - Sesudah 0013 dijalankan lagi: 45/45.

## 8. Preview — Worker

- Push `9ba34fa` ke branch fitur lebih dulu, lalu ke `dev` (SHA sama).
- GitHub check "Workers Builds: jettyflow-preview" untuk `9ba34fa` = failure (00:37:17–00:37:47 UTC).
- Bundle yang tayang **masih build lama**: penanda "Dicatat sebagai", `AS_KOREKSI_KONFLIK` dan `source_occurred_at` tidak ada.
- Dugaan: build pertama untuk SHA itu adalah build branch non-produksi, dan push `dev` dengan SHA yang sama tidak memicu build produksi baru. Log Cloudflare tidak dapat dibaca dari sesi ini.
- Tindakan: commit laporan ini di-push ke `dev` lebih dulu (SHA baru), baru kemudian ke branch fitur. Hasil verifikasinya ada di bagian 9.
- Aplikasi lama tetap berjalan dengan database baru: kolom lama tidak berubah, dan `source_occurred_at` hanya dibaca oleh kode baru.

## 9. Verifikasi deploy — GAGAL, release dihentikan di langkah Worker

- Commit laporan `6d2fa21` di-push ke `dev` lebih dulu (SHA baru, belum pernah di-push ke branch lain).
- GitHub check `Workers Builds: jettyflow-preview` = failure (00:46:48–00:47:19 UTC). Build Cloudflare: `f749e14a-28b3-4362-b601-1e1e10463ab0`.
- Hasil pemeriksaan isi `https://jettyflow-preview.adriansyahagil97.workers.dev`: 82 file JS/CSS diambil sampai habis.
  - Teks baru **tidak ada**: "Dicatat sebagai", `AS_KOREKSI_KONFLIK`, `HCI_IDS_SEBELUM_AS`, "Dihitung ulang otomatis", "dilaporkan".
  - Teks lama "Dihitung otomatis dari A/S" ada.
  - Build lokal dari commit yang sama memuat teks baru.
- Kesimpulan: **Worker Preview belum diperbarui**. Dugaan "SHA yang sama tidak dibangun ulang" (bagian 8) **gugur**, karena SHA baru pun tidak tayang.
- Catatan pembanding: untuk `87d2782` (22-12-2026) check GitHub juga failure dengan durasi sama, tetapi log Cloudflare menyatakan deploy berhasil. Jadi status GitHub tidak cukup untuk menentukan penyebabnya. Log build Cloudflare tidak dapat dibaca dari sesi ini (dashboard dan API Cloudflare tidak terjangkau, tidak ada kredensial). Pengaturan Cloudflare tidak diubah.
- Yang perlu dilihat pemilik: log build `f749e14a…` di dashboard Cloudflare (Workers → jettyflow-preview → Deployments/Builds), terutama langkah yang gagal dan pengaturan _Production branch_ serta _Deploy command_.
- Dampak saat ini:
  - Database Preview sudah memakai 0013; aplikasi lama tetap kompatibel.
  - Waktu tetap dibulatkan oleh database.
  - Formulir lama belum menampilkan "Dicatat sebagai …". Pratinjau AUTO di formulir lama dapat berbeda beberapa menit dari yang tersimpan bila A/S tidak bulat.
  - Penolakan kronologi tampil sebagai pesan umum, bukan pesan khusus.
  - Data tidak rusak.

## 10. Risiko dan pertanyaan terbuka untuk pemilik

1. **Pembulatan dapat membuat urutan sama atau terbalik.** Contoh: A/S 21:51 → 21:55, sedangkan HCI & IDS 21:52 → 21:50. Urutan tetap ketat, jadi item seperti ini masuk Review. Apakah sudah sesuai?
2. **HCI & IDS / COMM yang dikonfirmasi pesan dengan jam sama tetap bersumber AUTO.** Koreksi A/S sesudahnya masih menggesernya (aturan tertulis). Apakah jam yang sudah dikonfirmasi pesan seharusnya dikunci?
3. **Data lama yang belum bulat** (1 baris di Preview) tidak diubah sampai diedit.
4. **0011 belum diterapkan di Preview** (sudah tercatat sebelumnya). Kode tampilan perangkat yang baru tetap berfungsi tanpa 0011.
5. **GitHub check Cloudflare selalu "failure"** (masalah lama). Status deploy harus diverifikasi dari isi Preview.
