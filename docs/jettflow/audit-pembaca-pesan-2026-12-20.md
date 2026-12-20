# Audit mesin pembaca pesan (rules-v1) — 20-12-2026

Cakupan: `src/lib/intake/rules-reader.ts` (pembaca aturan), `apply_message_extraction` (migration usulan
`0005`, dengan `0006`–`0007`), dan `src/lib/daily-report.ts`.

Yang **tidak** diubah dalam audit ini: kode program, database Preview, produksi, integrasi WhatsApp, Android
Notification Listener. Pembaca AI tetap mati.

## Data uji

- **Tidak ada contoh pesan asli di repository.** `docs/jettflow/contoh-pesan/` masih kosong, jadi
  ketepatan pada pesan nyata **belum bisa diukur**.
- Yang dipakai:
  - **"spek"** (14 cek): kalimat yang ditulis pemilik di dokumen spesifikasi
    (`jettyflow-final-working-version.md`, `rencana-tahap-1.md`, `daily-activity-spec-v2.md`). Contohnya
    "Stop loading due to heavy rain", "07:50 Stop Loading Barge Shifting", "Along side", dan laporan sandar
    singkat. Jam ditambahkan bila tidak ada.
  - **"sintetis"** (76 cek): pesan uji buatan, ditandai `[UJI]`, dengan nama `UJI BG` / `UJI TB`. Ini
    **bukan** laporan asli. Gunanya menguji kemampuan tertentu: bahasa campuran, salah ketik, ETA, kalimat
    negatif, banyak kejadian, dan konteks.

## Cara uji

1. **Pembaca saja:** 90 cek, setiap cek dibandingkan dengan hasil yang seharusnya.
   - **BENAR**: tercatat dengan benar.
   - **TERLEWAT**: tidak dikenali, sehingga masuk Review. Aman, tapi tidak otomatis.
   - **SALAH**: tercatat yakin dengan jenis, jam, atau makna yang keliru. Berbahaya.
   - **SALAH-DETAIL**: jenis dan jam benar, tetapi tanggal, perusahaan, jetty, tongkang, atau Gunung keliru
     atau kosong.
2. **Jalur penuh di database PostgreSQL lokal sekali pakai:**
   - migration 0000–0007, data perusahaan BBA/BC, Jetty 1/2, dan angka awal nomor sandar;
   - 22 pesan dengan jam kirim masing-masing → `submit_incoming_message` → rules-v1 →
     `apply_message_extraction`;
   - lalu Daily Activity Report disusun dari event tersimpan.

## Hasil pembaca (90 cek)

| Hasil                   | Jumlah |
| ----------------------- | ------ |
| BENAR                   | 54     |
| TERLEWAT (masuk Review) | 17     |
| SALAH (tercatat keliru) | 17     |
| SALAH-DETAIL            | 9      |

### Dikenali dengan benar

- **Kejadian (Inggris):**
  - Arrival at Jetty, Arrival At Jetty Area
  - Alongside, A/S, All fast
  - HCI & IDS, HCI/IDS
  - Commenced Loading, COMM
  - Stop Loading
  - Continue Loading (dengan dan tanpa Gunung ke N)
  - Completed Loading, COMP
  - Final Draft
  - CSOF, Cast Off, Casted Off
- **Kejadian (Indonesia):** tiba, sudah sandar, mulai muat, berhenti muat karena …, stop muat …, lanjut muat
  gunung N, selesai muat.
- **Keenam contoh Stop Loading dari spesifikasi**, termasuk alasannya: heavy rain, crew overshift, barge
  shifting, material out of stock, foggy weather, conveyor problem.
- **Bentuk pesan:**
  - huruf besar dan kecil, `07.30`, "07:30 WITA", "Pkl 07.30";
  - tanda `*` WhatsApp;
  - kepala salinan WhatsApp (`[19/12/26 10.05] Nama:` dan `19/12/26, 10.05 - Nama:`).
