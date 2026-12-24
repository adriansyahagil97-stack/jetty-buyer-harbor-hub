# JETTYFLOW — Pertanyaan Produk yang Masih Terbuka

**JETTYFLOW — Jetty Management System**
Dibuat oleh Muhammad Adriansyah Agil Anugrah

Versi 1.4 (24-12-2026): konfirmasi WhatsApp mengunci AUTO dan konflik pembulatan ke Review diputuskan. Versi 1.3 (24-12-2026): P4-4a diperjelas dan aturan pembulatan waktu diputuskan. Versi 1.2 (23-12-2026): P4-4a (koreksi A/S) diputuskan. Versi 1.1 (23-12-2026): spec v2 no. 3 (HCI & IDS satu atau dua kejadian) diputuskan. Versi 1.0 (20-12-2026).

Daftar ini berisi hal yang **belum diputuskan** oleh pemilik produk. Developer **tidak boleh** memilih jawabannya sendiri.

- Pilihan yang ditulis di bawah hanya membantu pemilik memutuskan. Pilihan itu **bukan rekomendasi** dan bukan keputusan.
- Bila sebuah pertanyaan belum dijawab, sistem tetap berperilaku aman: data yang ragu masuk Review, dan tidak ada yang ditebak.

Cara menjawab: cukup tulis nomor dan pilihannya, misalnya "OQ-01: B" atau "OQ-08: Gunung boleh kosong". Setelah dijawab, aturan di `docs/JETTYFLOW_BUSINESS_RULES.md` diperbarui (BR-X-02).

| Kolom      | Arti                                                                                                |
| ---------- | --------------------------------------------------------------------------------------------------- |
| Menghambat | Pekerjaan yang tidak bisa dimulai sebelum pertanyaan dijawab (nomor G-x dari gap analysis bagian 4) |
| Asal       | Dari mana pertanyaan muncul                                                                         |

---

## A. Status dan finalisasi

### OQ-01 — Status sebelum CSOF, dan apakah FINAL boleh terjadi sebelum CSOF

- **Konteks**: Aturan menyebut MENUNGGU FINALISASI hanya untuk kondisi "CSOF ada tetapi syarat belum lengkap" (BR-S-04). Status finalisasi untuk tongkang yang belum CSOF tidak disebut.
- **Pertanyaan**:
  1. Sebelum CSOF, status finalisasinya apa?
  2. Bila laporan muatan dan Final Draft sudah tersedia tetapi CSOF belum tercatat, apakah aktivitas boleh FINAL?
- **Pilihan**:
  - A. Sebelum CSOF tidak ada status finalisasi (tampil "—"), dan FINAL wajib setelah CSOF.
  - B. Sebelum CSOF statusnya MENUNGGU FINALISASI juga, dan FINAL wajib setelah CSOF.
  - C. Lainnya.
- **Menghambat**: G-2. **Aturan**: BR-S-04, BR-S-06. **Asal**: aturan baru.

### OQ-02 — FINAL dihitung otomatis atau dikonfirmasi orang?

- **Konteks**: Saat ini Coordinator/Admin menekan "Tandai selesai" tanpa syarat apa pun. Gap analysis mencatat ini sebagai **BERTENTANGAN**.
- **Pertanyaan**: Setelah syarat lengkap, apakah aktivitas langsung FINAL, atau tetap perlu tombol konfirmasi dari Coordinator/Admin?
- **Pilihan**:
  - A. Otomatis.
  - B. Tombol konfirmasi, yang hanya aktif bila syarat lengkap.
  - C. Lainnya.
- **Pertanyaan tambahan**: Bagaimana dengan aktivitas lama yang sudah ditandai "Selesai" tanpa syarat? Apakah ditinjau ulang, atau dibiarkan dengan tanda "ditutup sebelum aturan berlaku"? Data lama **tidak akan diubah** tanpa persetujuan.
- **Menghambat**: G-2. **Aturan**: BR-S-03, BR-S-07.

### OQ-03 — Apa arti "Final Draft tersedia"?

- **Konteks**: Final Draft punya waktu (BR-T-03: COMP + 5) **dan** angka draft (FWD/MD/AFT). Bila waktunya selalu dihitung otomatis setelah COMP, syarat "Final Draft tersedia" akan selalu terpenuhi begitu COMP ada.
- **Pertanyaan**: Syarat FINAL nomor 2 terpenuhi kapan?
- **Pilihan**:
  - A. Kejadian Final Draft tercatat.
  - B. Angka draft FWD, MD, dan AFT tersimpan.
  - C. Keduanya.
  - D. Lainnya.
- **Menghambat**: G-2, G-4. **Aturan**: BR-S-08.

---

## B. Laporan muatan

### OQ-04 — Kapan "laporan muatan tersedia"?

