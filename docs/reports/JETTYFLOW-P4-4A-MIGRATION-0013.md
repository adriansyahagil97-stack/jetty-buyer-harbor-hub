# JETTYFLOW — P4-4a: Migration 0013 (HCI & IDS Chronology Guard + Automatic A/S Recalculation)

> **Digantikan** oleh `docs/reports/JETTYFLOW-P4-4A-FINAL-RELEASE.md` (24-12-2026): koreksi A/S kini diperbolehkan selama kronologi akhir sah, waktu dibulatkan 5 menit, dan laporan aktual menggantikan AUTO. Isi di bawah adalah catatan versi lokal sebelumnya.

Tanggal: 23-12-2026 (WITA). Lingkungan: **lokal saja** (PostgreSQL 17 sementara di `/var/tmp/pg17`).
Preview dan Production **tidak diakses**. Tidak ada commit, push, merge, deploy, atau migration remote.
Mode Bayangan tetap berlaku dan AUTO tetap terkunci.

## Status akhir

| Hal                      | Status                                                                   |
| ------------------------ | ------------------------------------------------------------------------ |
| P4-4                     | **PASS**                                                                 |
| P4-4a DATABASE GUARD     | **PASS**                                                                 |
| AUTO RECALCULATION       | **PASS**                                                                 |
| MANUAL EVENT PROTECTION  | **PASS**                                                                 |
| WHATSAPP REVIEW          | **PASS**                                                                 |
| TRANSACTION ATOMICITY    | **PASS**                                                                 |
| WITA MIDNIGHT TEST       | **PASS**                                                                 |
| MIGRATION 0013 LOCAL     | **PASS**                                                                 |
| ROLLBACK LOCAL           | **PASS**                                                                 |
| REGRESSION               | **PASS** (satu tes lama diperbarui sesuai keputusan pemilik; lihat 11.2) |
| PREVIEW                  | NOT TOUCHED                                                              |
| PRODUCTION               | NOT TOUCHED                                                              |
| COMMIT/PUSH/MERGE/DEPLOY | NOT PERFORMED                                                            |
| AUTO MODE                | LOCKED                                                                   |

Satu keputusan tafsir perlu dikonfirmasi pemilik (bagian 14, nomor 1).

## 1. Kondisi Git sebelum dan sesudah

|                                                                 | Sebelum                                      | Sesudah                                                                                            |
| --------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Branch kerja                                                    | `feature/whatsapp-intake-phase1` @ `87d2782` | sama                                                                                               |
| Entri belum di-commit                                           | 49                                           | 60 (11 entri baru; laporan ini ada di folder `docs/reports/` yang sudah terhitung; lihat bagian 3) |
| Folder `docs/business-rules` (`/home/user/jbhh-business-rules`) | 3 file berubah (P4-4)                        | 3 file yang sama, ditambah keputusan P4-4a                                                         |
| `git stash`                                                     | kosong                                       | kosong (tidak dipakai)                                                                             |

Pengaman sebelum mulai:

- daftar `git status` disimpan;
- semua file yang belum di-commit dicadangkan ke `/tmp/claude-0/s/241717331604/scratchpad/p4a/backup_before_0013.tgz` (51 file);
- sesudah pekerjaan selesai, 51 file itu masih ada;
- tidak ada reset, clean, checkout, atau stash;
- pekerjaan Phase 1–4B, hasil Preview 4C, dan P4-4 tetap utuh.

## 2. File yang diperiksa

| Bagian                          | File                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pencatatan dan koreksi kejadian | `0004_daily_activity_module.sql` (`_lock_activity_for_event`, `add_activity_event`, `update_activity_event`, `delete_activity_event`, `correct_activity`)     |
| Pesan masuk                     | `0005_message_intake.sql` (`_apply_extraction_item`, `apply_message_extraction`)                                                                              |
| Review Queue                    | `0006_review_decisions.sql` (`resolve_review_task`)                                                                                                           |
| Perangkat                       | `0007_android_receiver.sql`, `0011_group_identity.sql` (`ingest_device_push`, `ingest_device_delete_test_data`)                                               |
| Pengaman pembacaan              | `0008_reading_guard.sql` (`_reading_guard`, `_rg_event_words`, pembungkus `_apply_extraction_item`)                                                           |
| Hak akses Review                | `0009`, `0010` (`_apply_message_extraction_core`)                                                                                                             |
| Kata rencana                    | `0012` (`_rg_plan_words`)                                                                                                                                     |
| Audit trail                     | `drizzle/migrations/0000` (trigger `audit_activity_events`)                                                                                                   |
| Aplikasi                        | `src/lib/activities.ts`, `src/lib/activity-api.ts`, `src/components/activity/activity-dialogs.tsx`, `src/lib/intake/types.ts`, `src/lib/intake/intake-api.ts` |
| Tes                             | semua suite `docs/jettflow/db-tests/*`, tes P4-4                                                                                                              |

