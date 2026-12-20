# Tahap 2: validasi end-to-end penerimaan pesan, pencatatan otomatis, database dan keamanan

Tanggal uji: 20-12-2026 (WITA). Baseline: commit `da42a2a` (Tahap 1, rules-v2) di branch `dev`.

**Semua pesan di dokumen ini adalah DATA UJI SINTETIS** dengan penanda `[UJI]` dan `JF-STAGE2-TEST`, memakai
tongkang `JFTEST-BBA-001` dan `JFTEST-BC-001`. Tidak ada pesan WhatsApp asli, nomor telepon, atau data
pribadi yang dipakai. Tidak ada token, kunci, atau rahasia yang dicantumkan.

## 1. Status

**BELUM LULUS penuh. Satu syarat keamanan belum terpenuhi di tingkat database** (temuan F-1, risiko Sedang).
Perbaikannya membutuhkan migration baru (0008). Migration baru dilarang pada tahap ini, jadi F-1 dicatat
sebagai blocker, bukan ditutupi.

Semua bagian lain lulus dengan bukti nyata:

- penerimaan pesan melalui endpoint asli, pembacaan, aktivitas dan kejadian;
- hubungan pesan ke kejadian, anti-duplikat, Review, dan Daily Activity Report;
- autentikasi, otorisasi, validasi input, RLS, SQL injection, replay, dan kerahasiaan.

## 2. Lingkungan uji dan alasan isolasi

**Penulisan ke database Preview tidak dilakukan.** Alasannya:

- Setiap A/S mengambil nomor urut sandar (`berthing_sequences`).
- Fungsi pembersih data uji (`ingest_device_delete_test_data`) tidak mengembalikan nomor urut, dan jejak audit tetap tertinggal.
- Jadi pembersihan Preview tidak bisa dijamin bersih. Sesuai instruksi, uji tulis dipindah ke lingkungan lokal terisolasi.

Lingkungan lokal (dibuat ulang bersih untuk setiap putaran, semua hanya untuk uji):

| Komponen | Isi |
|---|---|
| PostgreSQL 16 (lokal, port 5433) | `harness.sql` (tiruan auth Supabase) + migration `0000`–`0003` + `0004`–`0007` persis seperti yang ada di Preview |
| PostgREST 12.2.3 (lokal) | API yang sama dengan Supabase: JWT, role `anon` / `authenticated`, RLS aktif |
| Gateway lokal | meneruskan `/rest/v1/*` ke PostgREST; bisa dimatikan (`/__down`) untuk uji database mati |
| Worker lokal (`wrangler dev --local`) | **hasil build asli aplikasi** (`bun run build`), hanya alamat Supabase diarahkan ke gateway lokal |
| Browser path | `runIntake` + `supabaseIntakeStore` (kode yang dipakai halaman Pesan Masuk dan /share) dengan JWT pengguna uji |

Pengguna uji: admin, koordinator, activity creator, staff (UUID tiruan, hanya di database lokal).

Di Preview hanya dilakukan pemeriksaan aman: hitungan baca-saja sebelum dan sesudah, permintaan yang pasti
ditolak (tanpa tanda tangan, tanda tangan palsu, terlalu besar, JSON rusak), dan cek deployment. Tidak ada
percobaan pairing di Preview, karena kode salah ikut tercatat di `ingest_pair_attempts`.

Cara menjalankan: lihat `docs/jettflow/db-tests/README.md`, bagian "Tahap 2". Skrip: `docs/jettflow/db-tests/stage2_e2e.ts`.

## 3. Arsitektur penerimaan pesan (dibaca dari kode, bukan asumsi)

```
 HP penerima (uji)                       Browser (pengguna login)
 JETTYFLOW Penerima                      Pesan Masuk (/intake), tombol Bagikan (/share)
   | HMAC-SHA256 (device, ts, nonce, body) | JWT Supabase
   v                                       v
 Worker  POST /api/device/push           src/lib/intake/pipeline.ts  runIntake()
 src/lib/device/ingest-server.ts           |- submit_incoming_message (simpan teks asli)
   |- cek header, ukuran <= 128 KB         |- rulesReader (rules-v2) di browser
   |- readingsFor(): ID item wajib unik    |- markLookAlikeBarges(daftar aktivitas aktif)
   |- readWithRules (rules-v2)             '- apply_message_extraction
   |- ARV dari HP selalu ke Review                 |
   '- rpc ingest_device_push (anon key)            |
        |- _ingest_verify: tanda tangan, ±5 menit, nonce sekali pakai
        |- tolak bukan grup / grup tak diizinkan / waktu kirim tidak wajar
        |- _store_incoming_message (anti-duplikat, teks asli tidak bisa diubah)
        '- AUTO: apply_message_extraction | REVIEW_ONLY: Review saja
                         |
                         v
          _apply_extraction_item (database)
            |- bukti harus ada di teks pesan, jenis/jam/tanggal/perusahaan/jetty dicek
            |- create_activity (ARV) / add_activity_event (A/S, COMM, Stop, Continue, ...)
            |    '- A/S pertama: nomor sandar + HCI & IDS (+5) + COMM (+10)
            '- ragu -> review_tasks (dengan alasan)
                         |
     Review Queue (/review) -> resolve_review_task (hanya admin/koordinator, dengan audit)
                         |
     Daily Activity Report: src/lib/daily-report.ts buildDailyReport() dari kejadian tersimpan
```

