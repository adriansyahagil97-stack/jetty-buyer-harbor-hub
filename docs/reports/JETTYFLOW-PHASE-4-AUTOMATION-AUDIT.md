# JETTYFLOW — Phase 4: Automation Classification Audit & Testing

Tanggal: 23-12-2026 (WITA). Lingkungan uji: database PostgreSQL 17 lokal sementara (dibuang setelah
uji), PostgREST lokal, dan Worker aplikasi yang dibangun dari kode ini dan dijalankan lokal. Preview hanya
dibaca (read-only), tidak diubah. Production tidak disentuh.

Tidak ada commit, push, merge, deploy, migration, perubahan secrets, atau perubahan mode perangkat.
Mode Bayangan (REVIEW_ONLY) tetap berlaku. Mode Otomatis tetap terkunci.

Bagian 4 dan 5 memisahkan **fakta** (dibaca dari kode atau data), **hasil uji** (dijalankan), dan
**rekomendasi**.

---

## 1. Kondisi repository sebelum pekerjaan

| Hal                             | Kondisi                                                                                                        |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Branch lokal                    | `feature/whatsapp-intake-phase1`, dibuat dari `dev` @ `87d2782`                                                |
| `dev` di GitHub                 | `87d278275af292a834dc4e6872317a7ab247c255` (tidak berubah)                                                     |
| `main` di GitHub                | `119b0e6` (tidak berubah)                                                                                      |
| Pekerjaan lokal belum di-commit | Phase 1, Phase 2, Phase 3A (perubahan Android, migration 0011 lokal, laporan), APK uji di `artifacts/android/` |
| Migration di Preview            | 0000–0010. 0011 **belum** diterapkan (hanya file lokal)                                                        |

Bukti uji fisik di Preview, dibaca read-only:

- Perangkat "HP cadangan 01 oppo": ACTIVE, REVIEW_ONLY, uji, versi 0.2.0-uji.
- Satu grup terdaftar dengan ID grup (`…@g.us`) yang sudah dikunci. Ini membuktikan WhatsApp Business memberikan ID grup.
- Heartbeat: tertangkap 1, terkirim 1, antrean 0.
- Pesan "TEST JETTYFLOW" ada di Incoming Messages: status PROCESSED, 0 kejadian, 0 review, pembaca `rules-v2`.

## 2. Arsitektur pipeline yang ditemukan

Ada dua jalur masuk. Keduanya menyimpan pesan asli lebih dulu, baru membacanya.

| Jalur                        | Siapa membaca                                              | Siapa memutuskan                                      | Mode saat ini                                                                 |
| ---------------------------- | ---------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| **HP (Android Receiver)**    | Worker Cloudflare menjalankan pembaca `rules-v2` di server | Database (`ingest_device_push`)                       | **REVIEW_ONLY**: tidak ada yang langsung jadi kejadian                        |
| **Tempel / Bagikan (Share)** | Browser pengguna menjalankan `rules-v2` (`runIntake`)      | Database (`apply_message_extraction` + pengaman 0008) | Pembacaan yang "high" dari operator langsung dicatat. Selain itu masuk Review |

Pengaman di database:

- Pengaman pembacaan 0008 (`_reading_guard`): kata rencana atau tanya, kata kejadian harus ada di teks, jam tidak boleh di masa depan.
- Aturan kejadian 0004: urutan, kejadian tunggal, Stop wajib alasan, Continue wajib Gunung, nomor sandar.
- Trigger yang mengunci teks asli (0005).
- RLS dan peran (0009, 0010).

## 3. Alur pesan dari WhatsApp sampai database

```
WhatsApp Business (com.whatsapp.w4b) — grup yang didaftarkan
   │  notifikasi Android (hanya w4b, hanya grup, wajib ID grup @g.us — Phase 3A)
   ▼
JETTYFLOW Penerima (HP) — antrean offline + kirim ulang, HMAC + nonce + timestamp
   │  HTTPS POST /api/device/push
   ▼
Worker (Cloudflare) — cek tanda tangan; menjalankan pembaca rules-v2
   │  RPC ingest_device_push (database memeriksa ulang semuanya)
   ▼
incoming_messages (teks asli dikunci, content_hash: teks + chat + menit kirim)
   │  REVIEW_ONLY → review_tasks (alasan MODE_BAYANGAN + alasan lain)
   │  tanpa isi kejadian → PROCESSED, tanpa review ("Bukan laporan operasional")
   ▼
Koordinator/Admin: Setujui / Ubah / Tolak (audit_logs) → activity_events
```

