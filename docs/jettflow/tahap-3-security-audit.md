# Tahap 3: Audit keamanan menyeluruh + penutupan F-1 (migration 0008)

Tanggal: 20-12-2026 (WITA). Branch: `feature/f1-security-tahap3`, dibuat dari `dev` (`c99d570`).
**Belum digabung ke `dev`.** Migration 0008 **hanya diuji di PostgreSQL lokal sementara**. Preview dan
Production tidak diubah.

## 1. Status

**BELUM LULUS PENUH.** Tidak ada temuan Critical atau High yang terbuka di kode aplikasi. Namun F-1
(Medium) baru benar-benar tertutup setelah 0008 dijalankan di database Preview. Langkah itu menunggu
persetujuan pemilik. Beberapa temuan Low dan Info masih terbuka (bagian 4 dan 5).

## 2. F-1: pembacaan dari pemanggil melewati pembaca aturan

**Akar masalah.** Ada dua fungsi database yang menerima hasil bacaan (readings) dari pemanggil:

- `apply_message_extraction(p_message_id, p_reader, p_items)`, dipakai operator;
- `ingest_device_push(…, p_readings)`, dipakai HP penerima yang sudah ditandatangani.

`_apply_extraction_item` (0005) hanya memeriksa beberapa hal: kutipan dan nilai ada di pesan, format
jam, tanggal valid, serta perusahaan, jetty, dan aktivitas cocok. Fungsi itu tidak memeriksa apakah
kalimatnya sebenarnya rencana, ETA, antre, atau pertanyaan. Pemanggil yang memanggil RPC langsung
(tanpa aplikasi) bisa mengirim pembacaan "yakin" untuk pesan "ETA arrival 18:00", dan event aktual
ikut tercatat.

**Perbaikan: `docs/jettflow/proposed-migrations/0008_reading_guard.sql`.**

1. `_reading_guard(pesan, bacaan)` di database menjalankan ulang aturan pembaca rules-v2 atas teks
   pesan asli. Bacaan dikirim ke Review Queue bila ditemukan salah satu kondisi berikut:
   - kata rencana atau perkiraan pada baris bukti atau judul di atasnya;
   - kata menunggu, belum, atau antre;
   - kalimat tanya;
   - kata kejadian tidak ada di bukti; lepas sandar dianggap A/S; "lepas" tanpa jetty dianggap CSOF;
   - jam tidak tertulis, tidak pasti (pagi/malam), atau berupa rentang;
   - tanggal tidak tertulis, lebih dari satu, tidak cocok, atau kata hari relatif;
   - waktu kejadian lebih dari 5 menit sesudah pesan dikirim;
   - ARV tidak di jetty atau tanpa jetty;
   - nama tongkang mirip dengan tongkang aktif;
   - alasan stop berisi kata rencana.
2. Fungsi 0005 diganti nama menjadi `_apply_extraction_item_unguarded`. Fungsi baru
   `_apply_extraction_item` menjalankan penjaga dulu. Bila ada alasan, bacaan masuk Review Queue
   beserta kode alasannya dan tidak ada yang ditulis ke event.
3. HP penerima: perangkat baru otomatis **REVIEW_ONLY** (mode bayangan). Mode AUTO ditolak dengan
   `AUTO_MODE_LOCKED` sampai Administrator mengisi `app_settings.device_auto_mode = {"allowed": true}`.
   Perangkat lama yang sudah AUTO juga terkunci (`MODE_BAYANGAN_WAJIB`). ARV dari HP selalu masuk
   Review.
4. Fungsi penjaga dan fungsi internal tidak bisa dipanggil oleh `anon` maupun `authenticated`.
5. Bagian 7 (temuan T3-05): mencabut hak tabel yang berlebihan dan memasang `search_path` tetap pada
   semua fungsi pembantu.

Keputusan manusia lewat Review Queue (`resolve_review_task`) sengaja **tidak** dijaga, karena itu
keputusan orang yang berwenang dan tercatat di audit log.

**Bukti pengujian (PostgreSQL 16 lokal, database sementara):**