- **Konteks:**
  - BG/TB di baris sendiri atau satu baris ("BG … TB …");
  - perusahaan dari baris "BBA", "Buyer:", "DAILY ACTIVITY BC", atau nomor sandar "BBA-12-22";
  - "JETTY 1";
  - tanggal `dd-mm-yyyy` dan `dd/mm/yyyy`;
  - pesan yang melewati tengah malam dengan dua tanggal.
- **Banyak kejadian** (satu per baris) dan **banyak tongkang** dalam satu pesan.
- **Baris berjam tanpa kejadian yang dikenali, dan baris berisi dua jenis kejadian**, masuk Review. Tidak
  ditebak.

### SALAH: tercatat otomatis padahal keliru (berbahaya)

| Kode    | Pesan uji                                                                                                                             | Terbaca               | Seharusnya                                       |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------ |
| N02–N05 | "ETA arrival 18:00", "Estimated arrival 18:00", "Perkiraan tiba jam 18:00", "ETA tiba 20-12-2026 06:00"                               | ARV                   | bukan kejadian (rencana kedatangan)              |
| N06–N10 | "Rencana sandar 15:00", "Akan sandar jam 15:00", "Next alongside 15:00", "Estimasi selesai muat 18:00", "ETC completed loading 18:00" | A/S / COMP            | bukan kejadian                                   |
| N11–N13 | "Belum sandar 09:00, antri", "Tunggu sandar 09:00", "09:00 belum tiba"                                                                | A/S / ARV             | bukan kejadian                                   |
| N14     | "Arrival at anchorage 05:00"                                                                                                          | ARV                   | bukan tiba di jetty                              |
| I09     | "14:00 Lepas sandar"                                                                                                                  | A/S                   | lepas sandar (kemungkinan CSOF, perlu keputusan) |
| U01     | "Final Draft : FWD 4.50 / MD 4.60 / AFT 4.70"                                                                                         | FINAL DRAFT **04:50** | angka draft, bukan jam                           |
| W01–W02 | "Alongside jam 7.30 malam", "7:30 PM Alongside"                                                                                       | A/S **07:30**         | 19:30 (atau Review)                              |

Catatan: "ETA 18:00" saja **tidak** tercatat (masuk Review). Masalah muncul saat kalimat ETA mengandung kata
"arrival" atau "tiba".

### SALAH-DETAIL: kejadian benar, keterangan keliru

| Kode | Pesan uji                                                | Masalah                                                                                       |
| ---- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| C06  | tanggal `19.12.2026`                                     | Tanggal tidak dikenali dan malah dibaca sebagai **jam 19:12**, yang masuk Review              |
| C07  | `Sabtu, 19 Desember 2026`                                | Tanggal nama bulan tidak dikenali                                                             |
| C08  | `19-12-26`                                               | Tahun dua angka tidak dikenali                                                                |
| C03  | `Jetty 1 BBA`                                            | Perusahaan tidak terbaca bila satu baris dengan jetty                                         |
| C04  | `J2 - BC`                                                | Jetty dan perusahaan tidak terbaca                                                            |
| C05  | `Jetty II`, `Perusahaan: bba`, `Tongkang …`, `Tugboat …` | Jetty angka Romawi, label Tongkang/Tugboat tidak dikenali                                     |
| M04  | baris `HUJAN` di atas laporan                            | Kata kapital 2–5 huruf ("HUJAN", "MALAM", "SIANG") dianggap kode perusahaan dan menimpa "BBA" |
| T07  | `Continue Loading Gn 3`                                  | Singkatan Gunung "Gn" tidak dikenali                                                          |
| F03  | `Koreksi: BG UJI BG 01 A/S 08:35 bukan 08:30`            | Tongkang tidak terbaca karena baris diawali "Koreksi:"                                        |