Temuan audit:

- Semua jalur yang mencatat atau mengubah kejadian memakai dua fungsi yang sama, `add_activity_event` dan `update_activity_event`:
  - formulir (lewat API);
  - pesan WhatsApp (salin-tempel dan HP penerima);
  - Review Queue (Setujui dan Ubah).
- Tulis langsung ke tabel `activity_events` sudah ditolak untuk pengguna aplikasi.
- Karena itu pengaman dipasang di kedua fungsi itu. Tidak ada fungsi pengganti yang menduplikasi fungsi lama.

## 3. File yang diubah

| File                                                                                                    | Status | Isi                                                                            |
| ------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------ |
| `docs/jettflow/proposed-migrations/0013_hci_ids_chronology.sql`                                         | baru   | Migration UP                                                                   |
| `docs/jettflow/proposed-migrations/0013_hci_ids_chronology_down.sql`                                    | baru   | Migration DOWN (rollback)                                                      |
| `docs/jettflow/db-tests/dbtest_hci_chronology.sql`                                                      | baru   | 59 pemeriksaan database                                                        |
| `docs/jettflow/db-tests/dbtest_hci_concurrency.sh`                                                      | baru   | 6 pemeriksaan dengan dua sesi bersamaan                                        |
| `docs/jettflow/db-tests/dbtest.sql`                                                                     | diubah | 2 pemeriksaan disesuaikan dengan keputusan P4-4a (bagian 11.2)                 |
| `docs/jettflow/db-tests/README.md`                                                                      | diubah | Cara menjalankan tes 0013 dan hasil yang diharapkan                            |
| `src/lib/activities.ts`                                                                                 | diubah | Pesan error baru, `eventBlockers`, `asCorrectionPreview`                       |
| `src/lib/activity-api.ts`                                                                               | diubah | Rincian penolakan dari database ikut ditampilkan                               |
| `src/components/activity/activity-dialogs.tsx`                                                          | diubah | Peringatan penolakan, info hitung ulang A/S, tidak mengirim bila pasti ditolak |
| `src/lib/intake/types.ts`                                                                               | diubah | Label 4 alasan Review baru                                                     |
| `src/test/hci-chronology-0013.test.ts`                                                                  | baru   | 15 tes logika formulir                                                         |
| `src/test/event-dialog-chronology.test.tsx`                                                             | baru   | 3 tes komponen formulir                                                        |
| `docs/jettflow/daily-activity-spec-v2.md`                                                               | diubah | Satu kalimat tentang perilaku baru koreksi A/S                                 |
| `docs/reports/JETTYFLOW-PHASE-4-AUTOMATION-AUDIT.md`, `docs/reports/JETTYFLOW-P4-4-HCI-IDS-DECISION.md` | diubah | Catatan pembaruan P4-4a                                                        |
| `docs/reports/JETTYFLOW-P4-4A-MIGRATION-0013.md`                                                        | baru   | Laporan ini                                                                    |
| `/home/user/jbhh-business-rules/docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md`                               | diubah | Keputusan P4-4a dicatat di bagian J (versi 1.2)                                |
| `/home/user/jbhh-business-rules/docs/JETTYFLOW_BUSINESS_RULES.md`                                       | diubah | Aturan baru **BR-T-12** (versi 1.2)                                            |
| `/home/user/jbhh-business-rules/docs/JETTYFLOW_BUSINESS_RULES_GAP_ANALYSIS.md`                          | diubah | BR-T-11 dan BR-T-12: "SUDAH SESUAI DI LOKAL"                                   |

Yang **tidak** diubah:

- tabel, kolom, data, RLS, policy, role, dan grant;
- pesan WhatsApp asli;
- aplikasi Android dan pengaturan perangkat;
- reader, guard 0008/0012, dan aturan P4-5, P4-6, P4-7.

## 4. Isi Migration 0013

SHA-256:

- UP `15fe912b9a6481dd…`
- DOWN `c97828b942bb9156…`

Prasyarat: 0008 dan 0010 sudah ada. Bila belum, migration berhenti tanpa mengubah apa pun. Bisa dipakai
dengan atau tanpa 0011 dan 0012.

| No. | Bagian                                             | Perubahan                                                                                                                                          |
| --- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `_check_hci_chronology(activity)` (baru, internal) | Pemeriksaan urutan (bagian 5)                                                                                                                      |
| 2   | `_hci_chronology_note(activity)` (baru, internal)  | Kalimat penjelasan untuk Review, misalnya "A/S belum tercatat untuk aktivitas ini" atau "Tersimpan: A/S …, HCI & IDS …, COMM …"                    |
| 3   | Trigger `activity_events_hci_chronology` (baru)    | Constraint trigger, _deferrable initially deferred_. Menjalankan pemeriksaan yang sama saat commit untuk penulis lain mana pun (pengaman terakhir) |
| 4   | `add_activity_event`                               | Isi dari 0004, ditambah pemeriksaan di akhir                                                                                                       |
| 5   | `update_activity_event`                            | Isi dari 0004, ditambah konflik dan hitung ulang (bagian 6–7)                                                                                      |
| 6   | `_apply_extraction_item`                           | Pembungkus 0008, ditambah: penolakan urutan diberi alasan sendiri (bukan "Ditolak oleh aturan JETTYFLOW")                                          |
| 7   | `_apply_message_extraction_core`                   | Isi 0005/0010, ditambah: pembacaan ARV dan A/S diproses lebih dulu, posisi (index) setiap pembacaan tetap sama, jawaban tetap urut pesan           |

- Bagian yang tidak bertanda "0013" disalin persis dari migration asalnya.
- Hak akses fungsi tidak berubah (bukti di bagian 12).
- Tiga fungsi baru tidak bisa dipanggil `anon` atau `authenticated`.

## 5. Database guard HCI_IDS

HCI_IDS hanya tersimpan bila semua syarat ini terpenuhi:

| Syarat                                               | Jika dilanggar                                                             |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| A/S sudah tercatat                                   | `HCI_IDS_SEBELUM_AS` ("A/S belum tercatat")                                |
| Waktu HCI & IDS **lebih besar** dari A/S             | `HCI_IDS_SEBELUM_AS` (waktu sama dengan A/S juga ditolak)                  |
| Waktu HCI & IDS lebih kecil dari COMM, bila COMM ada | `HCI_IDS_SESUDAH_COMM`                                                     |
| Paling banyak satu HCI & IDS per aktivitas           | `EVENT_EXISTS` (sudah ada sejak 0004; sekarang juga diperiksa saat commit) |
| HCI & IDS AUTO = A/S + 5; COMM AUTO = A/S + 10       | `AUTO_TIDAK_SESUAI_AS` (identitas dan sumber tetap konsisten)              |

Pemeriksaan berlaku saat menambah HCI & IDS, mengubah waktunya, mengubah COMM, menambah A/S (HCI &
IDS otomatis ikut diperiksa), dan mengoreksi A/S.

## 6. Mekanisme recalculation A/S (opsi C)

Saat waktu A/S berubah, baris yang sama di-update (tidak ada baris baru), ID tetap, dan sumber tetap `AUTO`:

| Kejadian       | Rumus               |
| -------------- | ------------------- |
| A/S            | Waktu baru          |
| HCI & IDS AUTO | A/S baru + 5 menit  |
| COMM AUTO      | A/S baru + 10 menit |

- 0004 menggeser dengan selisih waktu. 0013 menghitung dari A/S baru, jadi koreksi berulang selalu
  memberi hasil yang sama.
- Contoh yang diuji: A/S 08:30 → 09:00 menghasilkan HCI & IDS 09:05 dan COMM 09:10.
- Rangkaian 09:00 → 08:45 → 09:00 → 09:00 berakhir di 09:00, 09:05, dan 09:10, tanpa baris tambahan.
- Nomor sandar tidak berubah.
- Setiap hitung ulang tercatat di audit trail.

## 7. Perlindungan event manual

Bila A/S dikoreksi, sedangkan HCI & IDS atau COMM berasal dari input manual (`MANUAL`) atau dari pesan (`AI`):