| Pengujian                                                                                      | Hasil                                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 0008 dijalankan 2×, rollback 2×, dijalankan lagi                                               | tanpa error                                                                    |
| Kompatibilitas data lama: hash tabel activities, events, messages, reviews, sequences, devices | sama persis sebelum, sesudah apply 2×, sesudah rollback 2×, sesudah apply lagi |
| `dbtest_guard.sql` (serangan F-1 f1–f12, kunci mode HP, ARV dari HP, hak akses)                | 37/37                                                                          |
| `guard_corpus.ts`: 80 bacaan yakin dari korpus pembaca harus lolos                             | 80 lolos, 0 terblokir keliru                                                   |
| `guard_corpus.ts`: 20 serangan F-1 (ETA, rencana, antre, tanya, dll.)                          | 20/20 dihentikan                                                               |
| `guard_corpus.ts`: 49 bacaan ragu yang dipalsukan menjadi "yakin"                              | 49/49 dihentikan                                                               |
| `dbtest.sql` (Daily Activity, 0004) dengan 0008                                                | 80/80                                                                          |
| `dbtest_review.sql` (Review Queue, 0006) dengan 0008                                           | 23/23                                                                          |
| `parser_pipeline.ts` (pembaca asli → database → laporan) dengan 0008                           | 71/71                                                                          |
| Setelah rollback: `dbtest_intake` / `dbtest_device` / `dbtest_review`                          | 59/59, 49/49, 23/23                                                            |

`dbtest_intake.sql` dan `dbtest_device.sql` ditulis untuk 0005–0007. Keduanya memakai bacaan buatan
tangan yang tidak pernah dihasilkan pembaca asli: tanggal yang tidak tertulis di pesan, jam sesudah
waktu kirim, dan HP otomatis. Dengan 0008, bacaan itu dihentikan penjaga (`dbtest_intake` 32/59;
`dbtest_device` berhenti di langkah pertama `AUTO_MODE_LOCKED`). Ini perubahan yang memang disengaja.
Ekspektasi tes **tidak** diubah. Menulis ulang kedua tes itu dengan bacaan realistis tercatat sebagai
pekerjaan terbuka.

## 3. Temuan Tahap 3 yang sudah diperbaiki (di branch ini)