## 4. Hasil audit klasifikasi

### 4.1 Fakta: yang sudah benar

- ARV, A/S, HCI, IDS, COMM, COMP, Final Draft, CSOF/Cast Off, Stop Loading, dan Continue Loading dikenali dalam
  berbagai penulisan:
  - huruf besar/kecil, `a / s`, `all fast`, `sandar`, `mulai muat`, `selesai muat`, `lepas sandar`, `cast of`;
  - jam `08.00`, `0800`, `08:00`.
- Perusahaan, Jetty, TB/BG, dan tanggal hanya diisi jika tertulis di pesan. Tidak ada yang ditebak.
- Setiap hasil bacaan menyimpan baris asli sebagai bukti (`evidence`). Bukti ini diuji ada di teks asli.
- Alasan Stop disimpan persis seperti tertulis. Gunung hanya diambil dari baris Continue.
- Pesan ambigu tidak pernah diberi keyakinan "high". Contoh: dua jam dalam satu baris, dua jetty, dua
  perusahaan, pertanyaan, jam 1.30 malam, tahun dua digit, tanggal ganda.
- ETA, ETB, akan, perkiraan, estimasi, rencana, next, antre, menunggu, belum, batal, dan koreksi
  menghasilkan "kejadian tidak dikenali", bukan jenis kejadian.

### 4.2 Bug yang ditemukan dan diperbaiki (lokal)

**P4-1 — Kata jadwal tidak dikenali sebagai rencana (BR-O-05).**

- Sebelum perbaikan:
  - "Schedule alongside 09:00" dan "Dijadwalkan sandar 09:00" dibaca sebagai **A/S yakin (high)**;
  - "Expected arrival 10:00" dibaca sebagai **ARV yakin (high)**;
  - "Jadwal besok ARV 08:00" ditawarkan ke Review sebagai ARV.
- Dampak: di jalur Tempel/Bagikan, pesan jadwal bisa tercatat sebagai kejadian nyata.
- Akar masalah: daftar kata rencana `PLAN_WORDS` belum memuat kata-kata berikut: jadwal, dijadwalkan,
  terjadwal, schedule(d), expected, proyeksi, projected. Bentuk berakhiran "-nya" (rencananya,
  perkiraannya) juga belum dikenali.
- Perbaikan: kata-kata itu ditambahkan ke `src/lib/intake/rules-reader.ts`.
- Regression test: 22 kasus rencana di Vitest dan 9 kasus lewat Worker + database.

**P4-2 — Nomor Jetty diambil dari jam.**

- Sebelum perbaikan:
  - "Tiba di jetty 08:00" dibaca sebagai Jetty **8**;
  - "lepas sandar jetty 14:00" dibaca sebagai Jetty **14**.
- Akar masalah: pola jetty membaca angka jam di belakangnya.
- Perbaikan: angka yang diikuti `:` atau `.` dan angka lagi (sebuah jam) tidak dibaca sebagai nomor jetty.
- Regression test: 3 kasus. "jetty 2 09:30" dan "J1 09:30" tetap terbaca benar.
- Catatan: database tetap menolak jetty yang tidak ada. Jadi bug ini menyebabkan Review, bukan data salah.

> **Pembaruan Phase 4B (23-12-2026):** P4-3 ditutup di lingkungan lokal oleh migration 0012
> (`docs/jettflow/proposed-migrations/0012_guard_plan_words.sql`). 0012 **belum** diterapkan ke Preview atau
> Production. Lihat `docs/reports/JETTYFLOW-PHASE-4B-GUARD-ALIGNMENT.md`.
>
> **Pembaruan Phase 4C (23-12-2026):** 0012 diterapkan ke **Preview** pukul 16:01 WITA dengan persetujuan
> pemilik (hasil PASS). Production tidak berubah. Lihat `docs/reports/JETTYFLOW-PHASE-4C-PREVIEW-MIGRATION-0012.md`.
>
> **Pembaruan P4-4 (23-12-2026):** pemilik memutuskan HCI dan IDS adalah **satu kejadian gabungan dengan satu
> waktu** (`HCI_IDS`). Implementasi sudah sesuai, kecuali celah urutan P4-4a. Lihat
> `docs/reports/JETTYFLOW-P4-4-HCI-IDS-DECISION.md`.
>
> **Pembaruan P4-4a (23-12-2026):** celah urutan P4-4a ditutup **di lingkungan lokal** oleh migration 0013
> (`docs/jettflow/proposed-migrations/0013_hci_ids_chronology.sql`). 0013 **belum** diterapkan ke Preview
> atau Production. Lihat `docs/reports/JETTYFLOW-P4-4A-MIGRATION-0013.md`.