- koreksi A/S **ditolak** dengan `AS_KOREKSI_KONFLIK`;
- rinciannya ikut dikirim, misalnya "Bukan hitungan otomatis: COMM 19-12-2026 08:42 (manual)";
- petunjuknya: ubah atau hapus kejadian itu dulu, lalu koreksi A/S lagi;
- tidak ada yang berubah: A/S, HCI & IDS, COMM, dan audit trail tetap seperti semula;
- sumber `MANUAL` tidak pernah diganti menjadi `AUTO`;
- waktu terima dan isi pesan asli tidak tersentuh.

## 8. Penanganan konflik dan atomisitas

- Setiap penolakan memakai `RAISE EXCEPTION` di dalam fungsi, jadi **seluruh panggilan dibatalkan**.
  Contohnya, nomor sandar yang sudah dibuat oleh A/S yang ditolak ikut batal.
- Tes C19 membuktikan tidak ada perubahan sebagian: jumlah baris audit sama persis sebelum dan sesudah
  penolakan. Tes D25b membuktikan A/S, HCI & IDS, dan nomor sandar tidak tersisa.
- Penguncian memakai pola yang sudah ada. `_lock_activity_for_event` mengunci baris aktivitas, jadi dua
  permintaan untuk aktivitas yang sama berjalan berurutan (bukti di tes K1 dan K2).
- Formulir: alasan ditampilkan dan pesan sukses tidak muncul. Pesan WhatsApp: masuk Review (bagian 9).

## 9. Perilaku WhatsApp dan Review

| Situasi                                                                               | Hasil                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "HCI" atau "IDS" sebelum ada A/S                                                      | Review dengan alasan **"HCI & IDS sebelum A/S: A/S belum tercatat atau lebih lambat"** dan detail "A/S belum tercatat untuk aktivitas ini". Tidak ada kejadian, tidak ada nomor sandar |
| Satu pesan berisi "HCI & IDS" di baris atas lalu "Alongside" di bawahnya              | A/S diproses lebih dulu. HCI & IDS dan COMM yang cocok dengan A/S + 5 / + 10 menjadi DUPLICATE. Tetap satu HCI & IDS. Urutan di jawaban tetap urutan pesan                             |
| Pesan A/S dengan jam lain padahal A/S sudah ada                                       | Review KONFLIK_DENGAN_DATA_TERSIMPAN (perilaku lama). Tidak ada yang digeser                                                                                                           |
| A/S dari pesan yang membuat HCI & IDS otomatis jatuh sesudah COMM yang sudah tercatat | Review `HCI_IDS_SESUDAH_COMM`. A/S, HCI & IDS, dan nomor sandar tidak disimpan                                                                                                         |
| Coordinator menekan Setujui pada HCI & IDS yang masih sebelum A/S                     | Ditolak dengan pesan yang jelas, tugas Review tetap terbuka. Tolak tetap bisa                                                                                                          |
| Teks pesan asli                                                                       | Identik, diperiksa byte per byte (D24)                                                                                                                                                 |

## 10. Hasil tes satu per satu (33 butir wajib)

Kode tes mengacu ke `dbtest_hci_chronology.sql` (A–E), `dbtest_hci_concurrency.sh` (K), dan Vitest (V).

