# JETTYFLOW — Preview Product Usability Audit

Tanggal: 20-12-2026 (WITA). Kode yang diaudit: `dev @ ac66fb6` (sesudah merge dan migration 0008 di Preview).
Sifat dokumen: **audit saja**. Tidak ada kode, migration, data Preview/Production, Supabase Auth, atau mode Android yang diubah.

Penanda yang dipakai:

- **[KODE]**: fakta dari membaca kode di `ac66fb6`.
- **[UJI]**: hasil yang benar-benar diamati saat menjalankan aplikasi (screenshot di `docs/ui-screenshots/usability/`).
- **[REKOMENDASI]**: usulan saya; belum dikerjakan.

## Cara pengujian

| Bagian                                           | Di mana                                                                                                                 | Catatan                                                                                                                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Halaman publik (login), offline, header keamanan | Preview asli                                                                                                            | Hanya membuka halaman (GET); tidak login, tidak menulis data                                                                                                |
| Semua halaman setelah login, per peran           | Salinan lokal: kode `ac66fb6` + database PostgreSQL sementara dengan migration 0000–0008, PostgREST lokal               | Pemilik tidak membagikan akun uji, dan membuat akun/data di Preview butuh persetujuan. Semua permintaan ke Supabase/Preview diblokir di uji ini (0 terjadi) |
| Data uji                                         | 3 tongkang `[UJI]`, 10 pesan `[UJI]` lewat jalur pemrosesan asli, 1 pesan dari HP uji (REVIEW_ONLY), 1 keputusan Review | Semua bertanda `[UJI]`; database lokal dihapus setelah selesai                                                                                              |
| Peran                                            | Admin, Coordinator, Activity Creator, Staff, akun tanpa peran                                                           | Login disimulasikan dengan token lokal; hak akses tetap diperiksa oleh database (RLS) yang sama                                                             |
| Ukuran layar                                     | Pixel 7 (412 × 915) dan desktop 1440 px                                                                                 | Belum diuji di HP Android fisik                                                                                                                             |

Keterbatasan: tidak ada pengguna sungguhan yang ikut. Penilaian "membingungkan" di bawah berasal dari pemeriksaan ahli (heuristik), bukan pengamatan pengguna. Rencana uji dengan pengguna ada di bagian 10.

## 1. Executive summary

JETTYFLOW di Preview sudah **berfungsi sebagai alat pencatat dan pemeriksa per tongkang**. Ini sudah diuji:

- pesan ditempel → kejadian tercatat (HCI/IDS dan Commenced Loading otomatis);
- pesan yang meragukan masuk Review dengan alasan berbahasa Indonesia;
- Coordinator memutuskan dengan Setujui/Ubah/Tolak dan alasan wajib;
- tiap tongkang punya linimasa dengan kutipan pesan sumber, dan laporan siap salin ke WhatsApp.

Pengguna awam dan atasan masih akan kesulitan di lima hal:

1. **Belum ada laporan harian gabungan.** Daily Activity Report hanya ada per tongkang (tab Laporan). Menu "Daily Activity Report" masih "Segera". Atasan harus membuka tongkang satu per satu.
2. **Angka dan status saling bertentangan.**
   - Tongkang yang sudah CSOF tetap berstatus "Aktif" dan ikut dihitung "Tongkang aktif", padahal Jetty 2 tampil "Kosong".
   - Semua tongkang selalu berlabel "Belum lengkap", karena tidak ada satu pun jalur di aplikasi yang mengubahnya menjadi "Lengkap". Label ini ikut menaikkan angka "Perlu perhatian".
3. **Pesan masuk sulit ditelusuri.**
   - Daftar hanya menampilkan baris pertama (misalnya "[UJI] JETTY 1"), tanpa pencarian dan tanpa halaman detail.
   - Dari tongkang tidak bisa membuka pesan aslinya.
4. **Risiko kualitas data:**
   - kotak "Pesan uji" di halaman Pesan Masuk **tercentang sejak awal**;
   - tombol "Setujui" tetap muncul untuk pesan yang tidak berisi kejadian.