- **Pertanyaan**: Field minimal apa yang harus ada agar laporan muatan dianggap tersedia? Contoh: Cargo MT saja, atau Cargo MT + Draft FWD/MD/AFT, atau semua field termasuk LOT dan surveyor.
- **Menghambat**: G-2, G-3. **Aturan**: BR-M-07.

### OQ-05 — Hubungan Cargo (MT) dengan COB

- **Konteks**: Kepala DAR mencetak `COB : … MT`. Aturan menyatakan COB **bukan** laporan muatan.
- **Pertanyaan**:
  1. Apakah angka Cargo MT dari laporan muatan menggantikan COB di DAR, atau keduanya dicetak terpisah?
  2. Dari mana COB biasanya berasal?
- **Menghambat**: G-3. **Aturan**: BR-M-08.

### OQ-06 — LOT dan jumlah laporan per aktivitas

- **Pertanyaan**:
  1. Apa arti LOT di laporan muatan?
  2. Apakah satu tongkang bisa punya lebih dari satu laporan muatan, misalnya revisi atau beberapa LOT?
  3. Bila ada revisi, mana yang berlaku?
- **Menghambat**: G-3. **Aturan**: BR-M-09.

---

## C. Waktu otomatis

### OQ-07 — Final Draft otomatis bila pesan menyebut jam lain

- **Konteks**: Aturan: Final Draft = COMP + 5 menit. Pesan nyata kadang menulis jam Final Draft sendiri. Pada usability audit dengan data `[UJI]`, COMP 16:00 dan Final Draft 16:10 dari pesan.
- **Pertanyaan**:
  1. Bila pesan menyebut jam Final Draft yang berbeda dari COMP + 5, mana yang dipakai?
  2. Bila COMP dikoreksi, apakah Final Draft otomatis ikut bergeser, seperti HCI/COMM yang ikut A/S?
- **Pilihan untuk pertanyaan 1**:
  - A. Jam di pesan menang, dan Final Draft otomatis tidak dibuat.
  - B. Selalu COMP + 5, dan jam di pesan dicatat sebagai remark.
  - C. Bila berbeda, masuk Review.
  - D. Lainnya.
- **Menghambat**: G-4. **Aturan**: BR-T-09, BR-T-10.

---

## D. Stop / Continue Loading

### OQ-08 — Boleh Continue Loading tanpa nomor Gunung?

- **Konteks**: Database saat ini **mewajibkan** Gunung 1–99. Pesan "Continue loading" tanpa Gunung masuk Review ("GUNUNG_TIDAK_ADA"). Aturan baru berbunyi "Gunung dicatat bila tersedia".
- **Pertanyaan**: Apakah Continue tanpa Gunung boleh dicatat otomatis dengan Gunung kosong? Apakah batas 1–99 sudah benar?
- **Asal**: aturan baru, dan spec v2 §7 no. 5 yang belum dijawab.
- **Menghambat**: G-5. **Aturan**: BR-L-09.

### OQ-09 — Boleh Stop Loading tanpa alasan?

- **Konteks**: Database mewajibkan alasan. Pesan "Stop loading" tanpa alasan masuk Review.
- **Pertanyaan**: Apakah Stop tanpa alasan boleh dicatat otomatis? Bila boleh, apa yang dicetak di REMARK: hanya "Stop Loading"?
- **Menghambat**: G-5. **Aturan**: BR-L-10.

---

## E. Daily Activity Report

### OQ-10 — Letak HCI & IDS di DAR

- **Konteks**: Format yang disetujui (`report-formats.md`) tidak punya baris kepala `*-HCI & IDS : …*`. HCI & IDS dicetak di REMARK ("16:55 HCI & IDS"). Daftar field di aturan baru menaruh HCI & IDS di antara A/S dan COMM.
- **Pilihan**:
  - A. Tetap di REMARK saja, sesuai format lama.
  - B. Tambah baris kepala `*-HCI & IDS : jj:mm / dd-mm-yyyy*`, dan tetap ada di REMARK.
  - C. Baris kepala saja.
- **Aturan**: BR-R-02, BR-R-06.

### OQ-11 — SHIFT, DATE, dan nama Master Jetty

- **Konteks**: Saat ini ketiganya diketik di halaman laporan dan tidak disimpan. DATE bawaannya hari CSOF.
- **Pertanyaan**:
  1. Jam berapa SHIFT 1 (SIANG) dan SHIFT 2 (MALAM)?
  2. DATE di DAR adalah tanggal apa?
  3. Nama Master Jetty berasal dari mana?
- **Asal**: spec v2 §7 no. 2 (belum dijawab). **Menghambat**: G-7.

### OQ-12 — Contoh DAR asli dan contoh pesan asli

