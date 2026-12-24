# JETTYFLOW — Aturan Bisnis Resmi (Single Source of Truth)

**JETTYFLOW — Jetty Management System**
Dibuat oleh Muhammad Adriansyah Agil Anugrah

| Item            | Isi                                                                                                                                                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Versi dokumen   | 1.3 (24-12-2026): BR-T-12 diperjelas (koreksi A/S diperbolehkan selama kronologi akhir sah) dan BR-T-13 ditambahkan (pembulatan 5 menit, laporan aktual menggantikan AUTO). 1.2 (23-12-2026): BR-T-12 ditambahkan (keputusan P4-4a). 1.1 (23-12-2026): BR-T-11 ditambahkan dan istilah HCI & IDS diperjelas (keputusan P4-4). 1.0 (20-12-2026) |
| Status          | Disusun dari keputusan pemilik produk. Aturan yang belum jelas tidak diisi sendiri; aturan itu ditandai **TERBUKA** dan dirujuk ke `docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md`                                                                                                                                                                  |
| Sumber          | (1) Instruksi pemilik produk "TASK: CREATE JETTYFLOW BUSINESS RULES & OPERATIONAL WORKFLOW" (20-12-2026). (2) Keputusan pemilik yang sudah tercatat di `docs/jettflow/daily-activity-spec-v2.md` (U-1 s.d. U-18). (3) Format laporan yang disetujui di `docs/jettflow/report-formats.md`                                                       |
| Dokumen terkait | Alur kerja: `docs/JETTYFLOW_OPERATIONAL_WORKFLOW.md`. Perbandingan dengan kode: `docs/JETTYFLOW_BUSINESS_RULES_GAP_ANALYSIS.md`. Pertanyaan terbuka: `docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md`                                                                                                                                                |

## Cara membaca dokumen ini

- Setiap aturan diberi kode (misalnya `BR-S-02`). Kode ini dipakai di dokumen gap analysis dan pertanyaan terbuka.
- Arti kata kunci:
  - **WAJIB**: harus selalu dipenuhi.
  - **DILARANG**: tidak boleh terjadi dalam kondisi apa pun.
  - **TERBUKA**: aturannya belum lengkap dan menunggu keputusan pemilik produk. Developer **tidak boleh** mengisi kekosongannya sendiri.
- Dokumen ini hanya menjelaskan _apa_ aturannya, bukan cara membuatnya di kode.
- Bila dokumen ini berbeda dengan kode, dokumen ini yang menjadi acuan. Perbedaannya dicatat di gap analysis.
- Aturan **tidak boleh diubah tanpa persetujuan pemilik produk** (lihat bagian 13).

---

## 1. Identitas produk dan prinsip utama

### 1.1 Identitas

| Item                   | Nilai                                              |
| ---------------------- | -------------------------------------------------- |
| Produk                 | JETTYFLOW                                          |
| Kategori               | Jetty Management System                            |
| Pembuat                | Muhammad Adriansyah Agil Anugrah                   |
| Perusahaan             | **BBA** (Berau Bara Abadi) dan **BC** (Berau Coal) |
| Lokasi operasi         | **Jetty 1** dan **Jetty 2**                        |
| Zona waktu             | **WITA (BERAU)**, Asia/Makassar, UTC+08:00         |
| Format tanggal dan jam | DD-MM-YYYY, 24 jam                                 |

### 1.2 Prinsip (berlaku untuk semua aturan lain)

| Kode    | Prinsip                                                                                                                   |
| ------- | ------------------------------------------------------------------------------------------------------------------------- |
| BR-P-01 | **Otomatisasi adalah tujuan utama.** Data operasional sebaiknya masuk dari pesan operasional, bukan diketik ulang.        |
| BR-P-02 | **Input manual dikurangi.** Input manual tetap boleh untuk koreksi dan untuk data yang tidak ada di pesan.                |
| BR-P-03 | **Keamanan lebih penting daripada tampilan.** Perbaikan tampilan tidak boleh melemahkan pemeriksaan data atau hak akses.  |
| BR-P-04 | **Semua data operasional dapat ditelusuri ke sumbernya**: pesan asli, orang yang mengisi, atau aturan yang menghitungnya. |
| BR-P-05 | **DILARANG mengarang atau menebak data.**                                                                                 |
| BR-P-06 | **Informasi yang tidak jelas WAJIB masuk Review.** Informasi itu tidak boleh dicatat sebagai kejadian.                    |