| No. | Butir                                            | Bukti                                                                                                                                  | Hasil |
| --- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | HCI_IDS tanpa A/S ditolak                        | A1, A1b, V                                                                                                                             | LULUS |
| 2   | HCI_IDS sebelum A/S ditolak                      | A2, A2b (waktu sama), A3b (koreksi), V                                                                                                 | LULUS |
| 3   | HCI_IDS sesudah A/S diterima                     | A3 (formulir, MANUAL), C17a (pesan, AI)                                                                                                | LULUS |
| 4   | HCI dan IDS tetap satu event                     | A4, `dbtest_hci_ids` 21/21, Vitest P4-4                                                                                                | LULUS |
| 5   | Tidak ada kode HCI atau IDS                      | A5, A5b, E35                                                                                                                           | LULUS |
| 6   | HCI_IDS kedua ditolak                            | A6, A6b                                                                                                                                | LULUS |
| 7   | Dua permintaan bersamaan tidak membuat duplikasi | K1–K1d: sesi kedua menunggu 2,03 detik lalu ditolak `EVENT_EXISTS`, tetap satu. K2, K2b: koreksi A/S bersamaan dengan tambah HCI & IDS | LULUS |
| 8   | A/S pertama → HCI_IDS +5                         | B8                                                                                                                                     | LULUS |
| 9   | A/S pertama → COMM +10                           | B9                                                                                                                                     | LULUS |
| 10  | 08:30 → 09:00 → HCI_IDS 09:05                    | B10, V                                                                                                                                 | LULUS |
| 11  | COMM 09:10                                       | B11, V                                                                                                                                 | LULUS |
| 12  | Koreksi berulang konsisten                       | B12                                                                                                                                    | LULUS |
| 13  | ID event tetap                                   | B13                                                                                                                                    | LULUS |
| 14  | Provenance AUTO tetap                            | B14, B14b                                                                                                                              | LULUS |
| 15  | HCI_IDS manual tidak tertimpa                    | C15, C15b, V                                                                                                                           | LULUS |
| 16  | COMM manual tidak tertimpa                       | C16, C16b, V                                                                                                                           | LULUS |
| 17  | Waktu dari pesan tidak tertimpa                  | C17, C17b, V                                                                                                                           | LULUS |
| 18  | Konflik manual membatalkan seluruh transaksi     | C15–C17 (`AS_KOREKSI_KONFLIK`), C18/C18b                                                                                               | LULUS |
| 19  | Tidak ada perubahan parsial                      | C15b, C16b, C19 (audit tidak bertambah), D25b                                                                                          | LULUS |
| 20  | HCI sebelum A/S → Review                         | D20, D20b, D20c, D20d, D20e                                                                                                            | LULUS |
| 21  | IDS sebelum A/S → Review                         | D21                                                                                                                                    | LULUS |
| 22  | Pesan A/S + HCI & IDS diproses berurutan benar   | D22, D22b                                                                                                                              | LULUS |
| 23  | Koreksi A/S yang konflik → Review                | D23, D23b                                                                                                                              | LULUS |
| 24  | Pesan asli identik                               | D24                                                                                                                                    | LULUS |
| 25  | Tidak ada nomor sandar terpakai karena penolakan | D25, D25b                                                                                                                              | LULUS |
| 26  | Audit trail mencatat koreksi                     | E26 (3 baris UPDATE untuk 3 koreksi nyata), `dbtest` 80/80                                                                             | LULUS |
| 27  | RLS dan permission tetap                         | E27, E27b, `dbtest_review_rls` 31/31, `dbtest_message_privacy` 45/45                                                                   | LULUS |
| 28  | Semua role tetap dalam batasnya                  | E28 (creator lain), E28b (staff), `dbtest` 80/80                                                                                       | LULUS |
| 29  | DAR satu baris HCI & IDS                         | Vitest `hci-ids-decision`, `daily-report`                                                                                              | LULUS |
| 30  | Tidak ada regresi Daily Activity                 | `dbtest` 80/80, Vitest 506/506                                                                                                         | LULUS |
| 31  | Tidak ada regresi Review Queue                   | `dbtest_review` 23/23, D20d–D20f, stage2 E2E                                                                                           | LULUS |
| 32  | Batas pergantian hari 23:58                      | E32: 19-12 23:58 → 20-12 00:03 / 00:08. E32b: koreksi melewati tengah malam ke 00:01 → 00:06 / 00:11. V                                | LULUS |
| 33  | WITA konsisten                                   | E33, dengan zona waktu sesi diset `America/New_York`                                                                                   | LULUS |

Tes tambahan:

- **E34, E34b, E34c:** tulis langsung oleh pemilik tabel, di luar semua fungsi, ditolak saat commit oleh
  trigger. Ketiga baris `ERROR` di keluaran memang diharapkan.
- **E36:** di semua data uji, setiap HCI & IDS berada sesudah A/S dan sebelum COMM.
- **Bukti suite ini benar-benar menguji perbaikan:** di database **tanpa** 0013, suite yang sama hanya
  lulus **26/59**. 33 kegagalannya tepat di celah yang ditutup.

## 11. Hasil regression suite

### 11.1 Hasil

