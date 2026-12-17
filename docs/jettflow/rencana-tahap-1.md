# Rencana JettyFlow — Tahap 1: Fondasi + Tempel Pesan

## Tujuan tahap ini

Operator bisa masuk ke JettyFlow, mengelola Buyer dan Jetty, lalu menempelkan pesan WhatsApp. AI membaca pesan tersebut, dan sistem menyimpan ETA, membuat aktivitas saat Arrival valid, mencatat event ke aktivitas yang tepat, atau mengirim pesan ke Review Queue bila tidak aman diproses otomatis.

Penerimaan pesan WhatsApp otomatis dan Daily Report dikerjakan pada tahap berikutnya, di atas struktur yang sama.

## Yang dibangun

### 1. Masuk dan hak akses
- Masuk dengan email dan kata sandi, termasuk lupa kata sandi.
- Empat peran: Administrator, Coordinator, Activity Creator, Staff Operasional.
- Administrator mengelola pengguna dan perannya. Pengguna pertama yang mendaftar menjadi Administrator.
- Hanya pembuat aktivitas dan Coordinator yang boleh mengedit aktivitas; Staff hanya melihat.

### 2. Data Master
- Buyer: nama lengkap untuk judul laporan (contoh PT. BERAU BARA ABADI) dan kode (contoh BBA), aktif/nonaktif.
- Jetty: nomor, nama (contoh JETTY 1 — DWI TUNGGAL JETTY), dan kode (contoh J2), aktif/nonaktif.
- Hanya Administrator yang dapat mengubah.

### 3. Aktivitas Barging
- Daftar aktivitas dengan pencarian dan filter Buyer, Jetty, status, dan kelengkapan data.
- Halaman detail: identitas (BG, TB, Buyer, nomor nominasi, kode urutan sandar, kode referensi internal), linimasa event, riwayat jetty, pesan sumber, dan riwayat perubahan.
- Status operasional (ACTIVE, COMPLETED, CANCELLED) terpisah dari kelengkapan data (INCOMPLETE, COMPLETE).
- Nomor nominasi dibuat otomatis per Buyer dan bulan Arrival, aman saat dibuat bersamaan.
- Kode urutan sandar disimpan persis seperti di laporan dan tidak pernah dipakai sebagai nomor nominasi.
- Kode referensi internal berformat JF-BBA-J2-20261216-0024.
- Perpindahan jetty menambah riwayat lokasi, bukan membuat aktivitas baru.
- Aktivitas juga dapat dibuat dan diedit manual, sehingga sistem tetap berguna tanpa AI.

### 4. Tempel pesan + pembacaan AI
- Halaman "Pesan Masuk": tempel teks pesan, pilih sumbernya (grup jetty, operator, Master Loading, surveyor, lainnya), lalu kirim.
- AI menentukan apakah pesan relevan dengan barging. Pesan tidak relevan tidak disimpan.
- AI mengekstrak BG, TB, Buyer, Jetty, kode urutan sandar, jenis event, tanggal dan waktu kejadian, estimasi tiba, COB, draft FWD/MD/AFT, temperature per gunung, shift, dan baris remark berwaktu (contoh "03:00 HCI & IDS"). Nilai yang tidak ada di pesan dibiarkan kosong.
- Teks asli pesan disimpan utuh dan tidak dapat diubah. Angka COB dan draft disimpan persis seperti tertulis (5.051,552 maupun 4,900.418), tanpa diubah formatnya.
- Satu pesan boleh berisi banyak event. Laporan sandar singkat (JETTY 2, Barge BBA-12-22, tanggal, baris berwaktu, TB, BG) dibaca sebagai Arrival, Along side, remark HCI & IDS, dan COMM untuk satu tongkang; baris yang sudah pernah tercatat tidak digandakan saat laporan dikirim ulang dengan tambahan baru.
- Laporan Daily Activity lengkap yang ditempel juga dapat dibaca: semua event, remark, temperature, dan draft di dalamnya dicatat ke satu aktivitas.
- Pesan yang sama ditempel dua kali tidak membuat data ganda.