5. **Bahasa dan menu campur aduk.**
   - Menu berbahasa Inggris, judul halaman berbahasa Indonesia ("Review Center" vs "Review Queue", "Barge Activities" vs "Aktivitas").
   - 6 dari 14 menu Admin berlabel "Segera".
   - Halaman About menyebut Daily Activity Report dan Jejak audit seolah sudah tersedia penuh.

Tidak ada temuan yang menunjukkan kebocoran hak akses. Staff dan Activity Creator hanya melihat yang memang boleh, dan halaman yang dibuka lewat alamat langsung menampilkan pesan "hanya dapat melihat".

## 2. Fitur yang sudah benar-benar berjalan

| Fitur                                      | Bukti                                                                                                                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login, lupa kata sandi, halaman dilindungi | [UJI] Preview: `/auth` tampil; `/dashboard` tanpa login dialihkan ke `/auth`; tanpa error JS (`mobile-preview-auth.jpg`)                                             |
| Akun tanpa peran                           | [UJI] Pesan jelas "Akun Anda belum memiliki peran … Minta Administrator …" (`mobile-baru-dashboard.jpg`)                                                             |
| Menu sesuai peran                          | [UJI] Admin 14 item; Staff 8 item tanpa Pesan Masuk/Review/Perangkat (`mobile-admin-menu.jpg`, `mobile-staff-menu.jpg`)                                              |
| Dashboard dari event tersimpan             | [UJI] Status Jetty 1/2, per perusahaan, event terbaru, Perlu perhatian, Kesehatan sistem; angka cocok dengan isi database uji (`mobile-admin-dashboard.jpg`)         |
| Tempel pesan → event                       | [UJI] 7 pesan valid → ARV, A/S, HCI & IDS, COMM, Stop + alasan, Continue + Gunung, COMP, Final Draft, CSOF tercatat                                                  |
| Review otomatis untuk pesan meragukan      | [UJI] ETA, pertanyaan, obrolan tanpa kejadian, pesan HP REVIEW_ONLY → Review dengan alasan berbahasa Indonesia (`mobile-coordinator-review.jpg`)                     |
| Keputusan Review                           | [UJI] Setujui / Ubah / Tolak; Ubah dan Tolak wajib alasan; riwayat "Sudah diputuskan" mencantumkan nama dan alasan                                                   |
| Daftar aktivitas: cari dan filter          | [UJI] Cari "TB 12" → 1 hasil; "hujan" → 1 hasil; filter Perusahaan/Jetty/Status tersedia (`mobile-admin-activities.jpg`)                                             |
| Linimasa per tongkang                      | [UJI] Urut waktu WITA, label "Dari pesan masuk" + kutipan, "Dihitung otomatis dari A/S", "Belum dilanjutkan" untuk Stop terbuka (`mobile-admin-activities_BG11.jpg`) |
| Laporan per tongkang untuk WhatsApp        | [UJI] Tab Laporan menyusun teks ARV…CSOF + remark + tombol "Salin untuk WhatsApp" (`mobile-admin-activities_BG12-report.jpg`)                                        |
| Staff hanya-lihat                          | [UJI] Detail aktivitas tanpa tombol ubah/hapus (`mobile-staff-activities_BG11.jpg`); Pesan Masuk: "Peran Anda hanya dapat melihat" (`mobile-staff-intake.jpg`)       |
| Perangkat Penerima (uji)                   | [UJI] Daftar HP uji, grup `[UJI]` yang diizinkan, mode bayangan, cabut akses (`mobile-admin-devices.jpg`)                                                            |
| Galat server pada daftar                   | [UJI] Server mati → pesan galat muncul ±8 detik di Aktivitas, Pesan Masuk, Review (`mobile-staff-activities-server-down.jpg`)                                        |
| Halaman offline                            | [UJI] Preview: service worker terpasang; tanpa internet muncul halaman "Tidak ada koneksi internet" (`mobile-preview-offline.jpg`)                                   |

