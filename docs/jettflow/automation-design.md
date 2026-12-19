# JETTYFLOW — Rancangan sistem otomatis (penerimaan pesan → event → laporan)

Status (19-12-2026): **tahap 1–2 jalur tempel pesan sudah dibangun dan lulus uji di Preview**. Lihat
`message-intake.md` dan `bukti/2026-12-19-intake-preview.md`. Pembaca AI dibuat tetapi mati (menunggu
persetujuan biaya). WhatsApp, Bagikan Android, dan tombol keputusan di Review Queue belum dibangun, jadi sistem
**belum otomatis penuh** (lihat bagian 6 dan 8).

Tanggal audit: 19-12-2026, branch `dev` (`5e12c5c`).

## 1. Kondisi sistem sekarang (hasil audit)

### Yang sudah berjalan dan dipertahankan

| Bagian                   | Isi                                                                                                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aturan operasional (SQL) | `create_activity`, `add_activity_event`, `update_activity_event`, `delete_activity_event`, `set_activity_status`, `correct_activity`, `save_cargo`, `save_draft_survey`, `fill_activity_gaps`. Semuanya deterministik dan berjalan di database. |
| Nomor sandar             | Dibuat saat A/S pertama, per perusahaan dan bulan (WITA), dikunci dengan advisory lock. Tidak pernah memberi nomor yang sudah dipakai. Teruji di Preview (BBA-12-30).                                                                           |
| Waktu otomatis           | HCI & IDS = A/S + 5 menit, COMM = A/S + 10 menit (`source = 'AUTO'`). Teruji di Preview.                                                                                                                                                        |
| Stop / Continue Loading  | Stop wajib alasan; Continue wajib Gunung 1–99; siklus dihitung dari event tersimpan.                                                                                                                                                            |
| Event tunggal            | A/S, HCI & IDS, COMM, COMP, FINAL DRAFT, CSOF hanya satu per aktivitas; Cast Off disamakan dengan CSOF.                                                                                                                                         |
| Anti-duplikat dasar      | `activity_events` unik pada (aktivitas, jenis, waktu).                                                                                                                                                                                          |
| Jejak audit              | Trigger `audit_row` pada aktivitas, event, riwayat jetty, muatan, draft, rencana kedatangan, review, buyer.                                                                                                                                     |
| Daily Activity Report    | `src/lib/daily-report.ts` menyusun laporan hanya dari data tersimpan (format di `report-formats.md`).                                                                                                                                           |
| Keamanan                 | RLS di semua tabel; perubahan data hanya lewat fungsi yang memeriksa peran.                                                                                                                                                                     |

### Struktur yang sudah disiapkan untuk otomatisasi, tetapi belum dipakai

Tabel ini sudah ada sejak migration 0000 dan menjadi dasar rancangan, sehingga sistem **tidak dibangun
ulang**:

- `incoming_messages` — pesan asli: `channel` (`PASTE`/`WHATSAPP`), `raw_text`, `content_hash` unik,
  `whatsapp_message_id` unik, `processing_status` (`RECEIVED`, `PROCESSED`, `PENDING`, `NEEDS_REVIEW`,
  `FAILED`). Teks asli dilindungi trigger `protect_message_original` (tidak bisa diubah).
- `ai_extractions` — hasil baca AI per pesan (model + payload JSON).
- `review_tasks` — antrean konfirmasi: alasan, kandidat aktivitas, status, siapa yang memutuskan.
- `activity_message_links`, `activity_events.message_id`, `activity_events.source = 'AI'` — tautan
  bukti dari event ke pesan sumber.
- `activity_remarks`, `activity_temperatures`, `activity_cargo_data` — kolom `message_id` sudah ada.
- `planned_arrivals` (ETA) dan `pending_barge_data` (data yang datang sebelum aktivitasnya ada).

### Yang belum ada

1. Tidak ada jalur masuk pesan: tidak ada halaman tempel, tidak ada webhook.
2. Tidak ada kode server: seluruh aplikasi berjalan di browser. Worker Cloudflare hanya menyajikan
   halaman.
