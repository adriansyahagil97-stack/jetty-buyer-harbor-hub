# JETTYFLOW — Merge ke `dev` dan Migration 0008 di Preview

Tanggal: 20-12-2026 (WITA). Dijalankan atas persetujuan pemilik ("APPROVAL — JETTYFLOW MERGE & PREVIEW MIGRATION 0008").
Production (`vmiouqpxtkzzdpwumdmb`) dan branch `main` (`119b0e6`) **tidak disentuh**.

## 1. Ringkasan

| Tahap                     | Hasil                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1. Push laporan           | `5ea431e` di `feature/improvement-program` (tanpa secret)                                               |
| 2. Merge ke `dev`         | `5244905` → `4793d45` → `c045a7e` (`--no-ff`), Vitest 336/0/0, `tsc`, lint, build bersih; push berhasil |
| Deployment Preview        | Live ±1 menit setelah push (kode baru terbukti ada di aset Preview)                                     |
| 3. Migration 0008 Preview | Dijalankan 2× (18:24 WITA), hasil kedua identik dengan pertama; tepat 15 hak akses dicabut              |
| Uji keamanan Preview      | 63 dari 64 sesuai harapan; 1 yang tidak sesuai bukan celah, dicatat sebagai temuan G-03 (Low)           |
| Data historis             | Tidak berubah (28 dari 30 tabel identik; 2 tabel bertambah 1 baris sesuai rancangan)                    |
| Data uji                  | Tidak ada yang tersimpan: semua uji berjalan dalam satu transaksi yang selalu dibatalkan                |

## 2. Merge ke `dev`

| Langkah                                 | Bukti                                                                                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Basis                                   | `dev @ c99d570`, `main @ 119b0e6`                                                                                                                                                       |
| Urutan                                  | `feature/f1-security-tahap3 @ 9499107` → `feature/ui-foundation @ 371b943` → `feature/improvement-program @ 5ea431e`                                                                    |
| Konflik                                 | Tidak ada                                                                                                                                                                               |
| Migration 0008 sama dengan yang diaudit | `git diff 9499107 HEAD -- docs/jettflow/proposed-migrations` kosong; sha256 `1a0a0542…3fc32` sama                                                                                       |
| Kode Android                            | 0 file `android/` berubah sejak `c99d570`                                                                                                                                               |
| Vitest                                  | 336 lulus, 0 gagal, 0 dilewati (24 file)                                                                                                                                                |
| Typecheck / lint / build                | `tsc` bersih; ESLint 35 file TS yang berubah: 0 masalah; production build sukses                                                                                                        |
| Push                                    | `c99d570..c045a7e dev -> dev`; `main` tetap `119b0e6`                                                                                                                                   |
| Deployment Preview                      | Judul "JETTYFLOW — Jetty Management System" dan teks kredit (hanya ada di kode baru) tampil di aset live; `/about` 200; `http://` → 308 ke `https://`; HSTS, CSP, X-Frame-Options aktif |

## 3. Migration 0008 di Preview

### Sebelum

- Target: project `zlwlfngsjnwqhcwslggn` (Preview), PostgreSQL 17.12; `_reading_guard` belum ada (tingkat 0007).
- Snapshot baca-saja: jumlah baris + hash isi 30 tabel, hak akses tabel/kolom, fungsi (SECURITY DEFINER, search_path, ACL, hash isi), trigger, policy RLS, status RLS.
- Pemulihan: ekspor lengkap isi 30 tabel (120 baris) ke file lokal sesi kerja sebelum migration; file rollback `0008_reading_guard_down.sql` tersedia (tidak dijalankan).
- Backup otomatis Supabase **tidak dapat diverifikasi**: token kerja tidak punya izin `backups_read`. Pemilik dapat melihatnya di Supabase Dashboard → Database → Backups.

### Perbandingan snapshot