## 3. Fitur yang tersedia tetapi belum lengkap

| Fitur                             | Yang ada                                                                    | Yang kurang                                                                                                                                              |
| --------------------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daily Activity Report             | [KODE] Per tongkang, di tab Laporan, format teks WhatsApp                   | Laporan harian semua tongkang, per jetty/perusahaan, ringkasan downtime, ekspor PDF/Excel. Menu "Daily Activity Report" masih "Segera"                   |
| Pesan Masuk                       | [KODE] Tempel pesan, tombol "Tempel pesan dari WhatsApp", 20 pesan terakhir | Detail pesan, pencarian, filter status, tautan ke tongkang/Review, lebih dari 20 pesan                                                                   |
| Jejak audit                       | [KODE] Tab "Riwayat" per tongkang; riwayat keputusan Review (30 terakhir)   | Halaman Audit Trail lintas data ("Segera")                                                                                                               |
| Penerimaan otomatis dari WhatsApp | [KODE] Share target PWA; aplikasi penerima Android (uji, REVIEW_ONLY)       | Belum ada pesan yang masuk tanpa tindakan manusia: WhatsApp tidak punya "Bagikan" untuk teks (komentar di kode), dan HP penerima belum diuji di HP fisik |
| Status data tongkang              | [KODE] Label "Lengkap / Belum lengkap"                                      | Tidak ada jalur yang mengubah ke "Lengkap" (lihat UX-03)                                                                                                 |
| Penutupan tongkang                | [KODE] Tombol "Tandai selesai"                                              | CSOF tidak mengubah status (lihat UX-02)                                                                                                                 |
| Data master                       | [KODE] Halaman Perusahaan dan Jetty                                         | Pengelolaan pengguna/peran belum ada di aplikasi                                                                                                         |
| Pemantauan                        | [UJI] Dashboard dengan tombol Muat ulang                                    | Tidak memperbarui sendiri ("Cara pembaruan: Manual"); Dashboard butuh ±40 detik untuk menampilkan galat (G-02)                                           |

## 4. Fitur yang belum tersedia

[KODE] Menu berlabel "Segera" dan tidak ada halamannya: **Live Operations, Rencana Kedatangan, Daily Activity Report, Audit Trail, Users & Permissions, Settings**.
Tabel `planned_arrivals` sudah ada di database, tetapi belum ada tampilannya.

Belum ada juga:

- peran khusus Manajemen/atasan (atasan saat ini hanya bisa memakai peran Staff);
- ekspor laporan PDF/Excel;
- notifikasi selain angka di ikon lonceng;
- pembaruan otomatis atau real-time;
- halaman detail pesan;
- pencarian pesan.

## 5. Temuan UX berdasarkan tingkat dampak

### Dampak tinggi

**UX-01 — Tidak ada laporan harian gabungan.**

- [KODE] Laporan dibuat per tongkang (`report-panel.tsx`). Menu DAR nonaktif.
- [UJI] Untuk tahu apa yang terjadi hari ini, atasan harus membuka 3 tongkang satu per satu dan menyalin 3 teks.
- Dampak: tujuan "tidak membaca WhatsApp satu per satu" baru tercapai per tongkang, belum per hari.

**UX-02 — Tongkang yang sudah CSOF tetap "Aktif".**

- [UJI] `UJI BG 12` sudah CSOF 17:00, tetapi berlabel "Aktif" di daftar dan detail.
- [UJI] Dashboard: "Tongkang aktif 3", "BC Aktif 2", padahal Status Jetty 2 "Kosong".
- [KODE] Status hanya berubah lewat tombol "Tandai selesai".
- Pengguna melihat angka yang saling bertentangan di satu layar. Apakah CSOF seharusnya otomatis menutup aktivitas adalah **keputusan aturan bisnis**; saya tidak mengasumsikannya.

**UX-03 — "Belum lengkap" tidak pernah hilang.**

