# Mesin penerimaan pesan JETTYFLOW (Tahap 1–2)

Status 19-12-2026: **jalur tempel pesan berjalan di Preview** dan sudah diuji dari pesan masuk sampai event
tersimpan dan laporan terbentuk (bukti: `bukti/2026-12-19-intake-preview.md`). Sistem **belum otomatis
penuh**: pesan masih harus ditempel atau dibagikan. Penerimaan langsung dari WhatsApp (tahap 4) belum aktif.
Pembaca AI sudah dibuat tetapi **mati** sampai biayanya disetujui.

## Alur

```
saluran (tempel sekarang; Bagikan Android / WhatsApp nanti)
  → InboundMessage                               src/lib/intake/types.ts
  → runIntake()                                  src/lib/intake/pipeline.ts
      1. submit_incoming_message   simpan pesan asli (dikunci), tolak duplikat
      2. reader.read()             rules-v1 sekarang; AI hanya untuk yang tidak terbaca (mati)
      3. apply_message_extraction  aturan database memutuskan:
           tercatat  → create_activity / add_activity_event (aturan 0004 yang sama dengan tombol)
           duplikat  → tidak dicatat lagi, pesan ditautkan sebagai bukti tambahan
           ragu      → review_tasks (Review Queue), data tersimpan tidak diubah
  → Activity Timeline dan Daily Activity Report membaca event yang tersimpan
```

Pembaca (aturan atau AI) hanya **menyalin** yang tertulis: jenis kejadian, jam, tanggal, tongkang, perusahaan,
jetty, nomor sandar, alasan, Gunung, dan kutipan bukti. Semua perhitungan (nomor sandar, HCI & IDS +5 menit,
COMM +10 menit, siklus Stop/Continue, CSOF) dilakukan aturan database yang sudah ada.

## Pengaman agar tidak mengarang

Semua di `apply_message_extraction` (migration usulan `0005`), diuji di `db-tests/dbtest_intake.sql`:

- Kutipan bukti harus ada persis di pesan. Tongkang, TB, perusahaan, nomor sandar, alasan, dan Gunung juga
  harus tertulis di pesan. Kalau tidak, masuk review.
- Hanya keyakinan `high` yang dicatat otomatis.
- Tanggal tidak pernah ditebak. Kalau pesan hanya menulis jam, dipakai tanggal kirim pesan, dan hanya bila
  jamnya tidak lebih dari waktu kirim. Kalau tidak cocok: review (`TANGGAL_TIDAK_PASTI`).
- Tongkang tidak disebut, aktivitas tidak ditemukan atau sudah ditutup, jetty/TB/perusahaan/nomor sandar
  berbeda, waktu sebelum ARV, atau bertentangan dengan event tersimpan: semuanya masuk review.
- Pindah jetty tidak dilakukan otomatis.
- Pesan sama tidak diproses dua kali (hash isi + grup + menit kirim, atau ID pesan WhatsApp).
- Pesan asli tidak bisa diubah (`MESSAGE_IMMUTABLE`). Setiap event dari pesan menyimpan `source = 'AI'`,
  `message_id`, dan kutipan bukti. Hasil baca disimpan di `ai_extractions`. Perubahan tercatat di audit log.

## Halaman

- **Pesan Masuk** (`/intake`, peran operator): tempel pesan, isi waktu kirim (WITA), centang "Pesan uji",
  lalu lihat hasil per kejadian (Tercatat / Duplikat / Perlu review beserta alasannya). Ada contoh pesan uji
  `[UJI]`. Pesan yang dibagikan dari WhatsApp diproses otomatis (lihat bagian Bagikan).
- **Review Queue** (`/review`): daftar pesan yang ragu, dengan alasan, kutipan, pesan asli, dan kandidat
  aktivitas. Administrator dan Coordinator memutuskan setiap item (migration usulan `0006`,
  `resolve_review_task`):
  - **Setujui**: catat persis seperti terbaca, pada aktivitas yang dipilih.
  - **Ubah**: perbaiki jenis, tanggal, jam, alasan, Gunung, atau aktivitas (untuk ARV: BG, TB, perusahaan,
    jetty), lalu catat. Alasan wajib diisi.
  - **Tolak**: tidak ada yang dicatat. Alasan wajib diisi.

  Pencatatan tetap lewat `create_activity` / `add_activity_event`. Kalau aturan menolak (misalnya event
  sudah ada), tidak ada yang berubah dan item tetap terbuka. Data tersimpan tidak pernah ditimpa dari sini.
  Setiap keputusan menyimpan siapa, kapan, nilai terbaca, nilai akhir, dan alasan, dan tercatat di audit log
  (`audit_logs`, data sebelum dan sesudah). Antrean tidak bisa diubah langsung, hanya lewat fungsi ini.
  Bagian "Sudah diputuskan" menampilkan riwayatnya.

- Timeline aktivitas menandai event dari pesan dengan "Tercatat otomatis dari pesan masuk".

## Bagikan dari WhatsApp Android (Web Share Target)

JETTYFLOW bisa dipasang di Android sebagai aplikasi (PWA) dan muncul di menu **Bagikan**.

- `public/manifest.webmanifest` berisi nama, ikon, dan `share_target` (GET ke `/share`, parameter `title`,
  `text`, `url`).