| Bagian                      | Sebelum | Sesudah run 1 | Sesudah run 2 | Keterangan                                                             |
| --------------------------- | ------: | ------------: | ------------: | ---------------------------------------------------------------------- |
| Hak akses tabel             |     476 |           461 |           461 | Tepat 15 dicabut (daftar di bawah), 0 ditambah                         |
| Hak akses kolom (anon/auth) |     368 |           322 |           322 | 46 baris turunan dari 15 pencabutan di atas                            |
| Fungsi `public`             |      52 |            68 |            68 | +16 fungsi baru (semua hanya bisa dijalankan `postgres`), 4 diperbarui |
| Trigger                     |      16 |            17 |            17 | + `protect_message_status` pada `incoming_messages`                    |
| Policy RLS                  |      54 |            54 |            54 | Tidak berubah                                                          |
| Tabel dengan RLS aktif      |   30/30 |         30/30 |         30/30 | Tidak berubah                                                          |
| Isi 28 tabel lain           |       — |       identik |       identik | Hash sama persis                                                       |
| `app_settings`              |       2 |             3 |             3 | + `device_auto_mode = {"allowed": false}` (kunci mode otomatis HP)     |
| `audit_logs`                |      55 |            56 |            56 | + catatan audit untuk baris pengaturan di atas                         |

Run 2 menghasilkan snapshot yang **identik** dengan run 1 (aman dijalankan ulang).

15 hak akses yang dicabut: `INSERT` untuk `authenticated` pada `incoming_messages`, `ai_extractions`, `activity_message_links`;
`TRUNCATE`, `TRIGGER`, `REFERENCES` untuk `anon` dan `authenticated` pada `ai_usage_daily` dan `berthing_sequences`.

Fungsi yang diperbarui: `_apply_extraction_item` (kini lewat penjaga), `ingest_device_create` (bawaan REVIEW_ONLY), `ingest_device_set_mode` (AUTO dikunci), `_intake_reason` (search_path dikunci).

## 4. Uji keamanan Preview

Skrip: `docs/jettflow/db-tests/preview_security_0008.sql`. Semua berjalan dalam **satu transaksi yang selalu diakhiri error yang disengaja**, sehingga akun uji, pesan `[UJI]`, kegiatan, review, perangkat, dan skema bantu tidak pernah tersimpan. Cara ini dibuktikan dulu dengan uji kecil (skema percobaan tidak tersisa).

Akun uji `[UJI]` (admin, koordinator, activity creator, staff) dibuat di dalam transaksi itu; akun pemilik tidak dipakai untuk menulis.

| Kelompok                               | Uji | Hasil | Isi                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------- | --: | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Kunci + pesan valid tetap tercatat     |   5 |   5/5 | Kunci mode otomatis tertutup; ARV, A/S (+HCI/IDS, Commenced Loading otomatis), Stop Loading + alasan, Continue Loading + Gunung                                                                                                                                                                                          |
| F-1 bacaan palsu                       |  11 | 11/11 | ETA sebagai ARV, rencana, antre/belum sandar, di anchorage, jam tidak tertulis, jam tidak pasti, pertanyaan, jenis salah, nama mirip, jam sesudah pesan; tidak ada kegiatan/event/nomor sandar tertulis                                                                                                                  |
| ETA tersamar                           |   5 |   5/5 | Karakter tak terlihat, huruf Sirilik, huruf lebar penuh, "E.T.A"                                                                                                                                                                                                                                                         |
| Banyak kejadian dalam satu pesan       |   2 |   2/2 | Tiap baris diperiksa sendiri; yang valid tercatat, yang palsu ke Review                                                                                                                                                                                                                                                  |
| Replay / duplikat                      |   4 |   4/4 | Pesan sama disimpan sekali; bacaan diulang tidak menambah event; event sama di pesan lain = DUPLICATE; bacaan palsu tidak bisa dicoba ulang                                                                                                                                                                              |
| INSERT langsung dan pemalsuan metadata |  14 | 14/14 | INSERT langsung ke pesan, bacaan, tautan bukti, event: ditolak; teks asli, jam kirim, hasil proses, status: tidak bisa diubah; browser tidak bisa mengaku HP; fungsi internal tertutup; anonim ditolak                                                                                                                   |
| Android REVIEW_ONLY                    |  18 | 17/18 | Perangkat baru REVIEW_ONLY; AUTO ditolak (admin pun, selama terkunci); koordinator/creator/staff/anonim tidak bisa mengubah mode atau pengaturan; push bertanda tangan dengan bacaan pilihan sendiri → semua ke Review, tidak ada yang tercatat; perangkat lama ber-mode AUTO tetap tertahan; tanda tangan salah ditolak |
| Keputusan manusia                      |   4 |   4/4 | Activity creator tidak bisa menyetujui; koordinator bisa; tidak ada event ganda; setiap event `[UJI]` punya tautan pesan sumber                                                                                                                                                                                          |
| Data asli tidak tersentuh              |   1 |   1/1 | Sidik isi seluruh data non-uji sama di awal dan akhir                                                                                                                                                                                                                                                                    |