- [KODE] `data_status` bawaan `INCOMPLETE`. Tidak ada fungsi database atau kode aplikasi yang mengubahnya ke `COMPLETE`.
- [UJI] Ketiga tongkang "Belum lengkap", termasuk yang tab Laporannya menyatakan "Laporan siap dikirim — Linimasa lengkap dari ARV sampai CSOF".
- "Perlu perhatian 6" = 3 Review + 3 "belum lengkap" yang tidak bisa diselesaikan siapa pun.
- Tidak ada penjelasan apa yang kurang.

**UX-04 — "Pesan uji" tercentang sejak awal.**

- [KODE] `useState(true)` untuk `isTest` di `intake-page.tsx`.
- [UJI] Kotak tercentang saat halaman dibuka (`mobile-admin-intake.jpg`).
- Pesan operasional asli yang ditempel akan bertanda UJI kecuali pengguna ingat menghapus centangnya. Ini wajar selama tahap uji, tetapi berbahaya saat dipakai sungguhan.

**UX-05 — Pesan Masuk tidak bisa ditelusuri.**

- [UJI] Setiap baris hanya menampilkan baris pertama pesan (misalnya "[UJI] JETTY 1", "[UJI] JETTY 2 BBA"), sehingga nama tongkang tidak terlihat.
- [KODE] Daftar diurutkan menurut waktu diterima, tetapi yang ditampilkan waktu dikirim. [UJI] Urutannya tampak acak: 18:39, 16:00, 14:05, 17:30, 15:02…
- [KODE] Batas 20 pesan; tidak ada pencarian, filter, atau halaman detail.
- [KODE] Tabel tautan pesan–tongkang (`activity_message_links`) tidak dipakai di tampilan. Dari linimasa tongkang hanya terlihat "Dari pesan masuk" + kutipan; pesan utuh tidak bisa dibuka.
- [UJI] Setelah Coordinator menolak sebuah Review, pesan sumbernya berlabel "Selesai diproses" tetapi masih tertulis "1 perlu review".

**UX-06 — Tombol "Setujui" pada item yang tidak bisa disetujui.**

- [UJI] Kartu "Kejadian tidak dikenali" (obrolan tanpa kejadian) menampilkan Setujui sebagai tombol utama. Dialognya meminta memilih tongkang (`mobile-coordinator-review-setujui-tanpa-kejadian.jpg`).
- [UJI] Database menolak dengan `EVENT_TYPE_INVALID`. [KODE] Kode itu tidak ada di daftar terjemahan pesan galat (`REVIEW_ERRORS`).
- [UJI] Pada kartu ETA, "Setujui" juga tombol hijau utama, padahal alasannya "Rencana/perkiraan, bukan kejadian aktual".

### Dampak sedang

**UX-07 — Istilah dan bahasa tidak konsisten.**

- [UJI] Menu dan judul halaman tidak sama:
  - "Barge Activities" → "Aktivitas";
  - "Incoming Messages" → "Pesan Masuk";
  - "Review Center" → "Review Queue";
  - label grup menu (Overview, Operational Data, Automation & Validation…) dalam bahasa Inggris.
- [UJI] Dashboard memakai kode mentah: "COMM UJI BG 12", "CSOF", "ARV". Halaman detail memakai label lengkap ("Commenced Loading (COMM)").

**UX-08 — Menu penuh "Segera" dan klaim About berlebihan.**

- [UJI] 6 dari 14 item menu Admin dan 3 dari 8 item menu Staff tidak bisa dibuka.
- [UJI] Halaman About menulis "Daily Activity Report — Laporan disusun otomatis …" dan "Jejak audit — Setiap perubahan … tercatat" sebagai modul. Keduanya baru tersedia per tongkang.

**UX-09 — Tidak ada panduan awal.**

- [UJI] Halaman login tidak menjelaskan apa JETTYFLOW. Dashboard tidak memberi tahu langkah pertama.
- Penjelasan asal data (tempel, Bagikan, HP penerima) hanya ada di About dan di Pesan Masuk.
- Staff tidak mendapat penjelasan bahwa datanya berasal dari pesan grup.