### 5. Aturan pencocokan (dijalankan sistem, bukan AI)
- ETA disimpan sebagai Rencana Kedatangan, tidak membuat aktivitas.
- Arrival valid tanpa aktivitas yang cocok: aktivitas dibuat, nomor nominasi dialokasikan, ETA yang cocok ditandai MATCHED.
- Satu kandidat cocok tanpa konflik: dihubungkan otomatis.
- BG sama tetapi TB berbeda, lebih dari satu kandidat, Buyer tidak dikenal, atau nama hanya mirip (PRIMA SAKTI 08 vs 17): masuk Review Queue.
- Event non-Arrival tanpa aktivitas: disimpan sebagai data tertunda.
- Pesan untuk aktivitas yang sudah selesai: masuk Review Queue, tidak membuat aktivitas baru.

### 6. Rencana Kedatangan (ETA)
- Daftar ETA dengan status WAITING, MATCHED, EXPIRED, CANCELLED, NEEDS_REVIEW dan riwayat perubahannya.

### 7. Review Queue
- Daftar pesan yang perlu diperiksa beserta alasannya.
- Tindakan: pilih aktivitas yang benar, koreksi hasil ekstraksi, konfirmasi, tolak, atau tandai belum dapat dihubungkan.

### 8. Audit Log dan Dashboard
- Setiap perubahan manual dan otomatis tercatat: siapa, kapan, nilai lama dan baru.
- Dashboard: aktivitas aktif per Jetty, ETA yang ditunggu, jumlah tugas review, dan pesan terbaru.

## Keputusan sementara (dapat diubah)

- Aktivitas ditandai COMPLETED secara manual oleh Coordinator; COMP dan Cast Off tidak menyelesaikan aktivitas otomatis.
- Masa berlaku ETA: 48 jam, dapat diubah di Pengaturan.
- Urutan sandar tidak dihitung ulang oleh sistem; hanya dicatat dari laporan.
- BG yang datang kembali setelah aktivitas sebelumnya selesai: masuk Review Queue.
- Seluruh waktu ditampilkan dalam WITA; antarmuka berbahasa Indonesia.

## Tidak termasuk tahap ini

- Penerimaan pesan otomatis dari nomor WhatsApp Business (lihat "Tahap berikutnya: WhatsApp").
- Gambar dan dokumen terlampir.
- Daily Report bertahap, versi laporan, dan tombol Salin (lihat "Tahap berikutnya: Daily Report"). Data yang dibutuhkan laporan sudah dicatat sejak tahap ini.

## Tahap berikutnya: WhatsApp dengan nomor harian

Nomor yang dipakai adalah nomor WhatsApp Business harian Anda, sehingga percakapan pribadi ikut melewati jalur yang sama. Tahap ini disiapkan sebagai berikut:

- Nomor tetap dapat dipakai di ponsel seperti biasa setelah dihubungkan ke JettyFlow.
- Filter relevansi dari tahap 1 dijalankan sebelum penyimpanan: pesan yang bukan barging dibuang dan tidak pernah masuk data operasional.
- Pesan yang belum jelas relevansinya ditahan sementara dan dihapus otomatis bila tetap tidak relevan.
- Riwayat chat lama tidak diimpor, agar percakapan pribadi lama tidak ikut terbaca.
- Pesan grup tidak dapat dibaca langsung; laporan grup dan Final Draft diteruskan ke nomor tersebut, sesuai PRD 7.3.
- Kelayakan nomor untuk dihubungkan diuji lebih dulu sebelum tahap ini dimulai.

## Tahap berikutnya: Daily Report

Format mengikuti contoh yang Anda kirim, satu laporan per tongkang:

```text
DAILY ACTIVITY  <NAMA BUYER>
--------------------------------------------
BARGE <kode urutan sandar>
JETTY <nomor>
COB : <nilai> MT
-------------------------------------
DATE : <tanggal>
SHIFT : <1 (SIANG) / 2 (MALAM)>
-------------------------------------
TB : <nama TB>
BG : <nama BG>
-------------------------------------
*-ARV : jj:mm / dd-mm-yyyy*
*-A/S : ...*
*-COMM : ...*
*-COMP : ...*
*-FINAL DRAFT : ...*
*-CSOF : ...*

*=====REMARK=====*
<hari, tanggal>
<jj:mm keterangan, urut waktu>

TEMPERATURE :
Gunung 1 : ...
DRAFT
FWD : ...
MD : ...
AFT : ...

*=====MASTER JETTY=====*
*(PT. SEN)*
<nama>
```