- `public/sw.js` adalah service worker yang **tidak menyimpan cache**, jadi aplikasi selalu memuat versi
  terbaru. Kalau tidak ada koneksi, ia menampilkan halaman "Tidak ada koneksi".
- `/share` menyimpan teks yang dibagikan sementara di perangkat (paling lama 1 jam), lalu membuka Pesan Masuk.
  Kalau pengguna belum masuk, teks tetap menunggu sampai selesai login. Teks tidak ditinggalkan di alamat
  halaman.
- Pesan Masuk langsung mengirim teks itu lewat `runIntake` yang sama (`channel = 'SHARE'`), tanpa diketik
  atau ditempel ulang. Hasilnya sama dengan pesan yang ditempel: tercatat, duplikat, atau Review Queue.
- Teks yang dibagikan tidak membawa waktu kirim. Kalau teks memuat awalan WhatsApp seperti
  `[19/12/26 10.05] Nama:`, awalan itu dipakai sebagai waktu kirim. Syaratnya, hanya ada satu cara membaca
  tanggalnya dalam 45 hari terakhir. Jam di awalan **tidak pernah** dianggap jam kejadian. Kalau waktu kirim
  tidak diketahui dan pesan tidak menulis tanggal, kejadian masuk Review Queue (`TANGGAL_TIDAK_PASTI`), bukan
  ditebak hari ini.
- Pesan yang diawali `[UJI]` atau `[TEST]` otomatis ditandai sebagai pesan uji.
- Membagikan pesan yang sama dua kali tidak membuat catatan ganda.

## Saluran lain (disiapkan, belum aktif)

| Saluran            | Yang sudah ada                                                                                            | Yang masih perlu                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| WhatsApp Cloud API | `whatsapp.ts`: cek tanda tangan webhook dan ubah payload jadi `InboundMessage` (ID pesan → anti duplikat) | Rute webhook di Worker, akun Meta + nomor uji, identitas sistem di database, persetujuan Anda |
| Ekspor chat        | `channel = 'EXPORT'` diizinkan database                                                                   | Pengurai file ekspor                                                                          |

Untuk WhatsApp, `runIntake` yang sama dipanggil dari server. Tidak ada scraping WhatsApp Web atau Baileys.

**HP penerima (Tahap 0, uji saja):** aplikasi Android `JETTYFLOW Penerima` membaca notifikasi grup WhatsApp
Business `[UJI]` di HP cadangan dan mengirimnya ke `/api/device/push` (`channel = 'ANDROID'`). Jalurnya sama:
pesan asli disimpan, lalu `apply_message_extraction`. Lihat `android-penerima.md`.

## Pembaca AI: biaya dan pengendalian (perlu persetujuan sebelum diaktifkan)

Sudah dibuat (`claude-reader.ts`) dan diuji dengan klien tiruan. **Belum pernah memanggil API berbayar.**

- Model bawaan: Claude Opus 5.5 (`claude-opus-5-5`), effort `low`, output terstruktur, instruksi sistem di-cache.
  Server-side fallback aktif: kalau model utama sedang tidak tersedia, API boleh memakai model cadangan.
- Strategi "aturan dulu": AI hanya dipanggil bila pembaca aturan tidak menemukan apa pun atau ada baris yang
  tidak yakin. Pesan berformat rapi tidak memakai AI sama sekali.
- Tarif Opus 5.5: input $4 per juta token, output $20 per juta token, baca cache $0,20 per juta token.
- Perkiraan per pesan yang dibaca AI: input ~2.000–2.500 token (instruksi + pesan) dan output ~400–800 token
  (termasuk proses berpikir) ≈ **$0,01–0,025 (sekitar Rp 170–420)**. Angka pasti diukur setelah uji nyata.
- Contoh: 100 pesan sehari, 30 di antaranya perlu AI ≈ $0,30–0,75 per hari (≈ $9–23 per bulan).

Pengendalian biaya yang sudah ada di database:

1. Saklar `app_settings.ai_reader.enabled` (sekarang `false`).
2. Batas harian `daily_call_limit` (sekarang `0`). Setiap panggilan harus "memesan jatah" dulu lewat
   `reserve_ai_reading()`. Kalau jatah hari itu (WITA) habis, AI tidak dipanggil, dan pesan tetap diproses
   oleh aturan atau masuk review. Usulan awal: 50 panggilan per hari (maksimal ≈ $1,25 per hari).
3. Pemakaian token dicatat per hari di `ai_usage_daily`.
4. Disarankan juga memasang batas belanja bulanan di Anthropic Console (misalnya $20).

Pilihan yang lebih murah atas keputusan Anda: Claude Haiku 5.5 (`claude-haiku-5-5`, input $0,10 dan output
$0,50 per juta token), dengan ketelitian yang lebih rendah dari Opus.

Untuk mengaktifkan dibutuhkan: persetujuan Anda; akun Anthropic Console dan kunci API yang disimpan sebagai
secret Worker (tidak pernah di kode atau chat); rute server yang memanggil pembaca; lalu `enabled = true` dengan
batas harian yang disetujui.

## Contoh pesan asli

Belum tersedia. Tempatnya di `contoh-pesan/` (lihat README di sana). Pembaca aturan sekarang dirancang dari
format laporan di `report-formats.md` dan contoh uji. Ketelitiannya pada pesan nyata belum diukur.