**UX-10 — Format tanggal dan jam di formulir bergantung pada pengaturan HP.**

- [UJI] Di browser uji, input tanggal/jam tampil "12/20/2026" dan "02:30 PM" (dialog Ubah, Pesan Masuk). Standar JETTYFLOW adalah DD-MM-YYYY dan 24 jam.
- Perlu dicek di HP Android dengan bahasa Indonesia dan bahasa Inggris.

**UX-11 — Halaman Perangkat menawarkan aksi yang pasti ditolak.**

- [UJI] Pilihan "Otomatis" dan tombol "Ganti ke otomatis" tetap tampil, walaupun mode otomatis dikunci. Ada teks penjelasannya, tetapi tombolnya tetap bisa ditekan.

**UX-12 — Halaman offline salah konteks.**

- [UJI] Tanpa internet, membuka `/dashboard` menampilkan "Pesan yang dibagikan belum terkirim … bagikan ulang pesannya". Teks ini hanya cocok untuk alur Bagikan.
- Di dalam aplikasi tidak ada penanda sedang offline.

**UX-13 — Pemantauan tidak memperbarui sendiri.**

- [UJI] Dashboard: "Cara pembaruan: Manual (Muat ulang)". Pekerja yang memantau Jetty harus menekan Muat ulang.
- G-02: saat server mati, Dashboard baru menampilkan galat setelah ±40 detik; halaman lain ±8 detik.

**UX-14 — Tombol utama di detail tongkang adalah input manual.**

- [UJI] "Tambah Event" adalah tombol hijau yang menempel di bawah layar (`mobile-admin-activities_BG11.jpg`).
- Arah produk adalah pencatatan otomatis dari pesan. Input manual tetap perlu sebagai cadangan, tetapi saat ini paling menonjol.

**UX-15 — Belum ada pengalaman khusus atasan.**

- [KODE] Peran yang ada: admin, coordinator, activity_creator, staff. Atasan memakai Staff.
- Staff tetap melihat menu Perusahaan/Jetty, dan bisa membuka Pesan Masuk serta Review lewat alamat langsung (hanya-lihat).
- Belum ada ringkasan per periode, ekspor, atau grafik downtime.

### Dampak rendah

- **UX-16:** judul halaman di header hanya "Detail", tanpa nama tongkang. Pada uji ini avatar menampilkan "[" karena nama akun uji diawali "[UJI]" (efek data uji, tetapi nama berawalan simbol akan tampil sama).
- **UX-17:** pada tangkapan desktop satu halaman penuh, latar sidebar berhenti di tengah halaman. Kemungkinan hanya efek cara screenshot (sidebar menempel saat digulir); perlu dicek manual.
- **UX-18:** Review menampilkan "masuk 18:39" (waktu masuk sistem), bukan waktu pesan dikirim. Untuk pesan yang ditempel terlambat, ini bisa membingungkan.

## 6. Masalah yang membingungkan pengguna awam

| Yang dilihat pengguna                              | Pertanyaan yang muncul                                 | Temuan       |
| -------------------------------------------------- | ------------------------------------------------------ | ------------ |
| "Tongkang aktif 3" tetapi Jetty 2 "Kosong"         | "Tongkang ketiga di mana?"                             | UX-02        |
| "Belum lengkap" di semua tongkang                  | "Apa yang kurang? Siapa yang harus melengkapi?"        | UX-03        |
| "Perlu perhatian 6", padahal hanya 3 Review        | "Tiga lagi apa?"                                       | UX-03        |
| Kotak "Pesan uji" sudah tercentang                 | "Laporan saya dianggap percobaan?"                     | UX-04        |
| "[UJI] JETTY 1" berulang di Pesan terakhir         | "Pesan yang mana untuk tongkang yang mana?"            | UX-05        |
| "Selesai diproses · 1 perlu review"                | "Selesai atau masih perlu review?"                     | UX-05        |
| "Setujui" untuk "Kejadian tidak dikenali"          | "Apa yang saya setujui?"                               | UX-06        |
| "Review Center" di menu, "Review Queue" di halaman | "Ini halaman yang sama?"                               | UX-07        |
| "COMM", "CSOF", "A/S", "HCI & IDS"                 | Paham bagi pekerja lapangan, belum tentu bagi atasan   | UX-07        |
| Menu "Daily Activity Report — Segera"              | "Laporan harian di mana?" (padahal ada di tab Laporan) | UX-01, UX-08 |
| Halaman offline bicara soal "pesan yang dibagikan" | "Saya tidak membagikan apa-apa"                        | UX-12        |