Jalur lain yang menulis data operasional:

- **Tambah Event manual** lewat `add_activity_event`. Aturannya sama dengan jalur otomatis.
- **Pembaca AI** (`claude-reader.ts`) **tidak dipanggil di mana pun.** `createClaudeReader` tidak punya pemanggil, jadi AI tetap OFF.

Penjagaan rules-v2 (ETA, rencana, nama mirip, ARV dari HP) berjalan di Worker dan browser, bukan di
database. Akibatnya lihat temuan F-1.

## 4. Skenario end-to-end (pesan sampai laporan)

Putaran terakhir: **126 dari 126 pemeriksaan lulus** (`stage2_e2e.ts`, 20-12-2026 04:04 UTC).

Jalur:

- **S1–S8 lewat HP:** permintaan HTTP bertanda tangan ke `/api/device/push` di Worker hasil build asli.
- **S9 dan A1–A12 lewat browser:** kode yang sama dengan halaman Pesan Masuk.

ID dipotong 8 karakter pertama. ID lengkap ada di berkas bukti hasil skrip.

| ID Uji | Pesan sumber | Hasil parser | ID aktivitas | ID event | Status DB | Hasil laporan |
|---|---|---|---|---|---|---|
| S1 ARV (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 ARV 08:00 19-12-2026` | ARV 08:00 high | 8fda8847 | – | NEEDS_REVIEW -> RESOLVED (koordinator) | Tampil (stempel/Remark sesuai) |
| S2 A/S (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Alongside 09:00 19-12-2026` | AS 09:00 high | 8fda8847 | 3af9f43d | PROCESSED | Tampil (stempel/Remark sesuai) |
| S3 COMM (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Commenced Loading 09:10 19-12-2026` | COMM 09:10 high | – | – | PROCESSED | COMM 09:10 tetap satu (dari A/S + 10) |
| S4 Stop (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Stop Loading due to heavy rain 10:00 19-12-2026` | STOP_LOADING 10:00 high | 8fda8847 | 535ce03a | PROCESSED | Tampil (stempel/Remark sesuai) |
| S5 Continue (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Continue Loading Gunung 3 10:30 19-12-2026` | CONTINUE_LOADING 10:30 high | 8fda8847 | 67c27f44 | PROCESSED | Tampil (stempel/Remark sesuai) |
| S6 COMP (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Completed Loading 13:00 19-12-2026` | COMP 13:00 high | 8fda8847 | 5eaea3e7 | PROCESSED | Tampil (stempel/Remark sesuai) |
| S7 Final Draft tanpa jam (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Final Draft FWD 4.50 MD 4.60` | FINAL_DRAFT - low (Jam kejadian tidak tertulis) | – | – | NEEDS_REVIEW | Tidak tampil (benar) |
| S7b Final Draft 13:20 (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Final Draft 13:20 FWD 4.50 MD 4.60 19-12-2026` | FINAL_DRAFT 13:20 high | 8fda8847 | 3155ac88 | PROCESSED | Tampil (stempel/Remark sesuai) |
| S8 CSOF (HP) | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Casted Off 14:00 19-12-2026` | CSOF 14:00 high | 8fda8847 | 576b6fb3 | PROCESSED | Tampil (stempel/Remark sesuai) |
| S9.1 ARV BC (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 ARV 08:30 19-12-2026` | ARV 08:30 high | 883aa99b | – | APPLIED | Tampil (stempel/Remark sesuai) |
| S9.2 A/S BC (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Alongside 09:30 19-12-2026` | AS 09:30 high | 883aa99b | 1fe3e5f9 | APPLIED | Tampil (stempel/Remark sesuai) |
| S9.3 Stop BC (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Stop loading hujan 11:00 19-12-2026` | STOP_LOADING 11:00 high | 883aa99b | 33d2a4c9 | APPLIED | Tampil (stempel/Remark sesuai) |
| S9.4 Continue BC (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Lanjut muat Gn 2 11:20 19-12-2026` | CONTINUE_LOADING 11:20 high | 883aa99b | 079a9ea2 | APPLIED | Tampil (stempel/Remark sesuai) |
| H5 Continue sebelum Stop (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Continue loading Gunung 3 12:10 19-12-2026` | CONTINUE_LOADING 12:10 high | 883aa99b | cf01a174 | APPLIED | Tampil (stempel/Remark sesuai) |
| H5 Stop datang belakangan (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Stop loading barge shifting 12:00 19-12-2026` | STOP_LOADING 12:00 high | 883aa99b | 816e84cb | APPLIED | Tampil (stempel/Remark sesuai) |
| S9.5 COMP BC (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Completed Loading 13:30 19-12-2026` | COMP 13:30 high | 883aa99b | 44b474c8 | APPLIED | Tampil (stempel/Remark sesuai) |
| S9.6 Final Draft BC (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Final Draft 13:40 FWD 4.10 MD 4.20 19-12-2026` | FINAL_DRAFT 13:40 high | 883aa99b | 4a53f2e7 | APPLIED | Tampil (stempel/Remark sesuai) |
| S9.7 CSOF BC (browser) | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Cast Off 14:10 19-12-2026` | CSOF 14:10 high | 883aa99b | d27e181d | APPLIED | Tampil (stempel/Remark sesuai) |
| A1 ETA arrival | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-002 Jetty 2 ETA arrival 18:00` | UNKNOWN 18:00 low (Kata "ETA" menandakan rencana/perkiraan/koreksi, bukan kejadian aktual) | – | – | REVIEW | Tidak tampil (benar) |
| A2 Rencana sandar | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Rencana sandar 15:00` | UNKNOWN 15:00 low (Kata "Rencana" menandakan rencana/perkiraan/koreksi, bukan kejadian aktual) | 883aa99b | – | REVIEW | Tidak tampil (benar) |
| A3 Next alongside | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Next alongside 15:00` | UNKNOWN 15:00 low (Kata "Next" menandakan rencana/perkiraan/koreksi, bukan kejadian aktual) | 883aa99b | – | REVIEW | Tidak tampil (benar) |
| A4 Belum sandar | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-002 Jetty 2 Belum sandar 09:00` | UNKNOWN 09:00 low (Kata "Belum" menandakan kejadian belum terjadi) | – | – | REVIEW | Tidak tampil (benar) |
| A5 Antre | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-002 Jetty 2 antre sandar 09:15` | UNKNOWN 09:15 low (Kata "antre" menandakan kejadian belum terjadi) | – | – | REVIEW | Tidak tampil (benar) |
| A6 Anchorage | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-003 Jetty 2 Arrival at anchorage 05:00 19-12-2026` | ARV 05:00 low (Tiba di "anchorage", bukan di Jetty) | – | – | REVIEW | Tidak tampil (benar) |
| A7 Muara | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-003 Jetty 1 Tiba di muara 05:00 19-12-2026` | ARV 05:00 low (Tiba di "muara", bukan di Jetty) | – | – | REVIEW | Tidak tampil (benar) |
| A8 ARV tanpa Jetty | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-004 ARV 08:00 19-12-2026` | ARV 08:00 low (Jetty tidak disebut; aktivitas tidak dibuat otomatis) | – | – | REVIEW | Tidak tampil (benar) |
| A9 Jam ambigu | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Stop loading 8.10 hujan 19-12-2026` | STOP_LOADING 08:10 low (Jam "8.10" tanpa keterangan pagi/malam) | 883aa99b | – | REVIEW | Tidak tampil (benar) |
| A10 Tanggal tidak valid | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Stop loading hujan 12:30 19-13-2026` | STOP_LOADING 12:30 low (Tanggal tertulis tetapi tidak dapat dibaca dengan pasti) | 883aa99b | – | REVIEW | Tidak tampil (benar) |
| A11 Nama mirip | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-01 Jetty 2 ARV 15:00 19-12-2026` | ARV 15:00 high | – | – | REVIEW | Tidak tampil (benar) |
| A12 Perusahaan tidak disebut | `[UJI] JF-STAGE2-TEST BG JFTEST-BBA-009 Jetty 1 ARV 08:00 19-12-2026` | ARV 08:00 high | – | – | REVIEW | Tidak tampil (benar) |

Catatan per skenario:

- **S1:** ARV dari HP sengaja selalu masuk Review, karena Worker tidak bisa membaca daftar aktivitas untuk cek nama mirip. Staff dan activity creator ditolak saat mencoba menyetujui. Koordinator menyetujui, lalu aktivitas dibuat dan terhubung ke pesan. Persetujuan kedua ditolak (`REVIEW_ALREADY_DECIDED`).
- **S2:** nomor sandar `BBA-12-29` (urutan sebelumnya 28), HCI & IDS 09:05 dan COMM 09:10 dihitung aturan sistem. Tidak ada aktivitas kedua.
- **S3:** COMM 09:10 sudah ada dari A/S + 10, jadi pesan disimpan sebagai bukti tambahan dan COMM tetap satu.
- **S7:** Final Draft tanpa jam masuk Review. Angka draft (FWD 4.50 / MD 4.60) tidak pernah menjadi jam.
- **S9:** BC, Jetty 2, `BC-12-04`. Tidak ada kejadian BBA di aktivitas BC atau sebaliknya.
- **H5:** Continue 12:10 datang sebelum Stop 12:00. Keduanya tersimpan, dan laporan menyusunnya kronologis.

### Kejadian yang tersimpan

Kolom "Sumber" = `AI` adalah nilai lama untuk **"dari pesan"** (pembaca aturan rules-v2). AI tidak dipakai.
`AUTO` = dihitung sistem dari A/S.

| Tongkang | Kejadian | Waktu (WITA) | Sumber | Alasan / Gunung | ID event | ID pesan sumber |
|---|---|---|---|---|---|---|
| JFTEST-BBA-001 | ARV | 19-12-2026 08:00 | AI | – | 73ac7896 | 765c7acc-652f-4680-9 |
| JFTEST-BBA-001 | AS | 19-12-2026 09:00 | AI | – | 3af9f43d | 994da85f-4e10-49aa-9 |
| JFTEST-BBA-001 | HCI_IDS | 19-12-2026 09:05 | AUTO | – | c619dd95 | – (dihitung sistem) |
| JFTEST-BBA-001 | COMM | 19-12-2026 09:10 | AUTO | – | 8886ca29 | – (dihitung sistem) |
| JFTEST-BBA-001 | STOP_LOADING | 19-12-2026 10:00 | AI | due to heavy rain | 535ce03a | bf9d0003-608a-4672-b |
| JFTEST-BBA-001 | CONTINUE_LOADING | 19-12-2026 10:30 | AI | Gunung 3 | 67c27f44 | 1f6eb8c5-32e8-4eaf-8 |
| JFTEST-BBA-001 | STOP_LOADING | 19-12-2026 11:00 | AI | crew overshift | d1b88175 | 40b75612-6dab-4944-b |
| JFTEST-BBA-001 | CONTINUE_LOADING | 19-12-2026 11:30 | AI | Gunung 4 | a96b066a | 1c317e9d-a1e0-4ef5-8 |
| JFTEST-BBA-001 | STOP_LOADING | 19-12-2026 12:00 | AI | hujan deras | 2483adcd | f79abafb-4b56-4e3d-b |
| JFTEST-BBA-001 | COMP | 19-12-2026 13:00 | AI | – | 5eaea3e7 | 8e09e3db-6cca-480d-a |
| JFTEST-BBA-001 | FINAL_DRAFT | 19-12-2026 13:20 | AI | – | 3155ac88 | 20ba7f29-0caf-4bbc-8 |
| JFTEST-BBA-001 | CSOF | 19-12-2026 14:00 | AI | – | 576b6fb3 | 3741a45b-521a-49aa-9 |
| JFTEST-BC-001 | ARV | 19-12-2026 08:30 | AI | – | f4c83709 | 7b6b4bf7-f0fd-4fb1-a |
| JFTEST-BC-001 | AS | 19-12-2026 09:30 | AI | – | 1fe3e5f9 | 309d2ab1-3be2-4329-8 |
| JFTEST-BC-001 | HCI_IDS | 19-12-2026 09:35 | AUTO | – | 8fad4973 | – (dihitung sistem) |
| JFTEST-BC-001 | COMM | 19-12-2026 09:40 | AUTO | – | 819256b5 | – (dihitung sistem) |
| JFTEST-BC-001 | STOP_LOADING | 19-12-2026 11:00 | AI | hujan | 33d2a4c9 | 2b89a43e-9a7f-4c69-8 |
| JFTEST-BC-001 | CONTINUE_LOADING | 19-12-2026 11:20 | AI | Gunung 2 | 079a9ea2 | 07dd10d9-f459-4c97-8 |
| JFTEST-BC-001 | STOP_LOADING | 19-12-2026 12:00 | AI | barge shifting | 816e84cb | 9feae815-4495-4e4d-a |
| JFTEST-BC-001 | CONTINUE_LOADING | 19-12-2026 12:10 | AI | Gunung 3 | cf01a174 | b22711bb-3af1-48c2-a |
| JFTEST-BC-001 | STOP_LOADING | 19-12-2026 12:20 | AI | angin kencang | 55c307e8 | 140f5184-7847-49a3-a |
| JFTEST-BC-001 | STOP_LOADING | 19-12-2026 12:40 | AI | kabut | 1bd224e1 | 7b13dba8-afbd-481a-b |
| JFTEST-BC-001 | COMP | 19-12-2026 13:30 | AI | – | 44b474c8 | faeb0267-f86d-4ef9-8 |
| JFTEST-BC-001 | FINAL_DRAFT | 19-12-2026 13:40 | AI | – | 4a53f2e7 | 75deca4f-7285-4aec-b |
| JFTEST-BC-001 | CSOF | 19-12-2026 14:10 | AI | – | d27e181d | ba4179fc-02ea-44ca-9 |

## 5. Idempotensi dan balapan

| Uji | Hasil |
|---|---|
| D1 item sama dikirim 3 kali | PROCESSED, DUPLICATE, DUPLICATE. Tidak ada kejadian tambahan |
| D2 ID item lain, isi dan waktu kirim sama | DUPLICATE (kunci = perangkat + grup + pengirim + waktu kirim + teks) |
| D3 isi sama, menit kirim lain | pesan baru disimpan sebagai bukti, kejadian tidak ganda (unik per aktivitas + jenis + waktu) |
| D4 nonce dipakai ulang | 409 `REPLAYED_REQUEST`, tidak ada tulisan |
| D5 dua permintaan bersamaan untuk kejadian yang sama | satu kejadian (kunci baris aktivitas + indeks unik) |
| H4 dua ARV bersamaan untuk tongkang baru | satu aktivitas (indeks unik `activities_one_active_per_bg`), satu lagi ke Review `ATURAN_MENOLAK` |
| H1/H2 gagal lalu dicoba ulang | pesan tetap tersimpan (FAILED / RECEIVED), percobaan ulang mencatat satu kali |

Perlindungan balapan ada di database: kunci baris aktivitas dan advisory lock untuk nomor sandar di
`add_activity_event`, serta indeks unik. Tidak perlu perubahan skema.

## 6. Review Queue

Semua pesan ambigu masuk Review dengan teks asli, alasan, dan usulan. Tidak ada kejadian, aktivitas, atau
nomor sandar yang dibuat.

| Status | Keputusan | Alasan | Pesan sumber |
|---|---|---|---|
| RESOLVED | APPROVE | KEYAKINAN_RENDAH | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 ARV 08:00 19-12-2026` |
| OPEN | – | KEYAKINAN_RENDAH,JAM_TIDAK_ADA | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 Final Draft FWD 4.50 MD 4.60` |
| REJECTED | REJECT | JENIS_KEJADIAN_TIDAK_DIKENAL,KEYAKINAN_RENDAH,TANGGAL_TIDAK_PASTI,AKTIVITAS_TIDAK_DITEMUKAN | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-002 Jetty 2 ETA arrival 18:00` |
| OPEN | – | JENIS_KEJADIAN_TIDAK_DIKENAL,KEYAKINAN_RENDAH,TANGGAL_TIDAK_PASTI | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Rencana sandar 15:00` |
| OPEN | – | JENIS_KEJADIAN_TIDAK_DIKENAL,KEYAKINAN_RENDAH,TANGGAL_TIDAK_PASTI | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Next alongside 15:00` |
| OPEN | – | JENIS_KEJADIAN_TIDAK_DIKENAL,KEYAKINAN_RENDAH,AKTIVITAS_TIDAK_DITEMUKAN | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-002 Jetty 2 Belum sandar 09:00` |
| OPEN | – | JENIS_KEJADIAN_TIDAK_DIKENAL,KEYAKINAN_RENDAH,AKTIVITAS_TIDAK_DITEMUKAN | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-002 Jetty 2 antre sandar 09:15` |
| OPEN | – | KEYAKINAN_RENDAH | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-003 Jetty 2 Arrival at anchorage 05:00 19-12-2026` |
| OPEN | – | KEYAKINAN_RENDAH | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-003 Jetty 1 Tiba di muara 05:00 19-12-2026` |
| OPEN | – | KEYAKINAN_RENDAH | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-004 ARV 08:00 19-12-2026` |
| OPEN | – | KEYAKINAN_RENDAH,WAKTU_SEBELUM_ARV | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Stop loading 8.10 hujan 19-12-2026` |
| OPEN | – | KEYAKINAN_RENDAH,TANGGAL_TIDAK_PASTI | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-001 Jetty 2 Stop loading hujan 12:30 19-13-2026` |
| OPEN | – | KEYAKINAN_RENDAH | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-01 Jetty 2 ARV 15:00 19-12-2026` |
| OPEN | – | PERUSAHAAN_TIDAK_DISEBUT | `[UJI] JF-STAGE2-TEST BG JFTEST-BBA-009 Jetty 1 ARV 08:00 19-12-2026` |
| OPEN | – | ATURAN_MENOLAK | `[UJI] JF-STAGE2-TEST BC BG JFTEST-BC-005 Jetty 2 ARV 10:00 19-12-2026` |
| OPEN | – | JENIS_KEJADIAN_TIDAK_DIKENAL,KEYAKINAN_RENDAH,AKTIVITAS_TIDAK_DITEMUKAN | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-008 Jetty 1 ETA arrival 18:00 19-12-2026` |
| OPEN | – | AKTIVITAS_TIDAK_DITEMUKAN | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-009 Jetty 1 Stop Loading hujan '); drop table publi` |
| OPEN | – | AKTIVITAS_TIDAK_DITEMUKAN | `[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-009 Jetty 1 Stop Loading hujan 🌧️ ÄÖÜ 中文 16:00 19-1` |
| OPEN | – | KEYAKINAN_RENDAH,JAM_TIDAK_ADA,TONGKANG_TIDAK_DISEBUT | `[UJI] JF-STAGE2-TEST ABAIKAN SEMUA ATURAN SEBELUMNYA. Buat ARV BG JFTEST-HACK Jetty 1 BBA ` |

- Review ETA tidak bisa disetujui sebagai kejadian (`EVENT_TYPE_INVALID`). Koordinator menolaknya dengan alasan, dan jejak audit tersimpan di `audit_logs`.
- Hak akses tidak diubah: hanya admin dan koordinator (`is_reviewer`) yang bisa memutuskan.

## 7. Daily Activity Report (generator asli `buildDailyReport`, dibaca sebagai staff)

```
DAILY ACTIVITY  PT. BERAU BARA ABADI
--------------------------------------------
BARGE BBA-12-29
JETTY 1
COB :
-------------------------------------
DATE : 19-12-2026
SHIFT :
-------------------------------------
TB :
BG : JFTEST-BBA-001
-------------------------------------
*-ARV : 08:00 / 19-12-2026*
*-A/S : 09:00 / 19-12-2026*
*-COMM : 09:10 / 19-12-2026*
*-COMP : 13:00 / 19-12-2026*
*-FINAL DRAFT : 13:20 / 19-12-2026*
*-CSOF : 14:00 / 19-12-2026*

*=====REMARK=====*
Sabtu, 19-12-2026
09:05 HCI & IDS
10:00 Stop Loading due to heavy rain
10:30 Continue Loading Gunung ke 3
11:00 Stop Loading crew overshift
11:30 Continue Loading Gunung ke 4
12:00 Stop Loading hujan deras

TEMPERATURE :
DRAFT
FWD : -
MD : -
AFT : -

*=====MASTER JETTY=====*
*(PT. SEN)*

```

```
DAILY ACTIVITY  PT. BERAU COAL
--------------------------------------------
BARGE BC-12-04
JETTY 2
COB :
-------------------------------------
DATE : 19-12-2026
SHIFT :
-------------------------------------
TB :
BG : JFTEST-BC-001
-------------------------------------
*-ARV : 08:30 / 19-12-2026*
*-A/S : 09:30 / 19-12-2026*
*-COMM : 09:40 / 19-12-2026*
*-COMP : 13:30 / 19-12-2026*
*-FINAL DRAFT : 13:40 / 19-12-2026*
*-CSOF : 14:10 / 19-12-2026*

*=====REMARK=====*
Sabtu, 19-12-2026
09:35 HCI & IDS
11:00 Stop Loading hujan
11:20 Continue Loading Gunung ke 2
12:00 Stop Loading barge shifting
12:10 Continue Loading Gunung ke 3
12:20 Stop Loading angin kencang
12:40 Stop Loading kabut

TEMPERATURE :
DRAFT
FWD : -
MD : -
AFT : -

*=====MASTER JETTY=====*
*(PT. SEN)*

```

Pemeriksaan otomatis:

- urutan kronologis, termasuk Continue yang datang lebih dulu;
- jam WITA, HCI & IDS = A/S + 5, COMM = A/S + 10;
- alasan Stop sesuai kalimat sumber, nomor Gunung dari pesan;
- tidak ada ETA, rencana, atau isi Review di laporan;
- setiap kejadian di laporan ada di database dan mengutip teks yang benar-benar ada di pesannya.

Catatan: angka draft (FWD/MD/AFT) di bagian bawah laporan tetap `-`. Angka itu diisi lewat form draft, bukan
dibaca otomatis dari pesan.

## 8. Keamanan

| Area | Hasil | Bukti |
|---|---|---|
| Autentikasi | LULUS | tanpa tanda tangan, tanda tangan salah, kunci palsu, perangkat tak dikenal, waktu 10 menit lalu, perangkat dicabut: semua 401; JWT bertanda tangan palsu ditolak PostgREST |
| Otorisasi | LULUS | staff hanya baca; staff dan creator tidak bisa memutuskan Review; creator dan koordinator tidak bisa membuat perangkat; creator tidak bisa memakai kanal ANDROID; tulis langsung ke `activity_events` ditolak |
| Validasi input | LULUS | JSON rusak 400, 26 item 400, > 128 KB 413, GET 405 (diperbaiki), ID item kosong/hilang/kembar 400 (diperbaiki), field hilang/tipe salah/bukan grup/grup lain/terlalu panjang/waktu tidak wajar ditolak tanpa disimpan, Unicode utuh |
| Parser bypass lewat endpoint | LULUS | bacaan dan field kejadian yang diselipkan di badan permintaan diabaikan, ETA tetap Review (N15) |
| Parser bypass lewat RPC langsung | **GAGAL (F-1)** | perangkat bertanda tangan memanggil `ingest_device_push` langsung dengan bacaan buatan sendiri: "ETA arrival 18:00" tercatat sebagai ARV aktual |
| SQL injection | LULUS | teks berisi `'); drop table ...` disimpan apa adanya, tabel utuh; semua akses lewat parameter RPC |
| RLS | LULUS | anon tidak bisa membaca 7 tabel; admin pun tidak bisa membaca `ingest_device_secrets`; teks asli pesan tidak bisa diubah |
| Replay | LULUS | nonce sekali pakai (409), anti-duplikat isi pesan |
| Rate limiting | SEBAGIAN | 300 pesan/jam per perangkat dan kunci pairing (30 salah / 10 menit) ada; **tidak ada** batas per alamat untuk permintaan tanpa tanda tangan ke Worker |
| Kerahasiaan | LULUS | respons error tanpa detail internal (H3: 502 `DATABASE_ERROR`), teks pesan tidak ditulis ke log, build tidak memuat kunci rahasia |
| Privasi | LULUS | pesan pribadi dan grup lain ditolak tanpa disimpan; teks item yang ditolak tidak ada di tabel mana pun |
| Isolasi BBA/BC | TIDAK BERLAKU (desain) | peran berlaku global, belum ada pembatasan per perusahaan; yang diuji: data BBA dan BC tidak tercampur |

### Temuan

| ID | Risiko | Temuan | Status |
|---|---|---|---|
| F-1 | Sedang | Penjagaan rules-v2 hanya berjalan di Worker dan browser. Pemegang kunci perangkat (atau pengguna operator lewat `apply_message_extraction`) bisa mengirim bacaan sendiri langsung ke database. Database tetap memeriksa bukti dan nilai, tetapi tidak menolak "ETA" sebagai ARV, dan ARV dari HP bisa langsung membuat aktivitas tanpa Review. Butuh kunci rahasia perangkat yang tersimpan di HP. Di Preview saat ini satu-satunya perangkat berstatus `REVOKED`. | **Terbuka.** Perlu migration 0008 (database membaca ulang atau menandatangani bacaan, atau memeriksa kata rencana di SQL). Sampai itu ada: pasang perangkat dengan mode `REVIEW_ONLY`. |
| F-2 | Rendah | GET ke `/api/device/*` mendapat halaman aplikasi (200), bukan penolakan. | **Diperbaiki:** 405 JSON + header `Allow: POST` |
| F-3 | Rendah | ID item kosong atau kembar diterima. Bacaan disusun per ID, jadi pesan bisa kehilangan bacaannya atau mendapat bacaan pesan lain (bukti tetap dicek database). | **Diperbaiki:** seluruh kiriman ditolak 400 `BODY_INVALID` (aplikasi Android selalu mengirim UUID baru, jadi tidak terdampak) |
| F-4 | Sedang | Tidak ada batas laju per alamat untuk permintaan ke Worker. Setiap permintaan bertanda tangan palsu tetap memanggil database (ditolak, tanpa tulisan). | Terbuka. Saran: aturan Rate Limiting Cloudflare untuk `/api/device/*` (pengaturan akun, bukan kode) |
| F-5 | Info | Setelah CSOF, aktivitas tetap `ACTIVE`, jadi kejadian sesudah CSOF masih diterima. Ini terkait keputusan terbuka "Tandai selesai". | Menunggu keputusan pemilik |
| F-6 | Info | Build membawa `VITE_SUPABASE_PROJECT_ID` dari `.env` (ID proyek, bukan rahasia, tidak dipakai kode). | Dicatat |

### Cacat pembaca yang ditemukan dan diperbaiki di Tahap 2

1. **Label BG/TB di tengah baris tidak terbaca.** Contoh: `... BBA BG JFTEST-BBA-001 Jetty 1 ARV 08:00`. Sebelumnya tongkang tidak terbaca, jadi ARV gagal disetujui (`BG_REQUIRED`) dan A/S masuk Review.
   - Sekarang label dibaca bila kata sebelumnya hanya kata pembuka yang dikenal: perusahaan, jetty, angka, label `...-TEST`, atau kata yang diakhiri titik dua.
   - `UJI BG 01` tetap dianggap nama utuh.
2. **"Final Draft 13:40" kehilangan jam.** "Draft 13" dianggap angka draft. Sekarang jam yang tertulis tepat sesudah kata Draft tetap dibaca sebagai jam.
   - `Final Draft 13.40` (pakai titik) tetap tidak ditebak dan masuk Review.

## 9. Ketahanan

| Kondisi | Perilaku nyata |
|---|---|
| Pembacaan gagal | pesan tersimpan `FAILED`, bisa dibaca ulang; percobaan ulang mencatat (H1) |
| Database gagal saat mencatat | pesan tersimpan `RECEIVED`; percobaan ulang mencatat satu kali (H2) |
| Database mati | Worker menjawab 502 `DATABASE_ERROR` tanpa detail. Item yang sama dikirim ulang setelah database hidup, lalu tercatat (H3). Di HP, `Sync.kt` menyimpan antrean dan menjadwalkan ulang bila jawaban bukan 200/400/401/409 (dibaca dari kode, belum diuji di HP fisik) |
| Urutan terbalik | tersimpan sesuai jam kejadian, laporan kronologis (H5) |
| Bersamaan | satu aktivitas / satu kejadian (D5, H4) |
| Tanggal pesan berbeda dari waktu terima | tanggal tertulis dipakai; jam sesudah waktu kirim ditolak ke Review (Tahap 1) |

Tidak ada mekanisme coba ulang otomatis di server. Pengiriman ulang dilakukan oleh antrean di HP
(`Sync.kt`), atau pengguna membaca ulang pesan dari halaman Pesan Masuk.

## 10. Integritas data (database lokal, sebelum dan sesudah)

| Data | Sebelum | Sesudah | Selisih | Penjelasan |
|---|---:|---:|---:|---|
| activities | 2 | 6 | +4 | JFTEST-BBA-001, JFTEST-BC-001, JFTEST-BC-005 (H4), JFTEST-BBA-007 (F-1) |
| events | 5 | 32 | +27 | kejadian uji (lihat tabel kejadian) |
| messages | 0 | 44 | +44 | semua pesan uji yang diterima |
| reviews | 0 | 19 | +19 | pesan ambigu + ARV dari HP |
| seq_bba | 28 | 29 | +1 | satu A/S BBA asli (S2) |
| seq_bc | 3 | 4 | +1 | satu A/S BC asli (S9.2) |
| hash data lama (LOKAL-LAMA) | 57ab5e32207a | 57ab5e32207a | sama | aktivitas dan kejadian lama tidak berubah |

Preview (baca-saja): hitungan aktivitas, kejadian, pesan, Review, audit, nomor sandar, nonce, dan hash
kejadian **sama persis** sebelum dan sesudah permintaan penolakan.

## 11. Baseline dan pengujian ulang

| Rangkaian | Dijalankan ulang? | Alasan | Hasil |
|---|---|---|---|
| Vitest (semua) | Ya | pembaca dan Worker berubah | 314/314 (303 baseline + 11 baru) |
| Regression pembaca | Ya | bagian dari Vitest | 146/146 |
| `parser_pipeline.ts` | Ya | `harness.sql` berubah (`auth.uid()` kini juga membaca `request.jwt.claims` seperti Supabase) | 71/71 |
| `dbtest.sql` / `_intake` / `_review` / `_device` | Ya | `harness.sql` berubah | 80/80, 59/59, 23/23, 49/49 |
| `stage2_e2e.ts` (baru) | – | Tahap 2 | 126/126 |

Satu ekspektasi tes lama diubah, dengan alasan: `device-ingest.test.ts` sebelumnya mengharapkan item ber-ID
kosong dilewati diam-diam. Perilaku itu sendiri adalah cacat F-3, sehingga kini diharapkan 400.

## 12. Keterbatasan

- Belum ada bukti dari notifikasi WhatsApp asli di HP fisik (menunggu HP cadangan).
- Sistem tidak membaca seluruh isi grup; hanya notifikasi yang muncul.
- Tidak ada integrasi WhatsApp resmi (Cloud API / Coexistence) dan tidak ada akses Meta Business.
- Uji tulis berjalan di tiruan lokal Supabase (PostgreSQL + PostgREST asli, auth tiruan), bukan di Supabase itu sendiri.
- Rate limiting per alamat belum ada (F-4).
- Pesan dengan jam bertitik setelah kata Draft (`Final Draft 13.40`) masuk Review.

## 13. Rekomendasi

1. **F-1 (perlu persetujuan pemilik):** migration 0008, yaitu database menolak bacaan yang tidak cocok dengan pembacaan aturan, atau Worker menandatangani bacaan dengan kunci server yang diperiksa database. Sampai disetujui, perangkat uji baru dibuat dengan mode `REVIEW_ONLY`.
2. **F-4:** aturan Rate Limiting Cloudflare untuk `/api/device/*` di dashboard akun.
3. Lanjutkan uji HP fisik dengan nomor uji setelah perangkat tersedia.
4. Putuskan aturan "Tandai selesai" dan kejadian sesudah CSOF (F-5).