| Suite                                                       | 0000–0010 + 0012 + 0013 (sama dengan Preview + 0013) | 0000–0012 + 0013 (dengan 0011) |
| ----------------------------------------------------------- | ---------------------------------------------------- | ------------------------------ |
| `dbtest.sql`                                                | 80/80                                                | 80/80                          |
| `dbtest_intake.sql`                                         | 59/59                                                | 59/59                          |
| `dbtest_review.sql`                                         | 23/23                                                | 23/23                          |
| `dbtest_review_rls.sql`                                     | 31/31                                                | 31/31                          |
| `dbtest_message_privacy.sql`                                | 45/45                                                | 45/45                          |
| `dbtest_device.sql`                                         | 55/55                                                | 55/55                          |
| `dbtest_guard.sql`                                          | 37/37                                                | 37/37                          |
| `dbtest_guard_deep.sql`                                     | 49/49                                                | 49/49                          |
| `dbtest_guard_plan_words.sql`                               | 30/30                                                | 30/30                          |
| `dbtest_hci_ids.sql` (P4-4)                                 | 21/21                                                | 21/21                          |
| `dbtest_hci_chronology.sql` (baru)                          | 59/59                                                | 59/59                          |
| `dbtest_hci_concurrency.sh` (baru)                          | 6/6                                                  | —                              |
| `dbtest_group_identity.sql`                                 | — (butuh 0011)                                       | 14/14                          |
| `guard_corpus.ts`                                           | LULUS 151/0                                          | —                              |
| `parser_pipeline.ts`                                        | 71/71                                                | —                              |
| `stage2_e2e.ts` (stack lokal: PostgREST + gateway + Worker) | 140/140                                              | 141/141                        |
| `phase4_corpus_e2e.ts` (stack lokal)                        | 79/79                                                | 79/79                          |
| Vitest (30 file)                                            | **506/506** (488 sebelumnya + 18 baru)               |                                |

Tambahan:

- 0009, 0010, dan 0012 dijalankan ulang sesudah 0013: 0013 tetap utuh, dan suite 0013 tetap 59/59.
- Android tidak berubah, jadi tidak diuji ulang. Hasil terakhirnya 34/34.

### 11.2 Satu tes lama diperbarui: `dbtest.sql` baris 134–136

Skenario tes lama: COMM diubah manual ke 17:15 WITA, lalu A/S dikoreksi ke 17:20.

- **Ekspektasi lama:** koreksi diterima, sehingga hasilnya A/S 17:20, HCI & IDS 17:25, dan COMM 17:15.
  COMM **sebelum** A/S, padahal urutan resmi A/S → HCI & IDS → COMM. Bagian C juga melarang ini.
- **Ekspektasi baru:** koreksi ditolak (`AS_KOREKSI_KONFLIK`) dan tidak ada yang berubah.
- Skenarionya tidak dihapus. Jumlah pemeriksaan tetap 80, dan alasan perubahannya ditulis sebagai komentar di file.

Bukti:

| File              | Tanpa 0013                               | Dengan 0013 |
| ----------------- | ---------------------------------------- | ----------- |
| Versi lama (HEAD) | 80/80                                    | —           |
| Versi baru        | 78/80 (gagal tepat di 2 pemeriksaan ini) | 80/80       |

Perubahan ini terjadi karena keputusan pemilik, bukan untuk membuat tes terlihat lulus.

## 12. Hasil rollback

Dijalankan di database lokal yang sama dengan Preview (0000–0010 + 0012), berisi data uji P4-4.
Snapshot mencakup 902 objek:

- isi dan hak akses semua fungsi;
- kolom, policy, RLS, grant, dan trigger;
- pengaturan dan perangkat;
- sidik data setiap tabel `public` dan `auth.users`.

| Langkah         | Snapshot                  | Hasil                                                                                                                                             |
| --------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| S0 sebelum 0013 | 902 objek, `4b135836c33b` |                                                                                                                                                   |
| UP dua kali     | 906 objek, `3544cf851d32` | Berubah hanya 4 isi fungsi, 3 fungsi baru, 1 trigger baru. Data, policy, RLS, grant, dan kolom sama persis. Hak akses 4 fungsi lama tidak berubah |
| DOWN            | 902, `4b135836c33b`       | **Identik dengan S0**                                                                                                                             |
| DOWN lagi       | 902, `4b135836c33b`       | Identik (aman dijalankan ulang)                                                                                                                   |
| UP lagi         | 906, `3544cf851d32`       | **Identik dengan UP pertama**                                                                                                                     |

Tidak ada data yang hilang atau berubah.

## 13. TypeScript, ESLint, Prettier, build

| Pemeriksaan                                | Hasil                                        |
| ------------------------------------------ | -------------------------------------------- |
| `tsc --noEmit`                             | 0 error                                      |
| ESLint (19 file `.ts`/`.tsx` yang berubah) | bersih                                       |
| Prettier (file kode dan laporan)           | bersih                                       |
| `bun run build`                            | berhasil, dibangun ulang tanpa URL uji lokal |