3. Tidak ada pembacaan AI dan tidak ada pencocok pesan → aktivitas.
4. Review Queue hanya berupa angka di lonceng; halamannya belum ada.
5. Semua fungsi aturan memakai `auth.uid()` dan peran pengguna. Proses otomatis belum punya identitas
   sistem untuk memanggilnya.
6. Laporan belum disimpan dan belum dibuat terjadwal; DATE, SHIFT, dan nama Master Jetty masih diisi
   tangan di panel laporan.

## 2. Bagian yang masih manual

| Langkah                                     | Sekarang                       | Target                                                                    |
| ------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------- |
| Membuat aktivitas saat ARV                  | Form "Aktivitas → Baru"        | Dari pesan ARV / laporan sandar                                           |
| Setiap event (A/S, Stop, Continue, COMP, …) | Tombol "Tambah Event"          | Dari pesan                                                                |
| Muatan (COB), draft, suhu Gunung, remark    | Tab "Muatan & Draft", "Remark" | Dari pesan                                                                |
| Pindah jetty                                | Belum ada                      | Dari pesan "shifting"                                                     |
| Menandai selesai                            | Tombol "Tandai selesai"        | Tetap keputusan Coordinator (keputusan tahap 1), kecuali Anda mengubahnya |
| DATE / SHIFT / Master Jetty di laporan      | Diisi di panel laporan         | Diturunkan dari aturan shift dan data pesan                               |
| Menyalin laporan                            | Tombol Salin                   | Laporan terbentuk otomatis per shift, tinggal disalin/dikirim             |
| Pesan yang tidak jelas                      | —                              | Antrean Review/Confirmation (satu ketukan: setujui/ubah/tolak)            |

## 3. Integrasi WhatsApp — apa yang resmi dan apa yang tidak

Diperiksa 19-12-2026 dari dokumentasi Meta for Developers (lihat sumber di bagian 10). Situs Meta tidak
bisa dibuka langsung dari lingkungan kerja ini; yang dipakai adalah kutipan halaman resmi dari mesin
pencari. Hal yang bertanda **(uji dulu)** harus dibuktikan pada nomor Anda sebelum diandalkan.

| Pertanyaan                                                | Jawaban                                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Chat pribadi (1:1) ke nomor bisnis bisa masuk otomatis?   | **Ya.** WhatsApp Cloud API mengirim setiap pesan masuk ke webhook (berisi ID pesan unik dan waktu).                                                                                                                                                                                                                                                                                                                |
| Nomor WhatsApp Business yang sekarang bisa dipertahankan? | **Mungkin, lewat "coexistence"** (aplikasi WhatsApp Business dan Cloud API pada nomor yang sama). Kelayakan diputuskan Meta per nomor **(uji dulu)**. Daftar negara di changelog Meta tidak menyebut Indonesia secara eksplisit **(uji dulu)**.                                                                                                                                                                    |
| Konsekuensi coexistence                                   | Perangkat tertaut (WhatsApp Web/Desktop) diputus saat pendaftaran; pesan sementara, sekali lihat, dan lokasi langsung tidak aktif untuk chat 1:1; daftar siaran dimatikan (yang lama hanya bisa dibaca); panggilan tidak lewat API. Pesan yang Anda kirim dari HP ikut tercatat ke sistem (`smb_message_echoes`). Riwayat lama hanya bisa disinkron dalam 24 jam pertama, dan rencana kita **tidak** mengimpornya. |
| Grup WhatsApp lama bisa dibaca secara resmi?              | **Tidak.** Pada coexistence, grup tetap ada di aplikasi tetapi **tidak disinkron** ke API, dan pesan grup tidak masuk webhook.                                                                                                                                                                                                                                                                                     |
| Groups API?                                               | Hanya untuk grup **yang dibuat lewat API**, maksimal **8 peserta**, wajib Official Business Account, masuk hanya lewat link undangan, dan **tidak tersedia untuk nomor aplikasi WhatsApp Business** (jadi tidak bisa digabung dengan coexistence).                                                                                                                                                                 |
| Nomor WhatsApp pribadi petugas?                           | **Tidak ada API resmi.**                                                                                                                                                                                                                                                                                                                                                                                           |
| Biaya                                                     | Pesan masuk tidak ditagih. Balasan: 1.000 pesan layanan gratis per nomor per bulan; mulai 1-10-2026 Meta menagih pesan layanan di atas kuota itu per pesan. Tarif Indonesia harus dicek di rate card Meta saat mendaftar. JETTYFLOW terutama **menerima**, jadi biaya WhatsApp diperkirakan kecil.                                                                                                                 |
| Kebijakan AI Meta (berlaku 15-01-2026)                    | Melarang chatbot AI serba-guna. Pembacaan pesan operasional untuk bisnis sendiri tidak termasuk, asalkan JETTYFLOW tidak dijadikan asisten obrolan umum.                                                                                                                                                                                                                                                           |
| Metode tidak resmi (WhatsApp Web scraping, Baileys, dll.) | **Tidak dipakai.** Berisiko nomor operasional diblokir.                                                                                                                                                                                                                                                                                                                                                            |