---

## 2. Istilah

| Istilah                         | Arti di JETTYFLOW                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| ARV                             | Arrival at Jetty: tongkang tiba di jetty. Ini awal catatan aktivitas. Kedatangan di tempat lain (labuh, muara, buoy) **bukan** ARV.                   |
| A/S                             | Alongside: tongkang sandar di jetty.                                                                                                                  |
| HCI & IDS                       | **Satu kejadian gabungan dengan satu waktu** (kode `HCI_IDS`). Satu baris "HCI & IDS" dalam kronologi. Waktunya dihitung dari A/S (BR-T-01, BR-T-11). |
| COMM                            | Commenced Loading: muat dimulai.                                                                                                                      |
| Stop Loading / Continue Loading | Muat berhenti dan muat dilanjutkan. Pasangan ini bisa terjadi berulang kali.                                                                          |
| Gunung                          | Nomor gunung (stockpile) yang dicatat saat Continue Loading. Nomornya ditentukan di lapangan atau oleh Master Loading, **bukan oleh JETTYFLOW**.      |
| COMP                            | Completed Loading: muat selesai.                                                                                                                      |
| Final Draft                     | Final Draft Survey.                                                                                                                                   |
| CSOF / Cast Off                 | Satu kejadian yang sama: tongkang lepas dari jetty. Disimpan sebagai CSOF.                                                                            |
| COB                             | Nilai muatan yang dicetak di kepala Daily Activity. **COB bukan laporan muatan** (BR-M-02).                                                           |
| Laporan muatan                  | Laporan hasil muat dari Surveyor melalui Master Loading. Isinya dijelaskan di bagian 4.                                                               |
| Nomor sandar / nomor barging    | Kode urutan sandar, misalnya `BBA-12-28` (bagian 10).                                                                                                 |
| ETA, rencana, antrean           | Perkiraan atau rencana. **Bukan kejadian aktual** (BR-O-05).                                                                                          |
| Review                          | Daftar pesan atau bacaan yang harus diperiksa manusia sebelum boleh menjadi data.                                                                     |
| Waktu terima                    | Saat pesan diterima JETTYFLOW.                                                                                                                        |
| Waktu kejadian                  | Saat kejadian terjadi di lapangan, menurut isi pesan. Waktu terima dan waktu kejadian tidak boleh dicampur (BR-O-02).                                 |

---

## 3. Status aktivitas tongkang

### 3.1 Tiga jenis status yang terpisah

JETTYFLOW WAJIB membedakan tiga hal. Ketiganya tidak boleh digabung menjadi satu status:

| Jenis status                      | Pertanyaan yang dijawab                              | Nilai                                                                                            | Ditentukan oleh                                    |
| --------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| **A. Status proses barging**      | Apakah tongkang masih dalam proses barging di jetty? | _Sedang berjalan_ (belum ada CSOF) / **Barging selesai** (CSOF tercatat)                         | Ada atau tidaknya kejadian CSOF                    |
| **B. Status kelengkapan laporan** | Dokumen apa yang sudah tersedia?                     | Untuk setiap syarat: tersedia / belum tersedia. Syaratnya **Laporan muatan** dan **Final Draft** | Data laporan muatan dan Final Draft yang tersimpan |
| **C. Status finalisasi**          | Apakah aktivitas sudah FINAL?                        | **MENUNGGU FINALISASI** / **FINAL**                                                              | Gabungan A dan B (BR-S-03, BR-S-04)                |

Status _Dibatalkan_ untuk aktivitas yang batal tetap ada. Aturan ini tidak mengubahnya.