| ID     | Risiko                | Temuan                                                                                                                                                                                                                                                                                                    | Perbaikan                                                                                                                                                                                         | File                                                                            |
| ------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| T3-01  | Medium                | `/share` adalah link biasa (GET). Halaman web atau link chat mana pun bisa membukanya dengan teks pilihan penyerang. Teks itu langsung diproses atas nama operator yang sedang login, sehingga pesan palsu yang rapi bisa membuat event.                                                                  | Pesan dari Bagikan ditampilkan dulu dan baru diproses setelah satu ketukan **"Proses pesan ini"**. Tidak perlu mengetik ulang.                                                                    | `src/components/intake/intake-page.tsx`, `src/test/intake-page.test.tsx`        |
| T3-02  | Low                   | Belum ada header keamanan browser, sehingga halaman bisa dibingkai situs lain (clickjacking tombol).                                                                                                                                                                                                      | Semua respons kini membawa `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, dan HSTS. Sudah dicek pada build Worker lokal.                  | `src/server.ts`, `src/test/security-headers.test.ts`                            |
| T3-04  | Low                   | ID aktivitas dari address bar dimasukkan ke ekspresi filter PostgREST pada riwayat perubahan, sehingga link rekayasa bisa mengubah filter. Data tetap dibatasi RLS.                                                                                                                                       | Hanya UUID asli yang dipakai.                                                                                                                                                                     | `src/lib/activity-api.ts`, `src/test/change-log-query.test.ts`                  |
| T3-05  | Low                   | Hak tabel bawaan Supabase TRUNCATE/TRIGGER/REFERENCES pada `berthing_sequences` dan `ai_usage_daily` masih dimiliki `anon` dan `authenticated` (terlihat juga di Preview, dicek baca-saja). Hak ini tidak bisa dipakai lewat API saat ini. Beberapa fungsi pembantu juga belum punya `search_path` tetap. | Dicabut di 0008 bagian 7, dan `search_path` dipasang.                                                                                                                                             | `0008_reading_guard.sql` (+ `_down`)                                            |
| T3-06  | High (dependensi dev) | `bun audit`: `ws` (High, DoS), `semver` ×2 (Moderate), `minimatch` (Low). Semuanya hanya dipakai alat build atau tes, tidak masuk Worker.                                                                                                                                                                 | Diperbarui di `bun.lock` dalam rentang versi yang sama (`ws 8.23.0`, `semver 6.3.2/7.8.6`, `minimatch 11.0.10`).                                                                                  | `bun.lock`                                                                      |
| F-1 UI | –                     | Form perangkat baru masih default AUTO.                                                                                                                                                                                                                                                                   | Default REVIEW_ONLY, keterangan kunci, pesan `AUTO_MODE_LOCKED`, label Indonesia untuk kode alasan penjaga. Tes perangkat diubah karena aturan pemilik (REVIEW_ONLY), bukan untuk meloloskan tes. | `devices-page.tsx`, `device-api.ts`, `intake/types.ts`, `devices-page.test.tsx` |

## 4. Temuan yang masih terbuka

| ID          | Risiko                  | Temuan                                                                                                                                                                                                                                                                                                                                          | Rencana                                                                                     |
| ----------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| F-1         | Medium                  | Tertutup di kode (0008), tetapi belum aktif di Preview.                                                                                                                                                                                                                                                                                         | Jalankan 0008 di Preview **setelah disetujui**.                                             |
| F-4         | Low (turun dari Medium) | Worker belum membatasi permintaan per IP. Pembatasan di Worker saja juga tidak cukup, karena API Supabase bisa dipanggil langsung dengan kunci publik. Perlindungan yang sudah ada di database: tanda tangan diperiksa paling awal, batas per perangkat (`RATE_LIMITED`), dan penguncian kode pasangan (`PAIRING_LOCKED`).                      | Opsional: Cloudflare Rate Limiting binding (lihat bagian 5).                                |
| T3-03       | Low                     | Belum ada CI (GitHub Actions). Tes hanya dijalankan manual oleh developer.                                                                                                                                                                                                                                                                      | Perlu persetujuan (bagian 5).                                                               |
| T3-06b      | Moderate (dev)          | `esbuild 0.18.20` lewat `drizzle-kit`. Celahnya hanya di server pengembangan esbuild, yang tidak dipakai. Versi tertahan oleh paket induknya.                                                                                                                                                                                                   | Tunggu pembaruan `drizzle-kit`.                                                             |
| T3-07       | Info                    | Pengaturan Supabase Auth (pendaftaran terbuka, konfirmasi email, panjang password, perlindungan password bocor) **tidak bisa dibaca** dengan kredensial saat ini (`auth_config_read` tidak ada). Akun tanpa peran tidak bisa membaca data apa pun (RLS `has_any_role`). Admin pertama hanya untuk email yang ditetapkan dan sudah dikonfirmasi. | Pemilik memeriksa di dashboard (bagian 5).                                                  |
| T3-08       | Info                    | Sesi login disimpan di localStorage (bawaan supabase-js). Risikonya hanya muncul bila ada XSS. Tidak ditemukan celah XSS: React melakukan escape, dan satu-satunya `dangerouslySetInnerHTML` adalah komponen grafik shadcn dengan konfigurasi dari kode.                                                                                        | Diterima. Ditinjau lagi bila CSP penuh dipasang.                                            |
| T3-09       | Low                     | Aplikasi Android: `BootReceiver` diekspor tanpa izin, sehingga aplikasi lain bisa memicu sinkronisasi. Tidak ada data yang bocor.                                                                                                                                                                                                               | Tidak diubah, karena aplikasi Android dibekukan sampai uji HP fisik. Diperbaiki sesudahnya. |
| T3-10       | Low                     | Operator bisa INSERT langsung ke `incoming_messages` (melewati `submit_incoming_message`) dan mengisi metadata seperti `channel` atau `device_id`. Akibatnya hanya catatan sumber yang menyesatkan, karena penjaga 0008 tetap berlaku. Aplikasi tidak memakai INSERT langsung.                                                                  | Cabut hak INSERT di migration berikutnya (perlu persetujuan migration).                     |
| T3-11       | Low                     | CSP penuh (script/style) belum dipasang. Skrip inline SSR perlu dipetakan dulu.                                                                                                                                                                                                                                                                 | Tahap berikutnya.                                                                           |
| F-5         | Info                    | Event masih diterima setelah CSOF.                                                                                                                                                                                                                                                                                                              | Keputusan spesifikasi pemilik.                                                              |
| F-6         | Info                    | ID proyek Production ada di `.env` (hanya kunci publik, bukan rahasia).                                                                                                                                                                                                                                                                         | Diterima.                                                                                   |
| Data BBA/BC | Info                    | Peran berlaku global: setiap peran melihat kedua perusahaan.                                                                                                                                                                                                                                                                                    | Sesuai desain saat ini. Pemilik memutuskan bila perlu dipisah.                              |

## 5. Yang memerlukan persetujuan pemilik

1. **Menjalankan 0008 di database Preview.** Langkahnya: snapshot baca-saja sebelum dan sesudah,
   apply 2×, lalu uji serangan F-1 di Preview. Rollback sudah disiapkan (`0008_reading_guard_down.sql`).
2. **Rate limit Cloudflare (F-4).** Tambah binding `ratelimits` di `wrangler.jsonc` dan pemeriksaan di
   `/api/device/*`. Ini mengubah konfigurasi eksternal Cloudflare. Fitur ini tersedia di paket gratis,
   tapi tetap perlu izin.
3. **CI GitHub Actions (T3-03).** Menjalankan tes, cek tipe, lint, dan build di setiap push. Ini memakai
   kuota menit GitHub Actions (repo privat: kuota gratis bulanan).
4. **Cek pengaturan Supabase Auth Preview (T3-07)** di dashboard oleh pemilik. Yang perlu dicek:
   - pendaftaran (Allow new users to sign up) sesuai kebutuhan;
   - konfirmasi email aktif;
   - panjang password minimal 8;
   - perlindungan password bocor aktif;
   - Site URL / Redirect URL hanya domain Preview.
5. **Migration lanjutan T3-10** (cabut INSERT langsung `incoming_messages`).

## 6. Cakupan audit

- **Autentikasi dan sesi:**
  - login lewat Supabase Auth; rute `_authenticated` memeriksa `getUser()`;
  - admin pertama dikunci ke email yang ditetapkan dan sudah dikonfirmasi;
  - `has_role` hanya menjawab untuk diri sendiri atau admin.
- **Otorisasi, RLS, dan IDOR:**
  - 30/30 tabel memakai RLS (lokal, dan Preview dicek baca-saja: 0 tabel tanpa RLS);
  - setiap kebijakan memakai `has_any_role`, `is_operator`, `is_reviewer`, atau `has_role(admin)`;
  - semua penulisan event lewat fungsi SECURITY DEFINER dengan pemeriksaan peran;
  - semua fungsi DEFINER punya `search_path` tetap;
  - yang bisa dipanggil `anon` hanya `ingest_device_{pair,config,push}` (ditandatangani HMAC dan
    diperiksa di database) dan `norm_name`.
- **Endpoint:**
  - `/api/device/{pair,config,push}`: batas ukuran body, validasi header, 405 untuk metode lain,
    tanpa log isi pesan;
  - `/share`: lihat T3-01;
  - halaman lain dirender dengan data dari RLS.
- **SQL injection:**
  - tidak ada SQL dinamis dari input (satu `format(%I)` di 0004 hanya memakai nama dari katalog);
  - klien memakai query berparameter supabase-js; satu filter string diperbaiki (T3-04).
- **XSS:** tidak ada sink berbahaya (lihat T3-08).
- **Validasi input:** zod di form; batas panjang pesan; validasi ulang di database (0005 + 0008).
- **HTTPS:** `workers.dev` berada di TLD `.dev` yang masuk daftar HSTS preload. HSTS kini juga dikirim
  sebagai header.
- **Rahasia:**
  - repo dan seluruh riwayat git dipindai (service_role, sb_secret, private key, token GitHub,
    Anthropic, AWS, Slack): **tidak ada rahasia**, hanya kunci publik (publishable);
  - keystore Android tidak ada di repo.
- **SCA:** `bun audit` (lihat T3-06).
- **SAST:**
  - semgrep tidak bisa dipakai, karena registry aturannya diblokir jaringan;
  - diganti tinjauan terarah dengan grep (SQL dinamis, sink XSS, redirect, filter string).
- **DAST:**
  - pemeriksaan pasif saja: header GET di Preview dan di build Worker lokal;
  - **tidak ada serangan aktif ke Preview**.
- **CI/CD dan konfigurasi Claude:**
  - repo tidak memiliki `.github/workflows`, `CLAUDE.md`, `.claude/` (skills, hooks), atau `.mcp.json`;
    instruksi agen hanya ada di `AGENTS.md`;
  - skrip `package.json` aman, tanpa skrip lifecycle atau `trustedDependencies`;
  - `bunfig.toml` menahan paket berumur < 24 jam (pelindung rantai pasok).

## 7. Hasil pemeriksaan kode

| Pemeriksaan                                                                | Hasil                   |
| -------------------------------------------------------------------------- | ----------------------- |
| Vitest (seluruh tes aplikasi)                                              | 319/319 lulus (23 file) |
| TypeScript `tsc --noEmit`                                                  | bersih                  |
| ESLint + Prettier (file yang berubah)                                      | bersih                  |
| Build (`bun run build`, Worker Cloudflare)                                 | berhasil                |
| Header keamanan pada build Worker lokal (`/auth`, `/`, `/api/device/push`) | semua header ada        |

## 8. Keamanan pekerjaan

- `main` dan Production tidak disentuh.
- Tidak ada migration yang dijalankan di Preview maupun Production.
- Data Preview tidak diubah; hanya query metadata baca-saja.
- AI dan API berbayar tetap mati.
- Tidak ada rahasia yang dicetak.
- Branch fitur **belum** digabung ke `dev`, sehingga Cloudflare Preview belum berubah.