### Jalan resmi untuk pesan grup

Karena grup lama tidak bisa dibaca, pilihan yang sah:

1. **Teruskan (forward) ke nomor JETTYFLOW.** Pesan grup diteruskan ke nomor bisnis dalam chat 1:1.
   Pesan yang diteruskan masuk lewat webhook resmi. Jam kejadian biasanya tertulis di dalam teks
   ("07:50 Stop Loading"), jadi tetap bisa dibaca.
2. **Kirim langsung.** Pelapor (Master Jetty, surveyor) mengirim laporan yang sama ke nomor JETTYFLOW
   selain ke grup.
3. **Tombol "Bagikan" Android.** JETTYFLOW dipasang sebagai aplikasi di HP (PWA, fitur resmi Android
   dan Chrome). Di WhatsApp: tekan lama pesan → Bagikan → JETTYFLOW. Tidak memakai API WhatsApp sama
   sekali, sehingga berlaku juga untuk grup lama **(uji dulu: format teks yang dibagikan)**.
4. **Ekspor chat (fitur resmi WhatsApp).** "Ekspor chat" grup menghasilkan file teks berisi jam,
   pengirim, dan isi. File diunggah ke JETTYFLOW untuk diproses sekaligus, misalnya di akhir shift.
5. **Grup baru lewat Groups API** (≤ 8 peserta per grup) pada nomor khusus Cloud API. Cocok untuk grup
   kecil per jetty; butuh Official Business Account.

### Pilihan nomor (perlu keputusan Anda; tidak ada yang diubah sebelum disetujui)

| Pilihan                                    | Kelebihan                                                                  | Risiko / konsekuensi                                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **A. Nomor baru khusus JETTYFLOW** (saran) | Nomor harian tidak tersentuh sama sekali; chat pribadi tidak ikut terbaca. | Pelapor perlu menyimpan dan meneruskan ke nomor baru. Biaya SIM.                                                         |
| B. Nomor harian lewat coexistence          | Pelapor tidak perlu nomor baru.                                            | Perangkat tertaut diputus; beberapa fitur mati; chat pribadi ikut masuk (perlu filter relevansi); kelayakan belum pasti. |

Langkah pertama apa pun pilihannya: **nomor uji gratis dari Meta**, sehingga tidak ada nomor asli yang
disentuh selama pengembangan.

## 4. Arsitektur otomatis

```text
Sumber resmi                      Cloudflare Worker (server)                 Database Supabase
─────────────                     ──────────────────────────                 ─────────────────
WhatsApp Cloud API webhook ──┐    1. Terima + verifikasi tanda tangan
Bagikan dari Android (PWA) ──┼──▶ 2. Simpan pesan asli (idempoten) ──────▶ incoming_messages
Unggah ekspor chat ──────────┤    3. Antrekan untuk diproses
Tempel manual (cadangan) ────┘    4. AI membaca → JSON terstruktur ─────────▶ ai_extractions
                                  5. Mesin aturan (SQL, deterministik):
                                     cocokkan aktivitas, tentukan tanggal,
                                     cek duplikat, terapkan aturan ─────────▶ activity_events (+ bukti)
                                                                     └──────▶ review_tasks (jika ragu)
                                  6. Laporan per shift (terjadwal) ─────────▶ daily_reports (baru)
```