### 3.2 Aturan

| Kode    | Aturan                                                                                                                                                                                                                       |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-S-01 | **Barging selesai** = CSOF sudah tercatat. Sejak itu tongkang **tidak lagi dihitung** sebagai tongkang yang sedang melakukan proses barging di jetty, misalnya di kartu jetty dan di hitungan tongkang yang sedang di jetty. |
| BR-S-02 | **DILARANG menyamakan CSOF dengan FINAL.** CSOF hanya menutup proses barging. CSOF tidak menutup aktivitas.                                                                                                                  |
| BR-S-03 | Aktivitas **hanya boleh FINAL** bila **kedua syarat terpenuhi bersamaan**: (1) laporan muatan tersedia, dan (2) Final Draft tersedia.                                                                                        |
| BR-S-04 | Bila CSOF sudah ada tetapi salah satu syarat BR-S-03 belum tersedia, statusnya **`MENUNGGU FINALISASI`**.                                                                                                                    |
| BR-S-05 | **COB tidak dianggap laporan muatan final.**                                                                                                                                                                                 |
| BR-S-06 | Status sebelum CSOF untuk dimensi C: **TERBUKA** (OQ-01). Juga belum diputuskan apakah FINAL boleh terjadi sebelum CSOF.                                                                                                     |
| BR-S-07 | Apakah FINAL dihitung otomatis oleh sistem atau dikonfirmasi manusia: **TERBUKA** (OQ-02).                                                                                                                                   |
| BR-S-08 | Arti "Final Draft tersedia" (hanya waktu, atau juga angka draft FWD/MD/AFT): **TERBUKA** (OQ-03). Ini berkaitan dengan BR-T-03.                                                                                              |

---

## 4. Laporan muatan

| Kode    | Aturan                                                                                                                                                                     |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-M-01 | Alur laporan muatan: **Surveyor → Master Loading → operasional → JETTYFLOW**.                                                                                              |
| BR-M-02 | **COB berbeda dengan laporan muatan.** COB tidak boleh dipakai untuk memenuhi syarat BR-S-03.                                                                              |
| BR-M-03 | Data laporan muatan yang dicatat bila ada di pesan: **LOT, Jetty, BG, TB, Cargo (MT), Draft FWD, Draft MD, Draft AFT**, serta **nama surveyor dan waktu** bila disebutkan. |
| BR-M-04 | **DILARANG mengisi draft yang tidak disebutkan.** Nilai yang kosong tetap kosong.                                                                                          |
| BR-M-05 | **Pesan asli laporan muatan WAJIB disimpan** dan dapat dibuka dari datanya.                                                                                                |
| BR-M-06 | Data yang ambigu atau tidak cocok dengan aktivitas WAJIB masuk **Review**. Contoh: BG, jetty, atau LOT berbeda.                                                            |
| BR-M-07 | Data mana yang menandakan "laporan muatan tersedia" (minimal field apa saja): **TERBUKA** (OQ-04).                                                                         |
| BR-M-08 | Hubungan Cargo (MT) di laporan muatan dengan COB di kepala Daily Activity: **TERBUKA** (OQ-05).                                                                            |
| BR-M-09 | Arti LOT dan apakah satu aktivitas bisa punya lebih dari satu laporan muatan: **TERBUKA** (OQ-06).                                                                         |

---

## 5. Waktu otomatis