- Bagian yang datanya belum ada dibiarkan kosong; draft yang kosong ditulis "-".
- Baris remark memakai kata-kata asli dari pesan, hanya diurutkan menurut waktu.
- Tanda bintang WhatsApp (teks tebal) ikut tersalin.

Selain laporan lengkap, tersedia juga laporan sandar singkat untuk disalin selama proses berjalan:

```text
*JETTY <nomor>*
*Barge <kode urutan sandar>,*
*dd-mm-yyyy*
jj:mm <keterangan>
TB <nama TB>
BG <nama BG>
```

## Hal dari contoh yang perlu Anda konfirmasi

- Pada laporan BBA-12-22, ARV tertulis 16:35 / 15-12-2026, tetapi remark mencatat "22:55 Arrival At Jetty Area". Laporan sandar yang Anda kirim menulis 16:35. Selisih seperti ini akan masuk Review Queue, bukan dipilih sistem.
- Format angka berbeda antar laporan (5.051,552 dan 4,900.418; 3.750 dan 3,480). Sistem menyalinnya apa adanya.
- Contoh menunjukkan BBA-12-19 dan BBA-12-23 di Jetty 1, BBA-12-22 di Jetty 2. Apakah nomor urut dihitung per Jetty atau bersama untuk semua Jetty perlu Anda pastikan; sampai itu jelas, sistem hanya mencatat kode dari laporan.
- CSOF pada contoh sama waktunya dengan Cast Off. Keduanya tetap dicatat sebagai event terpisah sampai Anda memastikan artinya sama.
- Nama di bawah MASTER JETTY (HERYANSYAH, RAHMAN DJ, TARMIDI) dianggap nama petugas shift yang diisi per laporan.

## Urutan pengerjaan

1. Aktifkan Lovable Cloud, masuk, peran, dan kerangka halaman.
2. Data Master Buyer dan Jetty.
3. Aktivitas, event, riwayat jetty, nomor nominasi, audit log.
4. Tempel pesan, pembacaan AI, dan aturan pencocokan.
5. Rencana Kedatangan, Review Queue, Dashboard.
6. Uji skenario PRD: Test 1, 2, 3, 5, 6, 9, 10, 11.

## Detail teknis

- Backend: Lovable Cloud (PostgreSQL) dengan RLS pada semua tabel; peran di tabel `user_roles` terpisah dengan fungsi `has_role`.
- Tabel: `profiles`, `user_roles`, `buyers`, `jetties`, `incoming_messages`, `ai_extractions`, `planned_arrivals`, `planned_arrival_history`, `pending_barge_data`, `activities`, `activity_events`, `activity_jetty_history`, `activity_cargo_data`, `activity_draft_surveys`, `activity_temperatures`, `activity_remarks`, `activity_message_links`, `review_tasks`, `nomination_sequences`, `audit_logs`, `app_settings`.
- `incoming_messages` memakai kunci unik: hash isi + sumber untuk pesan tempel, dan kolom `whatsapp_message_id` unik yang disiapkan untuk tahap WhatsApp.
- Nomor nominasi dialokasikan lewat fungsi database atomik pada `nomination_sequences` (Buyer + tahun + bulan), dalam transaksi yang sama dengan pembuatan aktivitas.
- Pembacaan AI lewat Lovable AI Gateway dari fungsi server dengan keluaran terstruktur; pencocokan dan validasi adalah kode deterministik dengan pengujian per aturan.
- Pencocokan BG/TB memakai perbandingan nama yang dinormalkan secara persis, tanpa pencocokan kemiripan.
- Waktu kejadian dan waktu diterima disimpan terpisah sebagai `timestamptz`; tampilan memakai Asia/Makassar.
- Pemrosesan pesan idempotent dan dapat diulang; kegagalan AI menandai pesan sebagai gagal diproses, bukan tersimpan.