### 4.1 Penerimaan (Worker)

- Rute server di aplikasi TanStack Start yang sudah ada (tetap satu Worker `jettyflow-preview`):
  - `GET/POST /api/intake/whatsapp` — verifikasi webhook Meta (verify token) dan tanda tangan
    `X-Hub-Signature-256` (HMAC dengan app secret). Balas 200 secepatnya; pemrosesan berjalan di
    belakang.
  - `POST /api/intake/share` dan `POST /api/intake/export` — untuk pengguna yang sudah login (Bagikan
    Android, unggah ekspor chat, tempel).
- Kunci rahasia disimpan sebagai **Worker secrets**, tidak pernah di kode atau `.env`: app secret dan
  access token WhatsApp, kunci API AI, dan kredensial server Supabase.
- Filter relevansi sebelum menyimpan (sesuai rencana tahap 1): pesan yang jelas bukan urusan barging
  tidak disimpan. Ini penting bila memakai pilihan B (chat pribadi).

### 4.2 Penyimpanan bukti (idempoten)

- Satu baris `incoming_messages` per pesan. Pesan yang sama tidak tersimpan dua kali karena
  `whatsapp_message_id` dan `content_hash` unik. Webhook yang dikirim ulang oleh Meta tidak membuat
  duplikat.
- Tambahan kolom (migration usulan 0005): pengirim, nama chat/grup, waktu kirim asli, tanda
  "diteruskan", payload mentah, dan channel baru `SHARE` / `EXPORT`.

### 4.3 Antrean proses

- Cloudflare Queues (dengan percobaan ulang otomatis). Cron Trigger setiap menit mengambil ulang pesan
  yang macet di `RECEIVED`/`FAILED`.

### 4.4 AI hanya membaca

- Model: Claude Opus 5.5 (`claude-opus-5-5`) melalui SDK resmi `@anthropic-ai/sdk`, dengan structured
  outputs (`output_config.format`, skema JSON). Hasilnya selalu JSON yang valid sesuai skema.
- Satu pesan bisa berisi beberapa kejadian. Untuk setiap kejadian AI mengembalikan: nama BG dan TB,
  perusahaan, jetty, jenis kejadian (atau `UNKNOWN`), jam dan tanggal **apa adanya seperti tertulis**,
  alasan Stop, nomor Gunung, COB/draft/suhu/remark, tingkat keyakinan per kolom, dan **kutipan persis**
  dari pesan sebagai bukti.
- Pemeriksaan anti-mengarang (deterministik): setiap kutipan harus benar-benar ada di teks asli; nilai
  tanpa kutipan dibuang. AI tidak menghitung apa pun: tidak menghitung tanggal, nomor sandar, HCI,
  COMM, atau durasi.
- Prompt sistem yang tetap (daftar singkatan, contoh pesan asli) disimpan dalam cache prompt
  (`cache_control`), sehingga biaya per pesan rendah. Hasil mentah disimpan di `ai_extractions`.
- Perkiraan biaya: sekitar satu sen dolar per pesan atau kurang. Angka pasti diukur dengan pesan nyata
  sebelum dipakai. Pilihan model yang lebih murah adalah keputusan Anda setelah akurasinya diukur.

### 4.5 Mesin aturan (SQL, deterministik)

Fungsi baru `ingest_extraction(message_id, extraction)` di database, hanya bisa dipanggil oleh server:

1. **Kenali perusahaan dan jetty** dari kode, nama, dan alias (tabel alias baru).
2. **Tentukan tanggal & jam** dalam WITA dari teks; bila tanggal tidak ditulis, pakai tanggal pesan
   menurut aturan yang Anda tetapkan (misalnya jam yang lebih besar dari jam kirim berarti hari
   sebelumnya, perlu keputusan). Waktu di masa depan atau sebelum ARV → review.