Ada satu kasus lain yang dinilai BENAR di tingkat pembaca, tetapi tetap berisiko. Pada "Kemarin 23:10 Stop
loading", kata "kemarin" diabaikan dan tanggal memakai tanggal kirim. Jam 23:10 lebih lambat dari jam kirim
pagi, jadi masuk Review. Tetapi bila jamnya lebih awal dari jam kirim, tanggalnya akan **salah tanpa
peringatan**. Hal yang sama berlaku untuk C06–C08.

### TERLEWAT: tidak dikenali, masuk Review (aman, tidak otomatis)

- "07:30 **Along side**". Penulisan ini dipakai di contoh laporan sandar pada `rencana-tahap-1.md`.
- "IDS" saja, "Start Loading", "Lepas tali", "Muat lagi", "0730".
- Salah ketik: Alongsite, Alongsde, Commance, Compleate, Loding, Arival, Cast of, C/O.
- Dua kejadian dalam satu baris ("07:30 alongside, 07:35 HCI"): seluruh baris ke Review.

## Hasil jalur penuh di database (22 pesan)

| Pesan                                                         | Hasil                                                                                                                                                                                                                                      | Benar?                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------ |
| ARV lengkap (BBA, Jetty 1, TB, BG)                            | aktivitas dibuat                                                                                                                                                                                                                           | ✅                       |
| Laporan sandar singkat (A/S, HCI & IDS, COMM)                 | A/S tercatat, nomor sandar **BBA-12-28**, HCI dan COMM dikenali sebagai duplikat dari aturan otomatis                                                                                                                                      | ✅                       |
| Stop/Continue tanpa tanggal (memakai waktu kirim)             | tercatat                                                                                                                                                                                                                                   | ✅                       |
| Stop 23:45, lalu Continue 00:15 lewat tengah malam            | tercatat di tanggal yang benar                                                                                                                                                                                                             | ✅                       |
| Pesan yang sama dikirim dua kali                              | tidak dibaca ulang                                                                                                                                                                                                                         | ✅                       |
| Laporan sandar dikirim ulang dengan satu baris baru           | baris lama: duplikat ✅. Baris baru "23:45 Stop Loading Barge Shifting": **Review KONFLIK**, padahal sama dengan Stop yang tersimpan ("barge shifting", beda huruf besar)                                                                  | ⚠️                       |
| Continue tanpa Gunung                                         | Review `GUNUNG_TIDAK_ADA`                                                                                                                                                                                                                  | ✅ (aturan yang berlaku) |
| Lanjutan tanpa nama tongkang                                  | Review `TONGKANG_TIDAK_DISEBUT`, 3 kandidat                                                                                                                                                                                                | ✅                       |
| Salah ketik "Stop Loding"                                     | Review                                                                                                                                                                                                                                     | ✅                       |
| "23:58 HCI" dikirim 00:40 tanpa tanggal                       | Review `TANGGAL_TIDAK_PASTI` (tidak ditebak)                                                                                                                                                                                               | ✅                       |
| COMP, Final Draft, Cast Off                                   | tercatat                                                                                                                                                                                                                                   | ✅                       |
| **"Belum sandar 09:00, antri"** (tongkang aktif belum sandar) | **A/S tercatat**, nomor sandar **BC-12-04 terpakai**, HCI & IDS dan COMM otomatis dibuat                                                                                                                                                   | ❌ kritis                |
| **"ETA tiba 19-12-2026 18:00"**                               | **aktivitas baru dengan ARV 18:00**. Penjaga "waktu di masa depan" hanya membandingkan dengan jam sekarang, bukan jam pesan dikirim. Pesan ETA yang tertunda, ditempel terlambat, atau antre di HP penerima akan menjadi kedatangan palsu. | ❌ kritis                |
| ARV "UJI BG 031" dan "UJI BG31" saat "UJI BG 31" aktif        | **dua aktivitas baru (duplikat)**                                                                                                                                                                                                          | ❌ kritis                |
| ARV tanpa jetty                                               | aktivitas dibuat **tanpa jetty** (form mewajibkan jetty)                                                                                                                                                                                   | ⚠️                       |
| ARV dengan nama lengkap "PT. BERAU BARA ABADI"                | Review `PERUSAHAAN_TIDAK_DISEBUT`                                                                                                                                                                                                          | ✅ aman, tapi terlewat   |