Riwayat run (tidak disembunyikan):

- Run 1 (18:28 WITA): 61/64. Tiga kegagalan (D15, D16, D18) berasal dari harapan uji yang saya tulis keliru, bukan dari database:
  - D15/D16: mencari tugas Review lewat nama tongkang dan kode `MODE_BAYANGAN_WAJIB`, padahal untuk perangkat REVIEW_ONLY kodenya `MODE_BAYANGAN`. Diganti dengan cara uji lokal yang sudah diaudit (lewat `device_id`, menerima `MODE_BAYANGAN` atau `MODE_BAYANGAN_WAJIB`);
  - D18: mengharapkan kata `SIGNATURE`, padahal penolakan tanda tangan salah memakai `UNAUTHORIZED` (sama dengan uji lokal).
- Run 2 (18:28 WITA): 63/64. Satu yang tidak sesuai, D16, adalah harapan tambahan yang tidak ada di uji lokal → temuan **G-03**.

**G-03 (Low, informasi peninjau):** pesan dari HP dalam mode REVIEW_ONLY langsung masuk Review dengan alasan `MODE_BAYANGAN` saja. Penjaga 0008 tidak ikut menambahkan peringatan seperti `RENCANA_BUKAN_KEJADIAN`. Tidak ada yang tercatat otomatis, dan peninjau tetap melihat teks asli ("ETA arrival 18:00"), tetapi peringatan tertulisnya tidak muncul. Perbaikannya butuh migration baru, jadi **tidak dikerjakan** tanpa persetujuan.

Setelah uji: snapshot Preview **identik** dengan snapshot sesudah migration. Skema bantu 0, akun uji 0, pesan `[UJI]` baru 0. `device_auto_mode.allowed = false`.
Baris `[UJI]` lama (kegiatan `UJI BG 02`, `UJI BG 05`, perangkat "[UJI] Bukti uji otomatis (skrip)" berstatus REVOKED) berasal dari uji 19-12-2026 dan tidak diubah.

Uji aplikasi Preview setelah migration:

- Halaman `/auth`, `/about`, `/dashboard`, `/activities`, `/intake`, `/review`, `/devices`, dan manifest merespons 200. Halaman yang dilindungi mengarahkan ke `/auth` bila belum masuk. Tidak ada error JavaScript di browser.
- API perangkat: tanpa header → 401; tanda tangan palsu → 401; jam kedaluwarsa → 401; JSON rusak → 400; lebih dari 128 KB → 413; GET → 405.
- Akun admin pemilik (baca saja) melihat data yang sama dengan total database: 3 kegiatan, 16 event, 2 review terbuka, 8 pesan. RLS tidak memutus akses aplikasi.

## 5. Risiko yang masih terbuka

| ID      | Risiko                                                                      | Tingkat                  | Rencana                                                 |
| ------- | --------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------- |
| AUTH-01 | Pendaftaran publik masih terbuka (bertentangan dengan kebijakan undangan)   | Wajib sebelum Production | Perlu persetujuan terpisah untuk mengubah Supabase Auth |
| AUTH-02 | 11 pengaturan Supabase Auth belum diverifikasi                              | Wajib sebelum Production | Pemilik memeriksa dashboard                             |
| AUTH-03 | MFA untuk Admin belum dievaluasi                                            | Wajib sebelum Production | Evaluasi + persetujuan                                  |
| SEC-01  | CSP masih bisa diperketat, dependency tooling (`drizzle-kit`), CI belum ada | Wajib sebelum Production | Ditindaklanjuti di branch terpisah                      |
| G-02    | Dashboard baru menampilkan galat ±40 detik saat server mati                 | Low                      | Phase 4                                                 |
| G-03    | Peringatan penjaga tidak ditampilkan untuk pesan HP REVIEW_ONLY             | Low                      | Usulan migration kecil, butuh persetujuan               |
| F-4     | Rate limit API                                                              | Medium                   | Keputusan pemilik                                       |
| AND-01  | Android belum diuji di HP fisik                                             | —                        | HP cadangan; mode otomatis tetap terkunci               |
| BKP-01  | Backup otomatis Supabase Preview belum terverifikasi (izin token)           | Low                      | Pemilik cek di dashboard                                |

Rollback 0008 **tidak** dijalankan dan sebaiknya tidak dijalankan, karena akan membuka kembali celah F-1.