| Kode    | Aturan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-T-01 | **HCI & IDS = A/S + 5 menit.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| BR-T-02 | **COMM = A/S + 10 menit.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| BR-T-03 | **Final Draft = COMP + 5 menit.**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| BR-T-04 | Kejadian sumber (**A/S** dan **COMP**) WAJIB punya sumber yang sah: pesan asli yang lolos pemeriksaan, atau input orang yang berwenang.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| BR-T-05 | Kejadian turunan WAJIB dapat ditelusuri ke kejadian sumbernya. Contoh: HCI & IDS → A/S yang mana.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| BR-T-06 | **DILARANG membuat kejadian sumber secara otomatis.** Contoh: A/S tidak boleh dibuat dari COMM, dan COMP tidak boleh dibuat dari Final Draft.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| BR-T-07 | Semua perhitungan memakai **WITA**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| BR-T-08 | Bila kejadian sumber dikoreksi, kejadian turunannya WAJIB dievaluasi ulang secara konsisten, dan perubahannya tercatat di riwayat (audit).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| BR-T-09 | Kejadian turunan yang sudah dikoreksi manusia tidak boleh ditimpa diam-diam oleh perhitungan ulang. Ini keputusan yang sudah berjalan (spec v2 §4.1). Penerapannya untuk Final Draft: **TERBUKA** (OQ-07).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| BR-T-10 | Apa yang dilakukan bila pesan menyebut jam Final Draft yang berbeda dari COMP + 5: **TERBUKA** (OQ-07).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| BR-T-11 | **HCI dan IDS adalah SATU kejadian gabungan dengan SATU timestamp** (keputusan pemilik 23-12-2026, P4-4). Tampilan "HCI & IDS", kode kejadian `HCI_IDS`, satu baris dalam kronologi. Urutan A/S → HCI & IDS → COMM. Waktu otomatis = A/S + 5 menit (BR-T-01). **DILARANG** membuat HCI dan IDS sebagai dua kejadian terpisah, menghitungnya dua kali, atau menggandakannya. Bila HCI dan IDS dilaporkan dengan jam berbeda, yang tersimpan tetap satu kejadian; perbedaannya diputuskan orang lewat Review.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| BR-T-12 | **Koreksi A/S (keputusan pemilik 23-12-2026 P4-4a, diperjelas 24-12-2026).** HCI & IDS hanya boleh dicatat bila A/S sudah ada dan waktunya sesudah A/S (dan sebelum COMM). Saat A/S dikoreksi, A/S baru dibulatkan naik (BR-T-13), lalu HCI & IDS dan COMM yang masih **otomatis** dihitung ulang: A/S baru + 5 menit dan + 10 menit, pada kejadian yang sama. HCI & IDS atau COMM yang dicatat **manual** atau sudah **diganti laporan aktual dari pesan** tidak pernah digeser. Koreksi **diperbolehkan** selama kronologi akhirnya tetap sah (A/S → HCI & IDS → COMM); koreksi tidak ditolak hanya karena ada kejadian manual/dari pesan. Bila kronologi akhirnya tidak sah, koreksi **ditolak seluruhnya** (tidak ada perubahan sebagian), alasannya ditampilkan di formulir, dan untuk jalur pesan diarahkan ke Review. Berlaku untuk semua jalur: formulir, API, Review Queue, pesan WhatsApp.                                                                    |
| BR-T-13 | **Normalisasi waktu dan laporan aktual (keputusan pemilik 24-12-2026).** Semua waktu memakai WITA (BERAU). **A/S selalu dibulatkan NAIK** ke kelipatan 5 menit (21:54 → 21:55, 21:55 → 21:55, 21:56 → 22:00, 21:58 → 22:00). **Semua kejadian lain dibulatkan ke kelipatan 5 menit TERDEKAT** (21:51 → 21:50, 21:52 → 21:50, 21:53 → 21:55, 21:56 → 21:55, 21:57 → 21:55, 21:58 → 22:00, 21:59 → 22:00). Berlaku untuk ARV, A/S, HCI & IDS, COMM, STOP, CONTINUE, COMP, FINAL DRAFT, CSOF. Waktu asli dari pesan/formulir dan waktu penerimaan pesan disimpan terpisah; pesan WhatsApp asli tidak pernah diubah. Bila WhatsApp kemudian melaporkan jam aktual HCI & IDS atau COMM, kejadian AUTO **diganti pada baris yang sama** (tidak ada baris kedua), dengan audit, sumber pesan dan riwayat tetap tersimpan. Jam aktual yang sama dengan jam AUTO tidak mengubah waktu. Sistem tidak boleh mengarang kejadian aktual: WhatsApp adalah sumber laporan operasional. |