**Bisa ditelusuri ke sumber:**

- Semua 16 event dari pesan menyimpan `message_id` dan kutipan baris sumbernya, dan kutipan itu ditemukan
  di pesan aslinya (16/16).
- HCI & IDS dan COMM otomatis (`AUTO`) diturunkan dari A/S, jadi tidak punya `message_id` sendiri. Bila
  pesan berikutnya mengonfirmasinya, pesan itu ditautkan ke aktivitas, bukan ke event.
- Keenam tugas Review menyimpan pesan, nomor baris, dan kutipannya (6/6).

**Daily Activity Report:**

- Disusun dari event tersimpan saja. Kejadian yang masih di Review tidak ikut.
- Urutan kronologis benar walaupun data event diacak, termasuk pergantian hari:
  - Sabtu: 08:35 HCI & IDS, 11:15 Stop, 12:00 Continue Gunung ke 2, 23:45 Stop;
  - Minggu: 00:15 Continue Gunung ke 3.
- Baris ARV/A/S/COMM/COMP/FINAL DRAFT/CSOF sesuai event.
- Catatan: baris Remark disusun ulang menjadi "Stop Loading heavy rain", sehingga kata "due to" dan huruf
  besar asli hilang. Template menyebut Remark memakai kata-kata asli pesan.

## Temuan, diurutkan dari yang paling berbahaya

| #   | Temuan                                                                                                                                   | Dampak                                                                                  | Perbaikan yang diusulkan                                                                                          | Perlu                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| K1  | ETA, estimasi, rencana ("ETA", "estimated", "perkiraan", "rencana", "akan", "next", "ETC") dibaca sebagai kejadian                       | Kedatangan atau sandar palsu                                                            | Kata penanda rencana membuat baris "tidak yakin", lalu Review                                                     | kode pembaca                  |
| K2  | Kalimat negatif ("belum", "tunggu", "antri", "standby") dibaca sebagai kejadian                                                          | A/S palsu dan nomor sandar terbuang (A/S tidak bisa dihapus, nomor tidak dipakai ulang) | Sama dengan K1                                                                                                    | kode pembaca                  |
| K3  | Waktu kejadian lebih lambat dari jam pesan dikirim tetap diterima bila tanggal tertulis                                                  | Pesan ETA yang terlambat diproses menjadi ARV                                           | Aturan database: waktu kejadian lebih dari 5 menit setelah pesan dikirim selalu ke Review                         | migration baru (0008)         |
| K4  | Nama tongkang hampir sama ("BG31", "BG 031") membuat aktivitas baru saat ARV                                                             | Aktivitas ganda                                                                         | Aturan database: nama yang sama setelah spasi, tanda baca, dan angka nol di depan diabaikan → Review "nama mirip" | migration 0008                |
| K5  | Angka draft dibaca sebagai jam pada baris Final Draft                                                                                    | FINAL DRAFT jam salah                                                                   | Abaikan angka di baris yang memuat FWD/MD/AFT                                                                     | kode pembaca                  |
| K6  | "malam", "PM", "sore" diabaikan                                                                                                          | Jam salah 12 jam                                                                        | Baris dengan kata itu dibuat "tidak yakin" (Review), atau dikonversi bila Anda setuju                             | kode pembaca + keputusan      |
| K7  | Tanggal tidak dikenali (`19.12.2026`, "19 Desember 2026", `19-12-26`, "kemarin") jatuh ke tanggal kirim                                  | Tanggal salah tanpa peringatan                                                          | Kenali format itu. Bila ada yang mirip tanggal tapi tidak terbaca, seluruh pesan "tidak yakin"                    | kode pembaca                  |
| K8  | "Lepas sandar" dibaca A/S; "Arrival at anchorage" dibaca ARV                                                                             | Jenis kejadian salah (umumnya tertahan Review karena konflik, tetapi tidak selalu)      | Tidak pernah yakin; artinya diputuskan Anda                                                                       | kode pembaca + keputusan      |
| S1  | Perusahaan hanya dari baris tertentu; kata kapital lain dianggap perusahaan                                                              | Masuk Review tanpa perlu                                                                | Hanya kode perusahaan yang dikenal (BBA, BC); kenali "Jetty 1 BBA", huruf kecil, nama lengkap                     | kode pembaca                  |
| S2  | Jetty "J2", "Jetty II", "Dermaga 2" tidak dikenali; ARV tanpa jetty tetap dibuat                                                         | Aktivitas tanpa jetty                                                                   | Kenali bentuk itu; ARV tanpa jetty → Review                                                                       | kode pembaca + migration 0008 |
| S3  | Stop yang sama dengan alasan beda huruf besar dianggap konflik                                                                           | Review tanpa perlu                                                                      | Bandingkan alasan tanpa membedakan huruf besar/tanda baca                                                         | migration 0008                |
| S4  | Label "Tongkang"/"Tugboat", baris "Koreksi:", "Gn 3" tidak dikenali                                                                      | Review tanpa perlu                                                                      | Tambah ke daftar                                                                                                  | kode pembaca                  |
| R1  | Salah ketik dan penulisan lain (Along side, Alongsite, Arival, Commance, Compleate, Loding, Cast of, C/O, IDS, Start loading, Muat lagi) | Masuk Review (aman)                                                                     | Daftar padanan tetap yang Anda setujui, tanpa tebakan "mirip"                                                     | kode pembaca + keputusan      |
| R2  | Dua kejadian dalam satu baris                                                                                                            | Masuk Review                                                                            | Pecah baris di setiap jam                                                                                         | kode pembaca                  |
| R3  | Remark tidak memakai kata asli ("due to" hilang)                                                                                         | Tampilan laporan                                                                        | Sesuai keputusan Anda                                                                                             | kode laporan + keputusan      |