## 7. Rekomendasi perbaikan [REKOMENDASI]

| Temuan | Usulan                                                                                                                                                                                                                     | Perlu migration?  | Perlu keputusan pemilik?           |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ---------------------------------- |
| UX-01  | Halaman Daily Activity Report per tanggal: semua tongkang per jetty/perusahaan, ringkasan Stop/downtime, salin WhatsApp; ekspor menyusul                                                                                   | Tidak (baca saja) | Format laporan yang dipakai atasan |
| UX-02  | Opsi A: CSOF otomatis menutup aktivitas. Opsi B: tampilkan "Sudah CSOF — menunggu ditutup" dan jangan hitung sebagai "aktif di jetty"                                                                                      | A: ya; B: tidak   | **Ya** (aturan bisnis)             |
| UX-03  | Tetapkan definisi "lengkap" (mis. ARV…CSOF + draft + COB), tampilkan apa yang kurang; sementara keluarkan dari "Perlu perhatian"                                                                                           | Mungkin           | **Ya** (definisi)                  |
| UX-04  | Default "Pesan uji" mati, atau tampilkan pita "MODE UJI" yang jelas selama tahap uji                                                                                                                                       | Tidak             | Ya (kapan mode uji berakhir)       |
| UX-05  | Halaman detail pesan (teks utuh, hasil per baris, alasan, tautan ke tongkang/Review); baris daftar menampilkan nama tongkang; urutan sesuai waktu yang ditampilkan; cari dan filter; tautan "Lihat pesan asli" di linimasa | Tidak             | Tidak                              |
| UX-06  | Untuk item tanpa jenis kejadian, sembunyikan Setujui (hanya Ubah/Tolak); untuk ETA/rencana, jadikan Tolak tombol utama dan beri peringatan; terjemahkan `EVENT_TYPE_INVALID`                                               | Tidak             | Tidak                              |
| UX-07  | Satu bahasa untuk menu dan judul (usul: Indonesia, istilah operasional tetap: ARV, A/S, CSOF); seragamkan "Review"                                                                                                         | Tidak             | **Ya** (pilihan bahasa)            |
| UX-08  | Sembunyikan menu "Segera" dari Staff; About menyebut status sebenarnya ("per tongkang; laporan harian menyusul")                                                                                                           | Tidak             | Tidak                              |
| UX-09  | Kartu "Cara kerja JETTYFLOW" di Dashboard untuk pengguna baru (asal data → Review → laporan), bisa ditutup                                                                                                                 | Tidak             | Tidak                              |
| UX-10  | Ganti input tanggal/jam bawaan browser dengan input teks DD-MM-YYYY dan JJ:MM 24 jam (helper WITA yang sudah ada)                                                                                                          | Tidak             | Tidak                              |
| UX-11  | Sembunyikan atau nonaktifkan pilihan Otomatis selama kunci aktif                                                                                                                                                           | Tidak             | Tidak                              |
| UX-12  | Halaman offline umum ("Anda sedang offline; data terakhir tidak bisa dimuat") dan penanda offline di header                                                                                                                | Tidak             | Tidak                              |
| UX-13  | Muat ulang otomatis berkala (mis. 60 detik) saat halaman terbuka; perbaiki G-02                                                                                                                                            | Tidak             | Interval                           |
| UX-14  | "Tambah Event" jadi tombol sekunder dengan label "Catat manual"                                                                                                                                                            | Tidak             | Tidak                              |
| UX-15  | Peran Manajemen (hanya-lihat ringkasan + laporan) atau tampilan ringkas untuk Staff                                                                                                                                        | Peran baru: ya    | **Ya**                             |