---

## 6. Stop Loading dan Continue Loading

| Kode    | Aturan                                                                                                                                                                                   |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-L-01 | Setiap catatan Stop Loading dan Continue Loading berisi: **ID aktivitas, jenis kejadian, waktu, alasan (Stop), pesan sumber, urutan kronologis, dan referensi ke kejadian pasangannya**. |
| BR-L-02 | **Setiap siklus Stop → Continue adalah catatan sendiri.** Siklus boleh berulang. **DILARANG menimpa siklus sebelumnya.**                                                                 |
| BR-L-03 | Stop Loading mencatat **alasan bila disebutkan**. Alasan disimpan sesuai tulisan di pesan.                                                                                               |
| BR-L-04 | Continue Loading mencatat **Gunung bila tersedia**. **DILARANG mengarang nomor Gunung.**                                                                                                 |
| BR-L-05 | **Downtime** hanya dihitung bila waktu Stop dan Continue sama-sama valid dan pasangannya jelas.                                                                                          |
| BR-L-06 | Bila urutan atau pasangan Stop/Continue tidak jelas, WAJIB masuk **Review**. Contoh: Continue tanpa Stop, Stop dua kali berturut-turut, atau jam terbalik.                               |
| BR-L-07 | **"No Loading Activity"** dicatat sebagai **Stop Loading**, dengan alasan dari pesan.                                                                                                    |
| BR-L-08 | **P5M / P2H** dihitung sebagai Stop Loading **hanya bila konteks pesan menunjukkan muat benar-benar berhenti**. Bila ragu, WAJIB masuk **Review**.                                       |
| BR-L-09 | Apakah Continue Loading **tanpa** Gunung boleh disimpan sebagai kejadian. Saat ini sistem mewajibkan Gunung 1–99: **TERBUKA** (OQ-08).                                                   |
| BR-L-10 | Apakah Stop Loading **tanpa** alasan boleh disimpan, dan bagaimana menuliskannya di laporan: **TERBUKA** (OQ-09).                                                                        |

---

## 7. Daily Activity Report (DAR) per tongkang

| Kode    | Aturan                                                                                                                                                                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BR-R-01 | **Format asli dipertahankan**, yaitu format yang disetujui di `docs/jettflow/report-formats.md` §1, termasuk tanda `*` untuk WhatsApp.                                                                                                                                                                       |
| BR-R-02 | DAR memuat, berurutan: **nama perusahaan, nomor barging, jetty, COB, tanggal, shift, TB, BG, ARV, A/S, HCI & IDS, COMM, COMP, Final Draft, CSOF, REMARK (kronologi), TEMPERATURE, DRAFT, MASTER JETTY**.                                                                                                     |
| BR-R-03 | DAR **hanya disusun dari data yang tersimpan**. Bagian tanpa data dibiarkan kosong. Draft kosong ditulis `-` (format yang disetujui). DILARANG mengarang.                                                                                                                                                    |
| BR-R-04 | REMARK disusun **kronologis (WITA), per hari**. Kalimat diambil dari pesan asli dan hanya diurutkan.                                                                                                                                                                                                         |
| BR-R-05 | Kejadian berikut **tidak boleh hilang** dari DAR bila tercatat: Arrival at Jetty, Alongside, HCI & IDS, Commenced Loading, Stop Loading, Continue Loading, Barge Shifting, Crew Overshift, Generator Fuel Empty, A2B Cleaning, P5M, P2H, Barge Ran Aground, Completed Loading, Final Draft Survey, Cast Off. |
| BR-R-06 | Letak HCI & IDS di DAR **TERBUKA** (OQ-10). Pilihannya: sebagai baris kepala sendiri (BR-R-02), atau hanya di REMARK seperti format yang disetujui.                                                                                                                                                          |
| BR-R-07 | Aturan jam SHIFT (1 SIANG / 2 MALAM), tanggal yang dicetak di DATE, dan sumber nama MASTER JETTY: **TERBUKA** (OQ-11).                                                                                                                                                                                       |
| BR-R-08 | Contoh DAR asli untuk acuan uji persis belum tersedia: **TERBUKA** (OQ-12).                                                                                                                                                                                                                                  |
| BR-R-09 | Kejadian non-muat seperti A2B Cleaning, Barge Ran Aground, atau Generator Fuel Empty: dicatat sebagai baris REMARK saja atau sebagai jenis kejadian tersendiri. **TERBUKA** (OQ-13).                                                                                                                         |