3. **Cocokkan aktivitas** dengan aturan rencana tahap 1: BG sama + TB sama + aktif → cocok; BG sama
   tetapi TB beda, lebih dari satu kandidat, nama hanya mirip, atau aktivitas sudah selesai → review.
4. **Cegah dobel:** kejadian yang sama dengan jam yang sama → hanya ditautkan sebagai bukti tambahan.
   Event tunggal yang sudah ada dengan jam berbeda → review (tidak menimpa data yang sudah benar).
5. **Terapkan** lewat logika yang sama dengan tombol di aplikasi. Isi `add_activity_event` dan
   `create_activity` dipisah menjadi fungsi internal yang menerima "pelaku" (pengguna atau identitas
   sistem "JETTYFLOW Otomatis"). Fungsi publik tetap sama, sehingga nomor sandar, HCI/COMM, Stop/Continue,
   dan CSOF berperilaku persis seperti sekarang, dan semua tes database lama tetap berlaku.
6. **Catat bukti dan jejak:** `source = 'AI'`, `message_id`, kutipan di `source_text`, tautan
   `activity_message_links`, dan `audit_logs` dengan pelaku sistem.
7. Apa pun yang ragu → `review_tasks` berisi alasan dan kandidat. Pesan diberi status `NEEDS_REVIEW`.

### 4.6 Review / Confirmation

- Halaman antrean: pesan asli, hasil baca AI, usulan tindakan, dan kandidat aktivitas.
- Tombol: **Setujui**, **Ubah lalu setujui**, **Tautkan ke aktivitas lain**, **Tolak**. Setiap keputusan
  tercatat (siapa, kapan, alasan). Ini konfirmasi, bukan pengisian data.

### 4.7 Laporan otomatis

- Laporan tetap disusun oleh `daily-report.ts` dari event tersimpan.
- Tambahan: DATE dan SHIFT diturunkan dari jam shift (perlu keputusan jam shift), nama Master Jetty
  dari pesan atau jadwal, lalu laporan dibuat terjadwal di akhir shift (Cron Trigger) dan disimpan
  berversi di tabel baru `daily_reports`.
- Pengiriman laporan ke WhatsApp: hanya ke chat 1:1 (grup lama tidak bisa dikirimi lewat API), dan
  bisa dikenai biaya. Untuk awal: laporan tampil di aplikasi dan bisa disalin.

## 5. Komponen yang perlu dibangun

| No  | Komponen                                                                                                                           | Jenis                  |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| 1   | Migration usulan 0005: kolom tambahan pesan, tabel alias, identitas sistem, fungsi internal + `ingest_extraction`, `daily_reports` | SQL (Preview dulu)     |
| 2   | Kumpulan contoh pesan nyata (dianonimkan) + hasil yang diharapkan ("golden set")                                                   | Data uji               |
| 3   | Pembaca AI (skema, prompt, cek kutipan)                                                                                            | Kode server            |
| 4   | Rute penerimaan: tempel/Bagikan/ekspor, lalu webhook WhatsApp                                                                      | Kode server (Worker)   |
| 5   | Antrean + cron percobaan ulang                                                                                                     | Cloudflare Queues/Cron |
| 6   | Halaman Review/Confirmation                                                                                                        | Tampilan               |
| 7   | Pemasangan PWA + share target Android                                                                                              | Tampilan               |
| 8   | Pengimpor ekspor chat                                                                                                              | Kode server            |
| 9   | Laporan per shift terjadwal + riwayat laporan                                                                                      | Kode server + tampilan |
| 10  | Pengukuran akurasi (golden set) dan pemantauan pesan gagal                                                                         | Tes                    |

## 6. Urutan implementasi