## 8. Prioritas pengerjaan

| Prioritas                                  | Isi                                                                                     | Alasan                                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **P1 — sebelum uji dengan pengguna nyata** | UX-04, UX-06, UX-05, UX-07, UX-08 (bagian teks), UX-12                                  | Mencegah data salah tanda, keputusan Review yang keliru, dan kebingungan dasar; tanpa migration |
| **P1 — butuh keputusan dulu**              | UX-02, UX-03                                                                            | Angka di Dashboard saling bertentangan; perlu aturan bisnis dari pemilik                        |
| **P2 — nilai terbesar untuk atasan**       | UX-01 (Daily Activity Report harian), UX-13 + G-02, UX-09, UX-10                        | Inti tujuan "tidak membaca WhatsApp satu per satu"                                              |
| **P3**                                     | UX-11, UX-14, UX-15, UX-16–UX-18, Live Operations, Audit Trail, Users, Settings, ekspor | Setelah alur inti stabil                                                                        |

## 9. Bukti

Screenshot (data `[UJI]`, layar Pixel 7 kecuali disebut lain) di `docs/ui-screenshots/usability/`:

| File                                                        | Menunjukkan                                                                                                 |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `mobile-preview-auth.jpg`                                   | Login Preview asli (UX-09, tombol Daftar terbuka = AUTH-01)                                                 |
| `mobile-admin-dashboard.jpg`, `desktop-admin-dashboard.jpg` | Dashboard; "Tongkang aktif 3" vs Jetty 2 "Kosong" (UX-02), "Perlu perhatian 6" (UX-03), kode "COMM" (UX-07) |
| `mobile-admin-menu.jpg`, `mobile-staff-menu.jpg`            | Menu per peran; 6/14 dan 3/8 "Segera" (UX-08); bahasa campur (UX-07)                                        |
| `mobile-admin-activities.jpg`                               | `UJI BG 12` "Aktif" dengan event terakhir CSOF (UX-02)                                                      |
| `mobile-admin-activities_BG11.jpg`                          | Linimasa + kutipan pesan; "Belum lengkap" (UX-03); "Tambah Event" menonjol (UX-14)                          |
| `mobile-admin-activities_BG12-report.jpg`                   | "Laporan siap dikirim" + "Belum lengkap" bersamaan (UX-03); tanggal "12/20/2026" (UX-10)                    |
| `mobile-admin-intake.jpg`                                   | "Pesan uji" tercentang (UX-04); daftar baris pertama dan urutan (UX-05)                                     |
| `mobile-staff-intake.jpg`                                   | Staff hanya-lihat; "Selesai diproses · 1 perlu review" (UX-05)                                              |
| `mobile-coordinator-review.jpg`                             | Kartu Review dan alasan; Setujui di semua kartu (UX-06)                                                     |
| `mobile-coordinator-review-ubah-dialog.jpg`                 | Dialog Ubah; jam "02:30 PM" (UX-10)                                                                         |
| `mobile-coordinator-review-setujui-tanpa-kejadian.jpg`      | Setujui untuk "Kejadian tidak dikenali" (UX-06)                                                             |
| `mobile-creator-review.jpg`                                 | Activity Creator: Review hanya-lihat                                                                        |
| `mobile-admin-devices.jpg`                                  | "Ganti ke otomatis" saat terkunci (UX-11)                                                                   |
| `mobile-admin-about.jpg`                                    | Klaim modul DAR dan Jejak audit (UX-08)                                                                     |
| `mobile-baru-dashboard.jpg`                                 | Akun tanpa peran                                                                                            |
| `mobile-preview-offline.jpg`                                | Halaman offline Preview asli (UX-12)                                                                        |
| `mobile-staff-activities-server-down.jpg`                   | Galat saat server mati (±8 detik)                                                                           |