### 4.3 Temuan yang butuh keputusan atau migration (tidak diubah)

| ID       | Temuan                                                                                                                                                                                                                                                                                                       | Tingkat                            | Butuh                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| **P4-3** | **Pengaman database 0008 juga belum mengenal kata jadwal.** Uji lokal: pembacaan palsu "high" lewat RPC untuk "Schedule alongside", "Dijadwalkan…", "Expected…", "Jadwal…" **lolos pengaman**. "Schedule alongside" tercatat sebagai A/S nyata. Pembanding "ETA alongside" ditahan (RENCANA_BUKAN_KEJADIAN). | Medium                             | Migration baru (mis. 0012) yang menyamakan daftar kata di `_reading_guard`. **Perlu persetujuan.** |
| P4-4     | HCI dan IDS: perintah Phase 4 menyebut "dua event berbeda", tetapi dokumen aturan resmi (BR-T-01, "HCI & IDS: satu baris kejadian") dan implementasi memakai **satu** event `HCI_IDS`.                                                                                                                       | Keputusan                          | Pemilik produk memilih. Kode tidak diubah.                                                         |
| P4-5     | Final Draft = COMP + 5 menit **tidak** dibuat otomatis (uji D10). BR-T-03 masih pertanyaan terbuka (OQ-07).                                                                                                                                                                                                  | Keputusan                          | Pemilik produk                                                                                     |
| P4-6     | Status MENUNGGU FINALISASI dan data Cargo Report **belum ada**. Status aktivitas ACTIVE/COMPLETED diubah manual. CSOF **tidak** menyelesaikan aktivitas (uji D13, sudah benar).                                                                                                                              | Keputusan + fitur baru + migration | Pemilik produk                                                                                     |
| P4-7     | Heavy Rain, Barge Shifting, A2B Cleaning **tanpa** kata Stop bukan jenis kejadian. Hasilnya "tidak dikenali" lalu masuk Review. Dengan kata Stop, ketiganya menjadi alasan Stop (benar). Informasi Gunung tanpa Continue tidak dibaca.                                                                       | Keputusan (OQ-13)                  | Pemilik produk                                                                                     |
| P4-8     | Obrolan yang memuat jam ("Makan siang dulu 12:00") masuk Review sebagai "tidak dikenali". Aman, tetapi menambah antrean Review.                                                                                                                                                                              | Low                                | Rekomendasi: filter obrolan, setelah ada contoh pesan nyata                                        |
| P4-9     | Jalur Tempel/Bagikan membaca di browser. Pengguna lama dengan aplikasi yang masih tersimpan di cache memakai pembaca lama sampai halaman diperbarui. Database (P4-3) adalah pengaman terakhir.                                                                                                               | Low                                | Ikut tertutup oleh P4-3                                                                            |

Catatan risiko P4-3: hanya operator yang login (admin, koordinator, activity_creator) yang bisa memanggil
RPC itu. Peran yang sama memang sudah boleh menambah kejadian lewat form. Jadi celah ini bukan kenaikan
hak akses, melainkan pengaman lapisan kedua yang belum lengkap. Pembaca resmi sudah diperbaiki (P4-1).

## 5. Hasil pengujian setiap kategori

Sumber angka:

- (a) `src/test/phase4-classification-corpus.test.ts`: pembaca, 91 tes;
- (b) `docs/jettflow/db-tests/phase4_corpus_e2e.ts`: HP → Worker → database, dan jalur Tempel → database,
  79 pemeriksaan.

(b) dijalankan dua kali pada skema 0000–0010 (sama dengan Preview) dan dua kali pada 0000–0011. Hasilnya
79/79 setiap kali.