---

## 8. DAR gabungan

| Kode    | Aturan                                                                                                                                                                                   |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-G-01 | Ada **satu halaman** DAR gabungan dengan filter: **tanggal**; **perusahaan** (Semua / BBA / BC); **jetty** (Semua / Jetty 1 / Jetty 2).                                                  |
| BR-G-02 | Isi dikelompokkan menjadi **BBA - Jetty 1, BBA - Jetty 2, BC - Jetty 1, BC - Jetty 2**.                                                                                                  |
| BR-G-03 | Setiap DAR di dalamnya memakai **format asli** (bagian 7). Ini **bukan empat sistem laporan terpisah**. Sumber datanya tetap satu.                                                       |
| BR-G-04 | Aktivitas mana yang masuk ke "tanggal X": **TERBUKA** (OQ-14). Contoh pilihan: aktivitas dengan kejadian pada tanggal itu, aktivitas yang CSOF pada tanggal itu, atau berdasarkan shift. |
| BR-G-05 | Urutan aktivitas di dalam setiap kelompok: **TERBUKA** (OQ-14).                                                                                                                          |

---

## 9. Pemilihan tongkang

| Kode    | Aturan                                                                                                                                                      |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-B-01 | Untuk setiap jetty dan perusahaan, sistem mencari tongkang yang **sedang** muat, atau yang **terakhir** muat, **berdasarkan data tersimpan dan statusnya**. |
| BR-B-02 | **DILARANG menganggap "tongkang terakhir di jetty" otomatis berarti aktif.**                                                                                |
| BR-B-03 | Pengguna boleh **mencari tongkang secara manual**. Pencarian manual **tidak boleh membuat aktivitas ganda**.                                                |
| BR-B-04 | Bila pesan tidak menyebut tongkang dan tongkangnya tidak dapat dipastikan, WAJIB masuk **Review** (BR-P-06).                                                |
| BR-B-05 | Arti "terakhir muat" saat tidak ada yang sedang muat, dan pemakaiannya (hanya saran di Review atau boleh otomatis): **TERBUKA** (OQ-15).                    |

---

## 10. Nomor sandar (nomor barging)

Bagian ini mencatat keputusan pemilik yang sudah berjalan (spec v2, U-1/U-2/U-4). Aturan di sini tidak baru.

| Kode    | Aturan                                                                                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BR-N-01 | Nomor diberikan pada **A/S pertama** aktivitas.                                                                                                              |
| BR-N-02 | Penghitung dipisah **per perusahaan, per tahun dan bulan (WITA)**. Satu penghitung dipakai bersama oleh Jetty 1 dan Jetty 2.                                 |
| BR-N-03 | Bentuk nomor `KODE-BB-NN`, misalnya `BBA-12-28`.                                                                                                             |
| BR-N-04 | Nomor **tidak pernah dipakai ulang**, juga setelah aktivitas dibatalkan. Nomor tidak dialokasikan ulang bila jam A/S dikoreksi.                              |
| BR-N-05 | Nomor awal Desember 2026 sudah disetujui pemilik dan dipasang di Preview. Penulisan bulan Januari–September (`BBA-01-05`) masih asumsi: **TERBUKA** (OQ-16). |

---

## 11. Hak akses

