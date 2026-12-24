# JETTYFLOW — P4-4: HCI & IDS Business Rule Confirmation

Tanggal: 23-12-2026 (WITA). Lingkungan: **lokal saja**. Preview dan Production tidak diakses atau diubah.
Tidak ada commit, push, merge, deploy, atau migration. Mode Bayangan tetap berlaku dan AUTO tetap terkunci.

## 1. Keputusan pemilik (dicatat apa adanya)

HCI dan IDS adalah **SATU KEJADIAN GABUNGAN dengan SATU TIMESTAMP**:

- tampilan "HCI & IDS";
- kode kejadian di database `HCI_IDS`;
- satu baris kejadian dalam kronologi, dengan satu waktu;
- urutan A/S → HCI & IDS → COMM;
- waktu otomatis = A/S + 5 menit;
- **tidak boleh** dibuat sebagai dua kejadian, dihitung dua kali, atau digandakan.

## 2. Kesimpulan audit

| Bagian                              | Sesuai keputusan?                                                                                                                                                                                                                                                                                     | Bukti                                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| BR-T-01 dan istilah di aturan resmi | **Ya.** "HCI & IDS = A/S + 5" dan "Satu baris kejadian"                                                                                                                                                                                                                                               | `JETTYFLOW_BUSINESS_RULES.md` (branch `docs/business-rules`)                                                          |
| Pertanyaan terbuka (spec v2 no. 3)  | **Tidak, masih ambigu**: "HCI & IDS satu atau dua kejadian tersimpan — Masih terbuka"                                                                                                                                                                                                                 | `JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md` bagian H, `daily-activity-spec-v2.md` §7 no. 3. **Sudah diperbarui** (bagian 4) |
| Jenis kejadian di aplikasi          | **Ya.** Hanya `HCI_IDS`. Tidak ada `HCI` atau `IDS`. Label "HCI & IDS". Termasuk kejadian satu kali per aktivitas                                                                                                                                                                                     | `src/lib/activities.ts`, `src/lib/intake/types.ts`                                                                    |
| Reader                              | **Ya.** Satu baris yang memuat HCI dan/atau IDS ("HCI & IDS", "HCI/IDS", "HCI dan IDS", "HCI, IDS", "IDS & HCI", "hci&ids", "HCI", "IDS") → **satu** bacaan `HCI_IDS`. HCI dan IDS yang ditulis dengan jam masing-masing → dua bacaan, keduanya `HCI_IDS`, dan database menyatukannya (baris berikut) | `rules-reader.ts`, tes baru                                                                                           |
| Database guard (0008/0012)          | **Ya.** Kata kejadian `HCI_IDS` = `hci` atau `ids`                                                                                                                                                                                                                                                    | `_rg_event_words`                                                                                                     |
| Pemrosesan kejadian (0004/0005)     | **Ya, satu kejadian:**                                                                                                                                                                                                                                                                                | `add_activity_event`, `_apply_extraction_item`                                                                        |
|                                     | - A/S membuat tepat satu `HCI_IDS` di A/S + 5 (AUTO), kecuali sudah ada                                                                                                                                                                                                                               |                                                                                                                       |
|                                     | - `HCI_IDS` kedua ditolak (EVENT_EXISTS)                                                                                                                                                                                                                                                              |                                                                                                                       |
|                                     | - jenis `HCI`/`IDS` ditolak (EVENT_TYPE_INVALID dan check constraint tabel)                                                                                                                                                                                                                           |                                                                                                                       |
|                                     | - penulisan kejadian per aktivitas dikunci berurutan (`for update`), jadi dua permintaan bersamaan tidak bisa membuat dua                                                                                                                                                                             |                                                                                                                       |
|                                     | - HCI/IDS dengan jam sama → DUPLICATE; jam berbeda → Review KONFLIK_DENGAN_DATA_TERSIMPAN                                                                                                                                                                                                             |                                                                                                                       |
| Koreksi A/S                         | **Ya.** HCI & IDS dan COMM yang masih AUTO ikut bergeser, tetap satu masing-masing, urutan tetap                                                                                                                                                                                                      | `update_activity_event`                                                                                               |
| Daily Activity Report               | **Ya.** REMARK mencetak satu baris "jj:mm HCI & IDS"                                                                                                                                                                                                                                                  | `daily-report.ts` + tes yang sudah ada                                                                                |
| Urutan A/S → HCI & IDS → COMM       | **Sebagian.** Benar untuk waktu otomatis, koreksi A/S, dan pesan yang lengkap. **Celah P4-4a** (bagian 3)                                                                                                                                                                                             | Uji lokal                                                                                                             |