| Kategori                       |                      Total | Lulus | Gagal |
| ------------------------------ | -------------------------: | ----: | ----: |
| Operational classification     |           46 (a 34 + b 12) |    46 |     0 |
| Non-operational classification |            18 (a 11 + b 7) |    18 |     0 |
| Ambiguous messages             |            28 (a 20 + b 8) |    28 |     0 |
| ETA/planning filters           |            31 (a 22 + b 9) |    31 |     0 |
| Stop/Continue                  |              8 (a 4 + b 4) |     8 |     0 |
| Event processing               |                     11 (b) |    11 |     0 |
| Review Queue                   |                      7 (b) |     7 |     0 |
| Duplicate protection           |                      4 (b) |     4 |     0 |
| Security/RLS/integritas        |                     16 (b) |    16 |     0 |
| Regression (lihat bagian 10)   | 1 (b) + seluruh suite lama | semua |     0 |

### Bukti pembentukan kejadian (jalur Tempel, koordinator, data [UJI])

Kronologi akhir yang tersimpan, dalam WITA:

```
ARV 08:00 (AI) · AS 08:30 (AI) · HCI_IDS 08:35 (AUTO) · COMM 08:40 (AUTO)
STOP 10:00 "heavy rain" · CONT 10:30 G5 · STOP 11:00 "due to barge shifting" · CONT 11:20 G7
STOP 12:00 "A2B cleaning" · CONT 12:15 G3 · COMP 13:00 · FINAL_DRAFT 13:05 (dari pesan) · CSOF 14:00 (dari "Cast Off")
```

Hasil per pemeriksaan:

- Nomor sandar BBA dibuat saat A/S pertama.
- HCI yang dilaporkan lagi, CSOF kedua, dan pesan A/S yang dikirim ulang tidak membuat kejadian ganda.
- Stop tanpa alasan → Review dengan alasan ALASAN_STOP_TIDAK_ADA.
- Continue tanpa Gunung → Review.
- Siklus Stop sebelumnya tidak tertimpa.
- Status tetap ACTIVE setelah CSOF.
- Setiap kejadian dari pesan menunjuk ke pesan sumbernya.

### Bukti Mode Bayangan (jalur HP, lewat Worker)

34 pesan corpus dikirim dari perangkat uji yang ditandatangani dengan benar. Hasilnya:

- 11 pesan operasional → NEEDS_REVIEW. **0 kejadian dan 0 aktivitas dibuat.**
- 5 pesan non-operasional → PROCESSED, tanpa review, tanpa kejadian.
- Semua Review memiliki alasan dan kutipan bukti dari teks asli.
- Review pesan jadwal tidak bisa "Setujui" menjadi kejadian. Koordinator menolak dengan catatan, dan jejak audit tersimpan.

### Kegagalan yang terjadi selama pengujian (semuanya dijelaskan)

| Tes                                                                    | Penyebab                                                                                                                                                          | Dampak                                         | Status                                                                                                        |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Corpus: "Tiba di jetty 08:00", "lepas sandar jetty 14:00"              | Bug P4-2                                                                                                                                                          | Jetty salah dibaca, lalu masuk Review          | **Diperbaiki** + tes                                                                                          |
| Corpus: "08:30 malam alongside" diharapkan ambigu                      | Ekspektasi saya salah: aturan jam yang disepakati membaca "08:30 malam" sebagai 20:30                                                                             | Tidak ada                                      | Kasus diganti dengan "1.30 malam" (benar-benar ambigu). Aturan tidak diubah                                   |
| E2E A0 dan D-timeline                                                  | Salah nama parameter dan kolom di skrip uji saya                                                                                                                  | Tidak ada                                      | Skrip diperbaiki                                                                                              |
| E2E D15                                                                | Ekspektasi saya: pesan yang dikirim ulang ternyata dikenali sebagai **pesan ganda** dan hasil lama dikembalikan, tanpa dibaca ulang. Ini perilaku yang lebih aman | Tidak ada                                      | Ekspektasi disesuaikan dengan perilaku yang benar dan tetap ketat (wajib `duplicate_message`, 1 pesan, 1 A/S) |
| E2E B2 (sekali dari 4 run)                                             | Tes saya bergantung kecepatan run. Kunci duplikat = teks + chat + **menit kirim**, dan kedua pesan uji kebetulan jatuh di menit yang sama                         | Tidak ada                                      | Tes dibuat pasti (menit tetap, berjarak 4 menit)                                                              |
| `dbtest_guard` 29/35 dan `dbtest_guard_deep` 45/48 **pada skema 0011** | Data uji lama belum memuat ID grup, yang wajib sejak Phase 3A. Suite ini belum saya jalankan di Phase 3A                                                          | Uji lama tidak berjalan sampai bagian pengaman | **Diperbaiki**: data uji diberi ID grup. Kini 37/37 dan 49/49 pada 0010 maupun 0011                           |