| Kode    | Peran                  | Boleh                                                                                                                                                                                         |
| ------- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-A-01 | **Staff**              | Hanya **melihat**.                                                                                                                                                                            |
| BR-A-02 | **Activity Creator**   | Membuat aktivitas dan mengisi data aktivitas **miliknya sendiri** selama aktivitas masih aktif.                                                                                               |
| BR-A-03 | **Coordinator**        | Semua hak Activity Creator untuk semua aktivitas, ditambah **Review** dan **koreksi**. Coordinator juga boleh menutup dan membatalkan aktivitas.                                              |
| BR-A-04 | **Admin**              | Semua hak, ditambah **pengaturan sistem**: pengguna, data master, perangkat, dan membuka kembali aktivitas.                                                                                   |
| BR-A-05 | **Atasan / Manajemen** | **Hanya membaca** sesuai kewenangan. **DILARANG membuat role Manajemen baru** tanpa analisis kebutuhan dan persetujuan pemilik produk. Apakah cukup memakai peran Staff: **TERBUKA** (OQ-17). |
| BR-A-06 | Semua peran            | Hak akses ditegakkan di **database**. Tampilan hanya mengikuti database.                                                                                                                      |

---

## 12. Otomatisasi dan keamanan data

| Kode    | Aturan                                                                                                                                                                                                                                    |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BR-O-01 | **Pesan WhatsApp asli WAJIB disimpan apa adanya** dan **tidak boleh diubah**.                                                                                                                                                             |
| BR-O-02 | **Waktu terima** pesan disimpan terpisah dari **waktu kejadian**.                                                                                                                                                                         |
| BR-O-03 | Setiap hasil pembacaan (ekstraksi) WAJIB punya **jejak sumber**: pesan dan baris tempat nilai itu ditemukan.                                                                                                                              |
| BR-O-04 | **Pesan ganda dan kejadian ganda WAJIB dicegah.**                                                                                                                                                                                         |
| BR-O-05 | **ETA, rencana, antrean, dan pertanyaan tidak pernah menjadi kejadian aktual.**                                                                                                                                                           |
| BR-O-06 | Pesan yang ambigu WAJIB masuk **Review** (BR-P-06).                                                                                                                                                                                       |
| BR-O-07 | **AI tidak boleh memutuskan aturan bisnis.** AI hanya membantu membaca. Semua perhitungan (waktu otomatis, nomor sandar, downtime, status) bersifat **deterministik**, yaitu dihitung aturan tetap. Saat ini AI berbayar **tidak aktif**. |
| BR-O-08 | DILARANG mengarang **tanggal, jam, Gunung, muatan (cargo), draft, atau nama kapal (TB/BG)**.                                                                                                                                              |
| BR-O-09 | **Setiap koreksi WAJIB dapat diaudit**: siapa, kapan, nilai lama, nilai baru, dan alasan bila diminta.                                                                                                                                    |
| BR-O-10 | Pesan dari perangkat Android penerima tetap dalam mode **REVIEW_ONLY** sampai uji HP fisik selesai dan disetujui pemilik. Ini keputusan keamanan yang sudah berjalan.                                                                     |
| BR-O-11 | Data uji WAJIB ditandai **`[UJI]`**. DILARANG membuat data operasional palsu.                                                                                                                                                             |

---

## 13. Perubahan aturan

| Kode    | Aturan                                                                                                                                                                         |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BR-X-01 | Aturan di dokumen ini **tidak boleh diubah tanpa persetujuan pemilik produk**.                                                                                                 |
| BR-X-02 | Setiap jawaban atas pertanyaan terbuka (OQ-xx) dicatat dulu di `docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md`. Setelah itu aturan di sini diperbarui dan nomor versinya dinaikkan. |
| BR-X-03 | Perubahan kode yang menyentuh aturan di sini WAJIB menyebut kode aturannya (misalnya `BR-S-03`) di commit atau laporan, beserta bukti ujinya.                                  |
| BR-X-04 | Perubahan database (migration) untuk mewujudkan aturan tetap melalui gerbang persetujuan yang berlaku. Migration ke Preview dan Production memerlukan izin eksplisit pemilik.  |