## Saran urutan perbaikan

1. **Pengaman dulu** (K1, K2, K5, K6, K7, K8): hanya di pembaca, tanpa migration. Setelah ini, kesalahan
   kritis di atas berubah menjadi "masuk Review".
2. **Aturan database** (K3, K4, S2, S3) dalam satu migration usulan `0008`, diuji di database lokal, lalu
   diterapkan ke Preview **setelah Anda setujui**.
3. **Menambah pengenalan** (S1, S4, R1, R2) setelah daftar padanan disetujui.
4. **Rangkaian 90 cek ini** dijadikan tes otomatis permanen, sehingga setiap perbaikan terukur dan tidak
   merusak yang sudah benar.
5. **Contoh pesan asli** dimasukkan ke `contoh-pesan/` dan dijadikan tes ketepatan.

## Keputusan yang dibutuhkan dari pemilik

1. "Lepas sandar" / "lepas tali": sama dengan CSOF (Cast Off)?
2. Daftar padanan salah ketik dan singkatan (lihat R1): disetujui?
3. "7.30 malam" / "7:30 PM": dikonversi ke 19:30, atau selalu ke Review?
4. Pesan malam tanpa tanggal yang dikirim lewat tengah malam: tetap Review (sekarang), atau ada aturan tetap?
5. Continue Loading tanpa Gunung: tetap Review (aturan sekarang, keputusan terbuka #5)?
6. "Arrival at anchorage / Muara": diabaikan, atau dicatat sebagai rencana kedatangan (ETA)?
7. Remark: "Stop Loading due to heavy rain" (kata asli) atau "Stop Loading heavy rain" (sekarang)?
8. Contoh pesan asli dari grup operasional (boleh disamarkan) untuk mengukur ketepatan sesungguhnya.