## 3. Temuan P4-4a — HCI & IDS bisa tercatat sebelum A/S (tidak diperbaiki)

> **Pembaruan 23-12-2026:** pemilik memilih opsi C. Celah ini ditutup **di lingkungan lokal** oleh migration
> 0013; belum diterapkan ke Preview atau Production. Lihat `docs/reports/JETTYFLOW-P4-4A-MIGRATION-0013.md`.

**Bukti** (PostgreSQL lokal, data [UJI]):

1. Pesan "08:00 Arrival at Jetty": APPLIED.
2. Pesan "08:20 HCI": **APPLIED**. Saat itu belum ada A/S.
3. Pesan "08:30 Alongside": APPLIED. HCI & IDS otomatis tidak dibuat karena sudah ada.

Kronologi yang tersimpan: `ARV 08:00 · HCI_IDS 08:20 · AS 08:30 · COMM 08:40`.

Akibatnya:

- urutan terbalik (HCI & IDS sebelum A/S);
- waktu HCI & IDS tidak sama dengan A/S + 5.

Hal sejenis bisa terjadi lewat form manual. Penyebabnya, `add_activity_event` tidak memeriksa
keberadaan atau waktu A/S untuk `HCI_IDS`. Layar input juga sengaja tidak memberi peringatan
"A/S belum dicatat" untuk HCI & IDS (`src/lib/activities.ts`, `eventWarnings`).

**Kenapa tidak diperbaiki sekarang:** perbaikan yang benar harus di database, karena database adalah
pengaman terakhir. Itu butuh migration, sedangkan migration butuh persetujuan terpisah. Kode aplikasi
tidak saya ubah agar layar dan database tidak berbeda aturan.

**Usulan (menunggu persetujuan): migration 0013, lokal dulu.**

- `add_activity_event`: `HCI_IDS` hanya diterima bila A/S sudah ada **dan** waktunya **sesudah** A/S.
  Jika tidak, ditolak dengan kode baru (misalnya `HCI_IDS_SEBELUM_AS`).
- Jalur pesan: pembacaan seperti itu masuk **Review**, tidak dicatat.
- Opsional: layar input memberi peringatan yang sama.
- Pertanyaan untuk pemilik: bila koreksi manual HCI & IDS (BR-T-09) atau koreksi A/S membuat HCI & IDS
  lebih awal dari A/S, apakah koreksi itu ditolak, atau hanya diberi peringatan?

## 4. Perubahan dokumentasi

### 4.1 Aturan resmi (branch `docs/business-rules`, dibuka di folder terpisah `/home/user/jbhh-business-rules`)

Branch kerja utama **tidak** dipindah. Perubahan di folder itu belum di-commit.