## 6. Hasil audit Review Queue dan Mode Bayangan

| Pemeriksaan                                                                               | Hasil                                                    |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Mode Bayangan tidak membuat kejadian atau finalisasi otomatis                             | **Lulus** (A7: 0 kejadian, 0 aktivitas dari 34 pesan HP) |
| Perangkat baru otomatis REVIEW_ONLY, Mode Otomatis terkunci (AUTO_MODE_LOCKED)            | **Lulus**                                                |
| Pesan non-operasional tidak menjadi kejadian dan tidak masuk Review                       | **Lulus**                                                |
| Pesan UJI tidak menjadi aktivitas operasional                                             | **Lulus** (E1, A3)                                       |
| Pesan ambigu tidak dipaksakan menjadi kejadian, dan Review menyertakan alasan             | **Lulus**                                                |
| Teks asli tidak bisa diubah, termasuk oleh admin dan langsung di database                 | **Lulus** (B7, B8)                                       |
| Jejak sumber: setiap Review punya bukti dari teks asli, setiap kejadian menunjuk pesannya | **Lulus** (A8, D18)                                      |
| Staff dan activity_creator tidak bisa melihat atau memutuskan Review                      | **Lulus** (C1, C2, C6)                                   |

**Arti "Selesai diproses" (fakta dari kode):** status `PROCESSED` berarti _tidak ada lagi yang tertunda
untuk pesan itu_. Ada tiga kemungkinan:

- pesan sudah dibaca dan tidak memuat kejadian;
- kejadian sudah dicatat;
- semua Review untuk pesan itu sudah diputuskan (`_refresh_message_status`).

Status ini **tidak** berarti aktivitas sudah final atau keputusan operasional selesai. Halaman Pesan Masuk
sudah menampilkan "Bukan laporan operasional" untuk pesan tanpa kejadian (Phase 1). Rekomendasi:
tampilkan juga jumlah kejadian tercatat di samping label itu agar tidak disalahartikan.

## 7. Hasil audit keamanan dan integritas

| No  | Hal                                                       | Hasil                                                     | Bukti                                                                                  |
| --- | --------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Pencegahan pesan ganda                                    | Lulus                                                     | B1, B2, D14, D15                                                                       |
| 2   | Perlindungan replay (nonce satu kali, umur maks. 5 menit) | Lulus                                                     | B3 (409), B4 (401)                                                                     |
| 3   | HMAC / autentikasi perangkat                              | Lulus                                                     | B5 (tanda tangan palsu → 401, tidak disimpan)                                          |
| 4–5 | RLS dan pemisahan peran                                   | Lulus                                                     | C1–C7 + `dbtest_review_rls` 31/31, `dbtest_message_privacy` 45/45                      |
| 6   | Teks asli immutable                                       | Lulus                                                     | B7, B8, A9                                                                             |
| 7   | Waktu terima terpisah dari waktu kirim/kejadian           | Lulus                                                     | A10                                                                                    |
| 8   | Konversi WITA                                             | Lulus                                                     | Kronologi D17 dalam WITA, tanggal DD-MM-YYYY                                           |
| 9   | Penanganan error                                          | Lulus                                                     | Pesan ditolak dengan kode jelas, tidak ada yang hilang diam-diam (A1)                  |
| 10  | Antrean offline dan retry (Android)                       | Lulus di unit test (34/34). Uji fisik Phase 3A: antrean 0 |
| 11  | Isi pesan tidak masuk log                                 | Lulus                                                     | Tidak ada `console.*` di Worker/intake. APK: 0 `Log` (scan dex Phase 3A)               |
| 12  | Tidak ada kredensial rahasia di APK                       | Lulus                                                     | Scan Phase 3A: hanya URL Preview                                                       |
| 13  | Server sebagai otoritas validasi                          | **Sebagian**                                              | Database memeriksa ulang semua, tetapi daftar kata rencananya belum lengkap (**P4-3**) |
| —   | Chat pribadi tidak disimpan                               | Lulus                                                     | B6: REJECTED_NOT_GROUP, 0 baris tersimpan                                              |