| Tahap | Isi                                                                                    | Bukti selesai                                                                                           |
| ----- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 0     | Keputusan (bagian 7) dan 30–100 contoh pesan asli                                      | Golden set tersimpan di repo (tanpa data pribadi)                                                       |
| 1     | Migration 0005 + fungsi internal; tes database lokal; terapkan ke Preview              | Tes database lama dan baru lulus; perilaku tombol tidak berubah                                         |
| 2     | Pembaca AI + mesin aturan + rute tempel/Bagikan                                        | Pesan nyata di Preview → event tersimpan dengan bukti → laporan benar; akurasi diukur pada golden set   |
| 3     | Halaman Review/Confirmation                                                            | Pesan ragu masuk antrean dan bisa disetujui/ditolak, dengan jejak audit                                 |
| 4     | Webhook WhatsApp dengan **nomor uji Meta**                                             | Pesan WhatsApp sungguhan → event di Preview tanpa sentuhan tangan; webhook ganda tidak membuat duplikat |
| 5     | PWA + Bagikan Android + impor ekspor chat (jalur grup)                                 | Pesan grup lama masuk lewat Bagikan/ekspor dan tercatat                                                 |
| 6     | Laporan per shift otomatis                                                             | Laporan terbentuk sendiri di akhir shift dari data tersimpan                                            |
| 7     | Uji coba lapangan di Preview dengan nomor pilihan Anda (A atau B), setelah persetujuan | Satu shift penuh tercatat otomatis; hanya pesan ragu yang perlu dikonfirmasi                            |
| 8     | Produksi                                                                               | Hanya dengan persetujuan Anda (migration produksi, nomor asli, deploy)                                  |

Sistem baru disebut **otomatis** setelah tahap 4 lulus (pesan WhatsApp sungguhan → event → laporan,
tanpa input tangan), dan untuk pesan grup setelah tahap 5.

## 7. Keputusan yang dibutuhkan dari pemilik

1. Pilihan nomor: A (nomor baru, saran) atau B (coexistence nomor harian).
2. Akun yang perlu dibuat atas nama Anda: Meta Business + aplikasi developer (untuk WhatsApp), dan akun
   Anthropic Console (kunci API AI, berbayar per pemakaian).
3. 30–100 contoh pesan asli dari grup dan chat (boleh disamarkan), termasuk pesan yang membingungkan.
4. Aturan tanggal bila pesan hanya menulis jam (misalnya laporan pukul 00:30 untuk kejadian 23:50).
5. Jam SHIFT 1 dan 2, serta sumber nama Master Jetty.
6. Daftar alias: penulisan lain untuk perusahaan, jetty, dan nama tongkang yang sering dipakai.
7. Apakah "Tandai selesai" tetap manual, atau otomatis setelah event tertentu (misalnya CSOF).
8. Keputusan terbuka di `daily-activity-spec-v2.md` bagian 7 tetap berlaku dan tidak dikarang.

## 8. Cara membuktikan "sudah otomatis"

1. Tes unit pembaca AI dan mesin aturan dengan golden set; akurasi dilaporkan per jenis kejadian.
2. Tes database (PostgreSQL lokal) untuk `ingest_extraction`: duplikat, konflik, review, nomor sandar,
   HCI/COMM, Stop/Continue.
3. Uji ujung-ke-ujung di Preview: payload webhook bertanda tangan → event tersimpan → laporan.
4. Uji nyata: pesan dari HP ke nomor uji Meta → event muncul di aplikasi Preview tanpa diketik.

## 9. Batasan yang tetap berlaku

- Hanya branch `dev` dan database Preview. `main`, produksi, dan nomor WhatsApp asli tidak disentuh
  tanpa persetujuan.
- Tidak ada metode WhatsApp tidak resmi.
- Data yang sudah benar tidak ditimpa oleh pesan; konflik selalu ke review.
- Riwayat chat lama tidak diimpor otomatis.

## 10. Sumber (diperiksa 19-12-2026)

- Meta — Onboard WhatsApp Business app users (coexistence):
  https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/
- Meta — `smb_message_echoes` webhook:
  https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/smb_message_echoes/
- Meta — WhatsApp changelog: https://developers.facebook.com/documentation/business-messaging/whatsapp/changelog
- Meta — Groups API: https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/
- Meta — Pricing: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/
- Meta — Non-template message pricing updates:
  https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages.md
- Kebijakan chatbot AI (berlaku 15-01-2026), laporan TechCrunch:
  https://techcrunch.com/2025/10/18/whatssapp-changes-its-terms-to-bar-general-purpose-chatbots-from-its-platform/