Hasil uji tambahan:

- Pencarian aktivitas: "TB 12" → 1, "hujan" → 1.
- Setujui pada item tanpa kejadian: database menolak `EVENT_TYPE_INVALID`. Diuji di database lokal dalam transaksi yang dibatalkan.
- Permintaan ke Supabase/Preview yang diblokir selama uji lokal: 0.

## 10. Rencana pengujian dengan pengguna sebenarnya

**Prasyarat** (masing-masing butuh persetujuan pemilik):

- akun uji per peran di Preview (perubahan Supabase Auth/data);
- data `[UJI]` di Preview, atau sesi uji memakai salinan lokal;
- perbaikan P1 sudah selesai, supaya yang diuji bukan masalah yang sudah diketahui.

**Peserta:** minimal 2 orang per peran: Staff/pekerja lapangan, Activity Creator, Coordinator, Admin, atasan/manajemen. Mereka memakai HP Android masing-masing lewat browser, tidak di HP WhatsApp operasional.

**Cara:**

- sesi 30–40 menit per orang;
- peserta diminta berpikir keras (menyuarakan yang dipikirkan);
- pengamat mencatat tanpa membantu;
- semua pesan uji ditandai `[UJI]`.

| Peran            | Tugas                                                                                              | Ukuran berhasil                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Staff            | "Tongkang apa yang sedang di Jetty 1, dan apakah loading berhenti? Sejak jam berapa?"              | Jawaban benar < 1 menit tanpa bantuan                           |
| Staff            | "Tongkang mana yang sudah selesai hari ini?"                                                       | Jawaban benar; catat bila bingung oleh status "Aktif"           |
| Activity Creator | "Masukkan laporan WhatsApp ini" (3 pesan `[UJI]`, satu berisi ETA)                                 | Semua masuk; peserta paham kenapa ETA tidak tercatat            |
| Activity Creator | "Cari pesan yang Anda masukkan tadi dan tongkang yang terbentuk"                                   | Ditemukan < 2 menit                                             |
| Coordinator      | "Putuskan semua item di Review" (ETA, pertanyaan, pesan HP, pesan tanpa kejadian)                  | Keputusan benar; tidak ada ETA yang disetujui sebagai ARV       |
| Coordinator      | "Koreksi jam Stop Loading yang salah tulis"                                                        | Selesai dengan alasan terisi                                    |
| Admin            | "Daftarkan HP uji dan izinkan satu grup `[UJI]`"                                                   | Selesai tanpa membuka mode otomatis                             |
| Atasan           | "Laporkan aktivitas hari ini untuk BC: berapa tongkang, berapa yang selesai, berapa lama berhenti" | Saat ini diperkirakan **gagal** (UX-01); catat cara yang dicoba |

**Yang dicatat:**

- tingkat berhasil;
- waktu per tugas;
- jumlah salah klik;
- skor kemudahan 1–7 per tugas;
- istilah yang ditanyakan;
- kutipan langsung peserta.

**Keluaran:** daftar masalah dengan frekuensi (berapa peserta mengalaminya), dibandingkan dengan temuan UX-01–UX-18 di dokumen ini.

## Batasan audit ini

- Tidak ada pengguna sungguhan; semua penilaian kebingungan bersifat dugaan ahli.
- Halaman setelah login diuji pada salinan lokal dengan kode dan migration yang sama dengan Preview, bukan pada Preview itu sendiri.
- Belum diuji di HP Android fisik (ukuran huruf sistem, keyboard, input tanggal bawaan, mode gelap).
- Tidak diuji: alur Bagikan dari aplikasi lain, reset kata sandi lewat email, pendaftaran akun (tidak boleh membuat akun di Preview tanpa persetujuan).