## 8. Perbaikan yang dilakukan (lokal, belum di-commit)

1. `src/lib/intake/rules-reader.ts`: kata jadwal/expected dan akhiran "-nya" masuk daftar rencana (P4-1).
   Jam tidak lagi dibaca sebagai nomor jetty (P4-2).
2. `docs/jettflow/db-tests/dbtest_guard.sql` dan `dbtest_guard_deep.sql`: data uji diberi ID grup agar sesuai 0011.
   Ekspektasi tes tidak diubah.
3. Uji baru: `src/test/phase4-classification-corpus.test.ts` dan `docs/jettflow/db-tests/phase4_corpus_e2e.ts`.

Tidak ada perubahan aturan bisnis, schema, migration, RLS, izin, Android, atau mode perangkat.

## 9. Daftar file yang berubah di Phase 4

| File                                                 | Status                                  |
| ---------------------------------------------------- | --------------------------------------- |
| `src/lib/intake/rules-reader.ts`                     | diubah (+7 −4 baris, termasuk komentar) |
| `src/test/phase4-classification-corpus.test.ts`      | baru                                    |
| `docs/jettflow/db-tests/phase4_corpus_e2e.ts`        | baru                                    |
| `docs/jettflow/db-tests/dbtest_guard.sql`            | diubah (data uji: ID grup)              |
| `docs/jettflow/db-tests/dbtest_guard_deep.sql`       | diubah (data uji: ID grup)              |
| `docs/reports/JETTYFLOW-PHASE-4-AUTOMATION-AUDIT.md` | baru (laporan ini)                      |

Perubahan Phase 1–3A yang belum di-commit tetap ada dan tidak diubah.

**Insiden kerja (jujur):** dua kali saya tidak sengaja menjalankan `git stash` di akhir perintah
pemeriksaan. Perintah itu memindahkan semua perubahan lokal ke tempat simpanan sementara. Kedua kali
langsung dipulihkan dengan `git stash pop`. Setelah pemulihan:

- 39 file berubah tetap ada;
- tempat simpanan kosong;
- hash APK tetap `a644eedc…f7bc99`;
- semua tes dijalankan ulang setelahnya.

## 10. Total tes aktual

| Suite                                        | Skema 0010 (seperti Preview) |                        Skema 0011 (lokal) |
| -------------------------------------------- | ---------------------------: | ----------------------------------------: |
| Vitest (26 file, termasuk 91 corpus Phase 4) |                      445/445 |                                         — |
| `phase4_corpus_e2e.ts` (baru)                |                   79/79 (2×) |                                79/79 (2×) |
| `stage2_e2e.ts`                              |                      140/140 |                                   141/141 |
| `dbtest.sql`                                 |                        80/80 |                                     80/80 |
| `dbtest_intake.sql`                          |                        59/59 |                                     59/59 |
| `dbtest_review.sql`                          |                        23/23 |                                     23/23 |
| `dbtest_review_rls.sql`                      |                        31/31 |                                     31/31 |
| `dbtest_message_privacy.sql`                 |                        45/45 |                                     45/45 |
| `dbtest_device.sql`                          |                        55/55 |                                     55/55 |
| `dbtest_guard.sql`                           |                        37/37 | 37/37 (sebelum perbaikan data uji: 29/35) |
| `dbtest_guard_deep.sql`                      |                        49/49 | 49/49 (sebelum perbaikan data uji: 45/48) |
| `dbtest_group_identity.sql`                  |                            — |                                     14/14 |
| `guard_corpus.ts`                            |                151 lulus / 0 |                             151 lulus / 0 |
| `parser_pipeline.ts`                         |                        71/71 |                                     71/71 |
| Android unit test                            |                        34/34 |                                           |
| Android `lintRelease`                        |          selesai tanpa error |                                           |
| TypeScript `tsc --noEmit`                    |                      0 error |                                           |
| ESLint pada file yang berubah                |                      0 error |                                           |
| Prettier pada file yang berubah              |                         rapi |                                           |
| `bun run build`                              |                     berhasil |                                           |

Catatan: `eslint .` untuk seluruh repo masih melaporkan error format **lama** di 20 file yang tidak saya
ubah, misalnya `src/integrations/supabase/*` (dilarang diubah menurut AGENTS.md), `src/components/ui/*`,
dan halaman master data. Error itu sudah ada sebelum Phase 4.