| File                                            | Perubahan                                                                                                                                                                                    |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md`      | Versi 1.1. Spec v2 no. 3 → **Diputuskan 23-12-2026 (P4-4)**. Bagian baru **J. Keputusan pemilik yang sudah dicatat** berisi keputusan P4-4 apa adanya. Catatan bahwa **OQ-10 tetap terbuka** |
| `docs/JETTYFLOW_BUSINESS_RULES.md`              | Versi 1.1. Istilah "HCI & IDS" diperjelas: satu kejadian gabungan, satu waktu, kode `HCI_IDS`. Aturan baru **BR-T-11** (teks di bawah)                                                       |
| `docs/JETTYFLOW_BUSINESS_RULES_GAP_ANALYSIS.md` | Baris BR-T-11: **SEBAGIAN SESUAI**, dengan celah urutan P4-4a                                                                                                                                |

Urutannya mengikuti BR-X-02: keputusan dicatat dulu di daftar pertanyaan, lalu aturan diperbarui dan
versinya dinaikkan. Diff di file-file itu terlihat lebih besar karena Prettier merapikan ulang lebar
tabel; isi yang berubah hanya baris di atas.

Teks BR-T-11:

> **HCI dan IDS adalah SATU kejadian gabungan dengan SATU timestamp** (keputusan pemilik 23-12-2026,
> P4-4). Tampilan "HCI & IDS", kode kejadian `HCI_IDS`, satu baris dalam kronologi. Urutan A/S → HCI &
> IDS → COMM. Waktu otomatis = A/S + 5 menit (BR-T-01). **DILARANG** membuat HCI dan IDS sebagai dua
> kejadian terpisah, menghitungnya dua kali, atau menggandakannya. Bila HCI dan IDS dilaporkan dengan jam
> berbeda, yang tersimpan tetap satu kejadian; perbedaannya diputuskan orang lewat Review.

Kalimat terakhir menjelaskan perilaku yang sudah ada (KONFLIK_DENGAN_DATA_TERSIMPAN → Review). Ini
bukan aturan baru. Bila pemilik tidak setuju dengan kalimat ini, kalimat ini bisa dihapus.

Yang **tidak** diubah:

- **OQ-10** (letak HCI & IDS di DAR: REMARK saja, baris kepala, atau keduanya) dan BR-R-02/BR-R-06.
  Keputusan P4-4 tidak menjawab soal ini.
- Aturan P4-5, P4-6, dan P4-7 (BR-T-03, OQ-07, status finalisasi, dan kejadian non-muat).

### 4.2 Branch kerja (`feature/whatsapp-intake-phase1`)

| File                                                 | Perubahan                                                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `docs/jettflow/daily-activity-spec-v2.md`            | Dua kalimat: keputusan dikonfirmasi (§3), pertanyaan terbuka no. 3 ditandai diputuskan, dan OQ-10 tetap terbuka                |
| `docs/reports/JETTYFLOW-PHASE-4-AUTOMATION-AUDIT.md` | Catatan pembaruan P4-4. Catatan Phase 4C juga ditambahkan, karena catatan 4B masih menyebut 0012 "belum diterapkan ke Preview" |
| `docs/jettflow/db-tests/README.md`                   | Satu baris tabel untuk suite baru                                                                                              |

## 5. Tes regresi baru

| File                                        | Isi                    | Hasil                                                                                    |
| ------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------- |
| `src/test/hci-ids-decision.test.ts`         | Lihat rincian di bawah | **18/18**                                                                                |
| `docs/jettflow/db-tests/dbtest_hci_ids.sql` | Lihat rincian di bawah | **21/21** di 0000–0008, 0000–0010, 0000–0010 + 0012 (sama dengan Preview), dan 0000–0012 |

Isi `hci-ids-decision.test.ts`:

- hanya ada kode `HCI_IDS`, berlabel "HCI & IDS", tidak ada `HCI`/`IDS`, satu kali per aktivitas;
- waktu otomatis A/S + 5 dan COMM A/S + 10;
- 11 variasi penulisan dalam satu baris → tepat satu `HCI_IDS`;
- HCI dan IDS yang ditulis terpisah hanya menghasilkan `HCI_IDS`;
- A/S, HCI & IDS, dan COMM tetap berurutan;
- kronologi A/S → HCI & IDS → COMM;
- REMARK DAR satu baris "08:35 HCI & IDS".

Isi `dbtest_hci_ids.sql`:

- A/S → tepat satu HCI & IDS di +5 (AUTO) dan COMM di +10, berurutan;
- "HCI" dan "IDS" di dua baris dengan jam sama → DUPLICATE, tetap satu;
- "HCI & IDS" dikirim lagi → DUPLICATE;
- A/S, HCI & IDS, dan COMM dalam satu pesan → satu masing-masing;
- jam berbeda → Review KONFLIK_DENGAN_DATA_TERSIMPAN, tetap satu kejadian;
- HCI & IDS kedua secara manual → EVENT_EXISTS;
- jenis `HCI`/`IDS` ditolak oleh fungsi **dan** oleh tabel;
- koreksi A/S → HCI & IDS dan COMM ikut bergeser, tetap berurutan;
- di semua data uji: tidak ada aktivitas dengan lebih dari satu HCI & IDS.

Celah P4-4a **tidak** dimasukkan sebagai tes yang lulus, karena itu akan mengunci perilaku yang salah.
Celah ini juga tidak dimasukkan sebagai tes gagal di suite (semua suite harus hijau). Buktinya ada di
bagian 3. Tesnya akan ditambahkan bersama migration 0013 bila disetujui.

## 6. Hasil semua pemeriksaan

| Pemeriksaan                                | Hasil                                  |
| ------------------------------------------ | -------------------------------------- |
| Vitest (28 file)                           | **488/488** (470 sebelumnya + 18 baru) |
| `dbtest_hci_ids.sql` (4 skema)             | 21/21 setiap skema                     |
| TypeScript `tsc --noEmit`                  | 0 error                                |
| ESLint dan Prettier pada file yang berubah | bersih                                 |
| `bun run build`                            | berhasil                               |

Kode aplikasi, migration, dan suite database lama **tidak diubah**, jadi tidak diuji ulang. Hasil
terakhirnya ada di Phase 4B: semua lulus.

## 7. File yang berubah di P4-4

| File                                                                           | Status                       |
| ------------------------------------------------------------------------------ | ---------------------------- |
| `src/test/hci-ids-decision.test.ts`                                            | baru                         |
| `docs/jettflow/db-tests/dbtest_hci_ids.sql`                                    | baru                         |
| `docs/jettflow/db-tests/README.md`                                             | satu baris                   |
| `docs/jettflow/daily-activity-spec-v2.md`                                      | dua kalimat                  |
| `docs/reports/JETTYFLOW-PHASE-4-AUTOMATION-AUDIT.md`                           | dua catatan pembaruan        |
| `docs/reports/JETTYFLOW-P4-4-HCI-IDS-DECISION.md`                              | baru (laporan ini)           |
| `/home/user/jbhh-business-rules/docs/JETTYFLOW_BUSINESS_RULES.md`              | BR-T-11, istilah, versi 1.1  |
| `/home/user/jbhh-business-rules/docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md`      | keputusan dicatat, versi 1.1 |
| `/home/user/jbhh-business-rules/docs/JETTYFLOW_BUSINESS_RULES_GAP_ANALYSIS.md` | baris BR-T-11                |

Keadaan Git:

- branch kerja utama: 49 entri belum di-commit (Phase 1–4B, Phase 4C, P4-4);
- folder `docs/business-rules`: 3 file belum di-commit;
- `dev` = `87d2782`, `main` = `119b0e6`, dan `docs/business-rules` = `464b022` di GitHub, semuanya
  tidak berubah;
- Preview tetap seperti hasil Phase 4C (0012 aktif).

## 8. Status

| Hal                                                      | Status                                         |
| -------------------------------------------------------- | ---------------------------------------------- |
| Keputusan P4-4 tercatat sebagai aturan resmi (BR-T-11)   | **Selesai** (lokal, belum di-commit)           |
| Implementasi: satu kejadian, satu waktu, tanpa duplikasi | **PASS**                                       |
| Implementasi: urutan A/S → HCI & IDS → COMM              | **PARTIAL**, celah P4-4a, butuh migration 0013 |
| OQ-10 (letak di DAR)                                     | Tetap terbuka                                  |
| Mode Otomatis                                            | Tetap **tidak siap** dan terkunci              |