- **Konteks**: Pengujian laporan baru dibandingkan dengan template, bukan dengan laporan nyata. Folder `docs/jettflow/contoh-pesan/` masih kosong.
- **Permintaan**: Satu atau beberapa DAR asli dan contoh pesan grup. Nama orang dan nomor telepon boleh disamarkan.
- **Asal**: spec v2 §7 no. 1. **Menghambat**: kepastian G-3, G-5, dan BR-R-04.

### OQ-13 — Kejadian non-muat: REMARK saja atau jenis kejadian sendiri?

- **Konteks**: Barge Shifting, Crew Overshift, Generator Fuel Empty, A2B Cleaning, P5M, P2H, dan Barge Ran Aground tidak boleh hilang dari DAR (BR-R-05). Saat ini baris yang berdiri sendiri masuk Review, dan Review tidak bisa menyimpannya.
- **Pertanyaan**:
  1. Apakah baris seperti ini cukup disimpan sebagai baris REMARK (teks asli, jam, dan pesan sumber)?
  2. Atau perlu jenis kejadian sendiri, misalnya untuk dihitung atau difilter?
  3. Bila menjadi REMARK, apakah boleh otomatis atau harus lewat Review dulu?
- **Menghambat**: G-5. **Aturan**: BR-R-09.

### OQ-14 — DAR gabungan: aktivitas mana yang masuk ke tanggal X, dan urutannya

- **Pilihan**:
  - A. Aktivitas yang punya kejadian pada tanggal itu.
  - B. Aktivitas yang CSOF pada tanggal itu.
  - C. Aktivitas yang aktif pada tanggal itu.
  - D. Berdasarkan shift.
  - E. Lainnya.
- **Pertanyaan tambahan**: Di dalam setiap kelompok, aktivitas diurutkan menurut nomor sandar, ARV, atau A/S?
- **Menghambat**: G-6. **Aturan**: BR-G-04, BR-G-05.

---

## F. Pemilihan tongkang

### OQ-15 — "Tongkang terakhir muat" dan pemakaiannya

- **Konteks**: Pesan yang hanya menyebut jetty saat ini masuk Review "TONGKANG_TIDAK_DISEBUT". Aturan melarang menganggap "terakhir di jetty" otomatis aktif.
- **Pertanyaan**:
  1. Bila tidak ada tongkang yang sedang muat di jetty itu, apakah sistem boleh **menyarankan** tongkang terakhir di layar Review? Reviewer tetap yang memilih.
  2. Apakah boleh ada pemilihan otomatis dalam kondisi tertentu?
- **Aturan**: BR-B-05.

---

## G. Nomor sandar dan hak akses

### OQ-16 — Penulisan bulan Januari–September dan nama BC di data master

- **Konteks**: Saat ini bulan ditulis 2 digit (`BBA-01-05`), dan kode `BC` dianggap ada di data perusahaan.
- **Pertanyaan**: Apakah ini benar?
- **Asal**: spec v2 §7 no. 4. **Aturan**: BR-N-05.

### OQ-17 — Akses Atasan/Manajemen

- **Konteks**: Aturan melarang membuat role baru tanpa analisis dan persetujuan. Peran Staff saat ini hanya bisa melihat, tetapi beberapa menu masih "Segera".
- **Pertanyaan**:
  1. Apakah atasan cukup diberi peran Staff?
  2. Data apa saja yang boleh dan **tidak boleh** dilihat atasan? Contoh: pesan asli grup, atau riwayat koreksi.
- **Aturan**: BR-A-05.

---

## H. Pertanyaan lama dari spec v2 §7 (tujuh keputusan terbuka)

| No spec v2 | Isi                                                                                                                                                                                                         | Status sekarang                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1          | Contoh DAR asli                                                                                                                                                                                             | Masih terbuka → OQ-12                                                                                                                                                       |
| 2          | SHIFT, DATE, Master Jetty                                                                                                                                                                                   | Masih terbuka → OQ-11                                                                                                                                                       |
| 3          | HCI & IDS satu atau dua kejadian tersimpan                                                                                                                                                                  | **Diputuskan 23-12-2026 (P4-4):** satu kejadian gabungan dengan satu waktu (kode `HCI_IDS`, tampilan "HCI & IDS"). Lihat BR-T-11. Letak di DAR tetap OQ-10                  |
| 4          | Penulisan bulan dan nama BC                                                                                                                                                                                 | Masih terbuka → OQ-16                                                                                                                                                       |
| 5          | Gunung wajib di setiap Continue                                                                                                                                                                             | Masih terbuka → OQ-08                                                                                                                                                       |
| 6          | Asumsi kecil (satu kejadian tunggal per aktivitas, hapus kejadian selain ARV/A/S, COMPLETED ↔ CANCELLED lewat buka kembali, koreksi ARV tidak mengubah nomor referensi, tidak ada ubah manual nomor sandar) | Masih terbuka. Mohon konfirmasi sekaligus                                                                                                                                   |
| 7          | Fitur yang belum dibangun                                                                                                                                                                                   | Sebagian sudah dibangun (pembacaan pesan, Review). Sisanya masuk gap analysis: pindah jetty dari layar, daftar ETA, hitung otomatis "data lengkap" (berkaitan dengan OQ-04) |