## 14. Risiko dan keterbatasan

1. **Tafsir opsi C (perlu konfirmasi pemilik).** Bagian C saya baca apa adanya: bila HCI & IDS atau COMM
   berasal dari input manual atau pesan, **setiap** koreksi A/S ditolak, walaupun urutannya masih benar.
   Contohnya A/S 08:30 → 08:28 dengan HCI & IDS manual 08:37. Ini pilihan paling aman, tetapi lebih ketat
   dari perilaku lama, yang membolehkan A/S bergeser sambil membiarkan yang manual di tempatnya.
   Alternatifnya: tolak hanya bila urutan jadi salah. Itu perubahan kecil di satu tempat.
2. **Konsekuensi urutan HCI & IDS < COMM.** Bila COMM sudah tercatat lebih dulu (misalnya dari pesan) dan
   A/S baru membuat HCI & IDS otomatis jatuh sesudah COMM, A/S itu ditolak (pesan masuk Review). COMM
   yang lebih awal dari A/S tanpa HCI & IDS **tidak** dijaga 0013, karena di luar lingkup.
3. **Data lama di Preview.** Bila Preview sudah punya aktivitas dengan HCI & IDS sebelum A/S (celah lama),
   perubahan berikutnya pada A/S, HCI & IDS, atau COMM aktivitas itu akan ditolak sampai diperbaiki.
   Sebelum 0013 diterapkan ke Preview, jalankan dulu pemeriksaan **read-only** ini (belum dijalankan,
   karena Preview dilarang disentuh):
   ```sql
   select a.bg_name, h.occurred_at hci, s.occurred_at "as", c.occurred_at comm, h.source
   from public.activity_events h join public.activities a on a.id = h.activity_id
   left join public.activity_events s on s.activity_id = h.activity_id and s.event_type = 'AS'
   left join public.activity_events c on c.activity_id = h.activity_id and c.event_type = 'COMM'
   where h.event_type = 'HCI_IDS' and (s.id is null or h.occurred_at <= s.occurred_at or c.occurred_at <= h.occurred_at
     or (h.source = 'AUTO' and h.occurred_at <> s.occurred_at + interval '5 minutes'));
   ```
4. **Penghapusan tidak dijaga trigger.** A/S tidak bisa dihapus lewat aplikasi. Fungsi hapus data uji
   perangkat (`ingest_device_delete_test_data`) bisa menghapus A/S uji, sehingga HCI & IDS dari pesan lain
   tertinggal tanpa A/S. Ini hanya terjadi pada data uji.
5. **Urutan migration.** Bila 0004, 0005, atau 0008 dijalankan ulang sesudah 0013, isi fungsi lama kembali
   dan 0013 harus dijalankan lagi. Aturannya sama seperti 0010; sudah dicatat di README tes.
6. **Penolakan oleh trigger saat commit** hanya terjadi pada penulis di luar fungsi aplikasi. Tidak ada
   jalur aplikasi seperti itu. Pesannya tidak masuk Review (jalur aplikasi sudah ditolak lebih dulu
   dengan alasan yang jelas).
7. Peringatan di formulir hanya memakai data yang sedang tampil di halaman. Database tetap pemeriksa
   terakhir.
8. HP penerima dalam mode AUTO memakai fungsi inti yang sama dan diuji lewat stage2 E2E. Mode AUTO tetap
   terkunci di semua lingkungan nyata.

## 15. Bukti tidak ada perubahan remote

|                                  | Hasil (`git ls-remote`, hanya dibaca)      |
| -------------------------------- | ------------------------------------------ |
| `dev`                            | `87d278275af2` (tidak berubah)             |
| `main`                           | `119b0e668877` (tidak berubah)             |
| `docs/business-rules`            | `464b022909c3` (tidak berubah)             |
| `feature/whatsapp-intake-phase1` | tidak ada di GitHub (belum pernah di-push) |

Juga:

- Tidak ada koneksi ke database Preview atau Production. Tidak ada pemakaian Management API.
- Tidak ada deploy Worker dan tidak ada perubahan Cloudflare. Worker lokal hanya berjalan di
  `127.0.0.1:8787` untuk E2E, lalu dihentikan.
- Tidak ada perubahan secrets, akun, atau pengaturan perangkat.
- Semua database uji dibuang sesudah dipakai.