## 11. Masalah yang belum terselesaikan

1. **P4-3**: daftar kata rencana di pengaman database belum lengkap. Butuh migration dan persetujuan.
2. P4-4 sampai P4-7: keputusan aturan bisnis (HCI/IDS, Final Draft otomatis, MENUNGGU FINALISASI dan Cargo
   Report, kejadian non-loading).
3. Belum ada **contoh pesan WhatsApp operasional asli**. Semua corpus adalah buatan sesuai format yang
   diketahui. Pengenalan format nyata belum terbukti.
4. Migration 0011 (Phase 3A) belum diterapkan ke Preview, dan semua pekerjaan Phase 1–4 belum di-commit.

## 12. Risiko yang masih ada

- Pesan jadwal dari klien yang dipalsukan atau dari klien lama lolos ke database (P4-3). Hanya bisa
  dilakukan pengguna yang login dengan peran operator.
- Antrean Review bisa ramai oleh obrolan berjam (P4-8).
- Format pesan nyata di grup operasional bisa berbeda dari corpus uji.
- Notifikasi Android bisa terpotong atau tergabung. Penerima menandainya `truncated` → Review, tetapi isi
  yang hilang tidak bisa dipulihkan dari notifikasi.
- Tidak ada sistem yang benar-benar aman. Risiko di atas dikurangi, bukan dihapus.

## 13. Rekomendasi langkah berikutnya

1. Setujui pembuatan **migration 0012** (lokal dulu, dengan rollback dan tes) yang menyamakan daftar kata
   rencana di `_reading_guard` dengan pembaca. Setelah diuji, terapkan ke Preview dengan persetujuan terpisah.
2. Putuskan P4-4 (HCI dan IDS satu atau dua kejadian), P4-5, P4-6, dan P4-7. Setelah itu dokumen aturan resmi diperbarui.
3. Kumpulkan 30–50 contoh pesan operasional asli yang sudah disamarkan (nama barge boleh diganti). Corpus
   lalu diuji dengan format nyata.
4. Commit dan push Phase 1–4 ke branch fitur untuk ditinjau. Belum merge ke `dev`.
5. Jalankan Mode Bayangan di grup uji selama beberapa hari, lalu bandingkan isi Review dengan kejadian
   sebenarnya (tingkat salah baca).

## 14. Status kesiapan Mode Otomatis

**Belum siap.** Mode Otomatis tetap terkunci dan tidak direkomendasikan saat ini, walaupun semua tes lulus.
Alasannya:

- pengaman database belum lengkap (P4-3);
- empat keputusan aturan bisnis masih terbuka;
- belum ada uji dengan pesan operasional asli;
- belum ada periode Mode Bayangan yang diukur di grup nyata.

## Kesimpulan wajib

| Komponen                     | Penilaian   | Alasan singkat                                                                                                                                                                                    |
| ---------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android Receiver             | **PASS**    | Uji fisik berhasil (1 tertangkap, 1 terkirim, antrean 0). 34/34 unit test, lint bersih. Hanya w4b dan grup, ID grup wajib                                                                         |
| Message Intake               | **PASS**    | Pesan asli tersimpan, immutable, tidak ada yang hilang. Duplikat, replay, dan tanda tangan diuji                                                                                                  |
| Operational Classification   | **PARTIAL** | Corpus buatan lulus setelah P4-1/P4-2 diperbaiki. Belum diuji dengan pesan asli. Heavy Rain dan sejenisnya tanpa Stop belum jadi jenis kejadian                                                   |
| Event Processing             | **PARTIAL** | Aturan A/S → HCI_IDS +5 / COMM +10, Stop/Continue, duplikat, dan CSOF ≠ final benar. Final Draft otomatis, MENUNGGU FINALISASI, Cargo Report, dan HCI/IDS terpisah belum ada (menunggu keputusan) |
| Review Queue                 | **PASS**    | Mode Bayangan, alasan, bukti, hak akses, dan audit terbukti                                                                                                                                       |
| Security                     | **PARTIAL** | Semua pemeriksaan lulus kecuali pengaman database untuk kata jadwal (P4-3, Medium)                                                                                                                |
| Overall Automation Readiness | **PARTIAL** | Fondasi siap untuk Mode Bayangan. **Tidak siap untuk Mode Otomatis**                                                                                                                              |