## I. Keputusan lain yang masih menunggu (dari laporan sebelumnya)

Bagian ini bukan aturan bisnis baru. Isinya dicatat di sini agar tidak hilang:

- Perbaikan UX prioritas P1 dari usability audit belum disetujui untuk dikerjakan.
- Pilihan bahasa tampilan: Indonesia penuh, atau campuran istilah Inggris operasional.
- G-03: alasan `RENCANA_BUKAN_KEJADIAN` pada satu jalur perangkat. Perbaikannya memerlukan migration.
- AUTH-01 s.d. AUTH-03 dan SEC-01 sebelum Production: pendaftaran publik, 11 pengaturan Supabase Auth, MFA Admin, CSP/dependency/CI.

## J. Keputusan pemilik yang sudah dicatat

| Tanggal    | Kode                     | Pertanyaan                                                                         | Keputusan pemilik produk                                                                                                                                                                                                                                                                                                                                                                                     | Aturan           |
| ---------- | ------------------------ | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| 23-12-2026 | P4-4                     | HCI & IDS satu atau dua kejadian (spec v2 no. 3)                                   | HCI dan IDS adalah **satu kejadian gabungan dengan satu timestamp**. Tampilan "HCI & IDS", kode `HCI_IDS`, satu baris dalam kronologi. Urutan A/S → HCI & IDS → COMM. Waktu otomatis = A/S + 5 menit. Tidak boleh dibuat sebagai dua kejadian, tidak boleh dihitung dua kali atau digandakan.                                                                                                                | BR-T-11          |
| 23-12-2026 | P4-4a                    | Koreksi A/S bila HCI & IDS / COMM sudah ada                                        | **Opsi C.** Saat A/S dikoreksi, HCI & IDS AUTO dihitung ulang menjadi A/S terbaru + 5 menit dan COMM AUTO menjadi A/S terbaru + 10 menit, untuk semua jalur koreksi. HCI & IDS atau COMM yang dicatat manual atau dibaca dari pesan tidak boleh diubah diam-diam: koreksi A/S ditolak sebagai konflik dan tidak ada perubahan sebagian; jalur pesan masuk Review. HCI & IDS hanya boleh dicatat sesudah A/S. | BR-T-12          |
| 24-12-2026 | P4-4a (final)            | Koreksi A/S, pembulatan waktu, laporan aktual vs AUTO                              | Koreksi A/S **diperbolehkan selama kronologi akhir sah**; tidak ditolak hanya karena ada kejadian manual/dari pesan (menggantikan tafsiran ketat 23-12-2026). A/S dibulatkan naik ke 5 menit, kejadian lain ke 5 menit terdekat (WITA). Laporan aktual HCI & IDS / COMM dari WhatsApp menggantikan AUTO pada baris yang sama, dengan audit.                                                                  | BR-T-12, BR-T-13 |
| 24-12-2026 | P4-4a (kunci konfirmasi) | Laporan WhatsApp eksplisit atas kejadian AUTO; konflik kronologi karena pembulatan | Laporan WhatsApp eksplisit HCI & IDS / COMM **mengunci** kejadian AUTO (menjadi aktual) juga pada jam yang sama; tidak dihitung ulang saat A/S dikoreksi; laporan bertentangan berikutnya ke Review. Konflik urutan karena pembulatan ditolak utuh dan masuk Review. Kesamaan jam saja bukan konfirmasi.                                                                                                     | BR-T-12, BR-T-14 |
| 24-12-2026 | Review pesan utuh        | Satu pesan berisi A/S dan HCI & IDS yang bertentangan setelah pembulatan           | **Seluruh pesan** masuk Review; tidak ada yang diterapkan sebagian; penyelesaian Review atomik, tanpa duplikat, dengan Audit Trail (BR-T-15). Pertanyaan terbuka: apakah pesan dengan beberapa laporan yang diragukan karena alasan **bukan kronologi** (misalnya nama tongkang tidak disebut) juga harus ditahan utuh? Saat ini: tidak, tetap per baris.                                                    |

Catatan: keputusan P4-4 tidak menjawab OQ-10 (letak HCI & IDS di DAR: REMARK saja, baris kepala, atau keduanya). OQ-10 tetap terbuka.
