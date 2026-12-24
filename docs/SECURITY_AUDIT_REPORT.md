# JETTYFLOW — Laporan Audit Keamanan (Read-Only, 21-12-2026)

**JETTYFLOW — Jetty Management System** · Dibuat oleh Muhammad Adriansyah Agil Anugrah

| Item           | Isi                                                                                                                                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lingkup        | Kode `dev` @ `ac66fb6`, database Preview `zlwlfngsjnwqhcwslggn` (hanya baca), dan Worker Preview `jettyflow-preview.adriansyahagil97.workers.dev`                                                               |
| Tidak termasuk | Production (`vmiouqpxtkzzdpwumdmb`) tidak disentuh dan tidak dibaca. Pengaturan Supabase Auth tidak bisa dibaca (izin tidak ada). HP Android fisik belum tersedia                                               |
| Metode         | Baca kode; uji lokal pada database sementara; kueri katalog Preview dalam transaksi baca-saja; permintaan HTTP ke Preview yang ditolak sebelum menyentuh database. Bukti lengkap ada di `docs/TEST_EVIDENCE.md` |
| Klaim          | Laporan ini **tidak** menyatakan sistem aman mutlak. Laporan ini memuat risiko yang ditemukan, bukti, dan apa yang belum bisa diperiksa                                                                         |

## 1. Ringkasan eksekutif

- **Tidak ditemukan celah Critical atau High** pada kode dan database Preview yang diperiksa.
- **Lapisan database sudah kuat dan terbukti.**
  - RLS aktif di 30 dari 30 tabel.
  - Semua fungsi SECURITY DEFINER memakai `search_path`.
  - Hak tulis langsung ke tabel sensitif sudah dicabut, sehingga perubahan hanya bisa lewat fungsi yang memeriksa peran.
  - Katalog Preview **identik** dengan isi repo (68/67 fungsi, 54 policy, 41 hak tabel, 322 hak kolom, 17 trigger).
  - Uji lokal 31 skenario matriks peran dan 128 skenario end-to-end lulus semua.
- **Risiko yang tersisa sebagian besar bukan bug kode.** Isinya konfigurasi yang belum diverifikasi, kebijakan yang belum diputuskan, dan celah integritas data operasional:
  - pendaftaran publik masih terbuka;
  - pengaturan Supabase Auth belum dicek;
  - MFA Admin belum ada;
  - tidak ada CI;
  - pemisahan Preview dan Production hanya bergantung pada variabel build Cloudflare;
  - status "Selesai" bisa diberikan tanpa syarat aturan bisnis.

| Tingkat  | Jumlah temuan terbuka |
| -------- | --------------------- |
| Critical | 0                     |
| High     | 0                     |
| Medium   | 6                     |
| Low      | 8                     |
| Info     | 6                     |

## 2. Hasil per area

### A. Autentikasi

| Pemeriksaan                                                            | Temuan                                                                                                                                                                                                                            | Bukti                                                                                        |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Login                                                                  | `supabase.auth.signInWithPassword`. Kata sandi tidak pernah disimpan atau dicatat oleh aplikasi                                                                                                                                   | `src/routes/auth.tsx` baris ±90                                                              |
| Penanganan kata sandi                                                  | Ditangani oleh Supabase Auth. Aplikasi hanya memeriksa panjang minimal 8 di sisi klien                                                                                                                                            | `src/routes/auth.tsx`                                                                        |
| Pendaftaran dan eskalasi hak                                           | Pendaftaran **terbuka untuk umum** (SA-02). Akun baru **tidak mendapat peran** (`handle_new_user` versi 0001 hanya membuat profil). Pengguna tanpa peran terbukti membaca 0 baris di Preview dan tidak bisa memberi dirinya admin | Preview `handle_new_user` (baca); T-16; T-14 no. 22                                          |
| Admin pertama                                                          | Hanya alamat yang ditetapkan, setelah email terverifikasi, dan hanya bila belum ada admin. Preview sudah punya 1 admin                                                                                                            | `drizzle/migrations/0002…sql`                                                                |
| Reset kata sandi                                                       | Pesan seragam ("Jika email terdaftar…"), sehingga tidak membocorkan keberadaan akun                                                                                                                                               | `src/routes/auth.tsx`                                                                        |
| Kebocoran keberadaan akun                                              | Form **daftar** menampilkan "Email ini sudah terdaftar" (SA-09)                                                                                                                                                                   | `src/routes/auth.tsx` baris ±108                                                             |
| Sesi                                                                   | supabase-js menyimpan token di `localStorage` (`persistSession`, `autoRefreshToken`). Logout memakai `signOut()`                                                                                                                  | `src/integrations/supabase/client.ts` baris 70–72; `src/components/app-header.tsx` baris 125 |
| Masa berlaku sesi, brute force, kebijakan kata sandi, konfirmasi email | **Belum diverifikasi**, karena diatur di Supabase Auth dan Management API menjawab 403 `auth_config_read` (SA-03)                                                                                                                 | `docs/TEST_EVIDENCE.md` §4.2                                                                 |

### B. Otorisasi (admin, coordinator, activity_creator, staff)

| Aturan                                                                                                  | Status                                                                     | Bukti                       |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------- |
| Staff hanya baca                                                                                        | Terbukti                                                                   | T-14 no. 1–4; E2E `R-staff` |
| Activity Creator hanya aktivitas miliknya selama aktif                                                  | Terbukti (IDOR tambah, ubah, dan hapus event ditolak)                      | T-14 no. 5–14               |
| Coordinator: Review dan koreksi, tanpa membuka kembali, tanpa data master, tanpa perangkat, tanpa peran | Terbukti                                                                   | T-14 no. 15–20; E2E `R-rpc` |
| Admin penuh, tetapi tidak bisa mengubah pesan asli atau audit log                                       | Terbukti                                                                   | T-14 no. 21, 25–28          |
| Tidak ada eskalasi hak                                                                                  | Terbukti untuk `user_roles` (coordinator dan pengguna tanpa peran ditolak) | T-14 no. 17, 22             |
| Tidak ada akses yang hanya dijaga tampilan                                                              | Terbukti: semua uji dikirim langsung ke API tanpa frontend                 | T-14, T-13                  |

Tidak ada role baru yang dibuat.

### C. Keamanan database

- RLS aktif di 30 dari 30 tabel `public` (Preview).
- Hak `anon` ke tabel adalah 0 untuk data. Fungsi yang boleh dipanggil `anon` hanya 3 fungsi perangkat bertanda tangan HMAC.
- SECURITY DEFINER tanpa `search_path`: 0.
- Tidak ada bucket storage.
- Tidak ada pemisahan data per perusahaan (BBA dan BC). Semua pengguna berperan boleh melihat keduanya. Ini **sesuai** aturan bisnis saat ini, karena belum ada aturan pemisahan per perusahaan.
- Tabel pelacak migration tidak ada di Preview (SA-12). Status migration dibuktikan lewat sidik katalog.
- Satu fungsi bawaan platform `rls_auto_enable()` tidak ada di repo (SA-17, Info).

### D. API dan server

| Pemeriksaan          | Temuan                                                                                                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Validasi sisi server | Semua penulisan lewat fungsi database yang memvalidasi jenis event, waktu, alasan, Gunung, dan peran. Device API memvalidasi metode, ukuran, tanda tangan, umur permintaan, dan nonce                                                             |
| IDOR                 | Ditolak (T-14 no. 5–7)                                                                                                                                                                                                                            |
| Mass assignment      | INSERT langsung ke activities ditolak (T-14 no. 10). Field kejadian yang diselipkan di badan device API diabaikan (E2E N15)                                                                                                                       |
| SQL injection        | PostgREST memakai parameter. Filter injeksi menghasilkan 0 baris tanpa error 500 (T-14 no. 31)                                                                                                                                                    |
| XSS                  | React meng-escape teks. Satu `dangerouslySetInnerHTML` ada di `src/components/ui/chart.tsx` untuk variabel CSS statis dari konfigurasi, bukan dari data pengguna. Teks pesan WhatsApp ditampilkan sebagai teks. CSP belum membatasi skrip (SA-07) |
| CSRF                 | Tidak relevan untuk API data, karena token dikirim di header `Authorization`, bukan cookie. Device API memakai HMAC                                                                                                                               |
| Rate limiting        | Device API: nonce, umur 5 menit, dan kunci pemasangan global (F-4, SA-08). RPC milik pengguna login tidak dibatasi (SA-13). Login dibatasi Supabase Auth (belum diverifikasi)                                                                     |
| Replay               | Nonce dipakai ulang → 409 (E2E D4)                                                                                                                                                                                                                |
| Kiriman ganda        | `content_hash` unik, status DUPLICATE, dan indeks unik event (E2E D1–D5)                                                                                                                                                                          |
| Pesan error          | Kode singkat (`FORBIDDEN`, `EVENT_TYPE_INVALID`). PostgREST menampilkan nama tabel pada `permission denied` (SA-18, Info)                                                                                                                         |

### E. Rahasia dan environment

- Riwayat Git semua branch tidak berisi kunci rahasia (T-21).
- Bundle Preview hanya memuat URL Preview dan kunci publik (T-20).
- Build lokal tidak berisi service role (T-21).
- `.env` yang di-commit menunjuk ke **Production** (ID dan kunci publik). Preview hanya benar karena variabel build di Cloudflare menimpanya (SA-05).
- Klien admin `client.server.ts` (service role) ada di repo, tetapi **tidak diimpor** kode aplikasi.

### F. Integritas data operasional

| Aturan                                              | Status                                                                                                    | Bukti                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Pesan asli tidak bisa diubah                        | Terbukti (admin pun ditolak)                                                                              | T-14 no. 25, 28; trigger `protect_message_original` |
| Waktu terima ≠ waktu kejadian                       | Ya (`received_at`, `sent_at`, `occurred_at`)                                                              | Skema 0000/0005                                     |
| Pesan asli tertelusur                               | Ya, di database (`message_id`, `source_text`, `activity_message_links`). Tampilan belum menautkan (UX-05) | Data Preview §3.4                                   |
| Pesan ganda tidak membuat event ganda               | Terbukti                                                                                                  | E2E D1–D5                                           |
| Koreksi punya jejak audit                           | Ya (trigger `audit_row`, alasan wajib untuk koreksi BG/ARV, catatan wajib untuk Ubah/Tolak)               | `dbtest_review`, T-14 no. 26–27                     |
| Data tidak jelas → Review                           | Ya                                                                                                        | `dbtest_guard*`, `guard_corpus`                     |
| AI tidak memutuskan                                 | Pembaca AI **nonaktif**. Semua aturan dihitung deterministik di SQL dan TS                                | `claude-reader.ts`                                  |
| Tanggal, jam, Gunung, Cargo, Draft tidak ditebak    | Ya untuk event. Cargo dan Draft belum dibaca dari pesan sama sekali                                       | Gap analysis BR-M                                   |
| Perubahan event tidak merusak DAR                   | DAR selalu disusun ulang dari data tersimpan                                                              | `daily-report.test.ts`                              |
| Hak akses berlaku di semua jalur                    | Ya: UI, RPC langsung, PostgREST langsung, device API                                                      | T-13, T-14                                          |
| **Status Selesai tanpa syarat**                     | **Celah** (SA-01)                                                                                         | Preview: `UJI BG 05` COMPLETED dengan 1 event       |
| **Urutan Stop/Continue janggal tidak masuk Review** | **Celah** (SA-04)                                                                                         | Gap analysis BR-L-06                                |

### G. Ringkasan uji keamanan

Lihat `docs/TEST_EVIDENCE.md`. Semua skenario yang diminta sudah diuji di lokal. Pengujian di Preview hanya berupa baca dan penolakan HTTP. Tidak ada uji destruktif.

## 3. Daftar temuan

| ID    | Tingkat | Area            | Temuan                                                                                                                                                                                                                            | Bukti                                                                                    | Status                                                       |
| ----- | ------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| SA-01 | Medium  | Integritas data | Coordinator/Admin bisa menandai aktivitas **Selesai** (COMPLETED) tanpa CSOF, laporan muatan, dan Final Draft. Ini bertentangan dengan aturan FINAL                                                                               | `set_activity_status` (0004 baris 239–256); Preview `UJI BG 05` COMPLETED dengan 1 event | Terbuka. Perlu keputusan OQ-02                               |
| SA-02 | Medium  | Autentikasi     | Pendaftaran publik terbuka, padahal kebijakannya undangan saja (AUTH-01). Dampak teknis kecil, karena akun baru tidak punya peran dan membaca 0 baris                                                                             | `src/routes/auth.tsx`; T-16                                                              | Terbuka. Perlu keputusan pemilik dan perubahan Supabase Auth |
| SA-03 | Medium  | Autentikasi     | 11 pengaturan Supabase Auth **belum diverifikasi** (AUTH-02), misalnya konfirmasi email, panjang kata sandi, masa sesi, rate limit, URL redirect, dan kebocoran kata sandi. MFA Admin belum ada (AUTH-03)                         | Management API 403 `auth_config_read`                                                    | NOT VERIFIED                                                 |
| SA-04 | Medium  | Integritas data | Jalur otomatis tidak memeriksa urutan Stop/Continue. Continue tanpa Stop terbuka tetap tercatat, dan downtime bisa dihitung dari pasangan yang janggal                                                                            | `0005`/`0008` tanpa cek urutan; `activities.ts` `deriveLoadingPauses`                    | Terbuka. Perlu migration                                     |
| SA-05 | Medium  | Konfigurasi     | `.env` di repo menunjuk ke Production. Preview benar hanya karena variabel build Cloudflare. Tidak ada pemeriksaan otomatis, jadi salah konfigurasi build bisa membuat Preview menulis data uji ke Production                     | Build lokal memuat host `…lovable.cloud` (Production); bundle Preview memuat `zlwlf…`    | Terbuka                                                      |
| SA-06 | Medium  | Proses          | Tidak ada CI. Test dan cek di atas tidak dipaksa berjalan sebelum merge dan deploy (P-04)                                                                                                                                         | Tidak ada folder `.github`                                                               | Terbuka. Perlu persetujuan (kuota GitHub Actions)            |
| SA-07 | Low     | Browser         | CSP belum punya `script-src`/`default-src` (T3-11). Token sesi ada di `localStorage`, jadi bila suatu saat ada XSS, dampaknya lebih besar                                                                                         | Header Preview (T-17)                                                                    | Terbuka                                                      |
| SA-08 | Low     | Ketersediaan    | Kunci pemasangan HP global bisa dipicu orang luar (30 kode salah per 10 menit), sehingga pemasangan HP baru tertunda (F-4)                                                                                                        | `ingest_device_pair`                                                                     | Terbuka. Perlu rate limit Cloudflare (persetujuan)           |
| SA-09 | Low     | Autentikasi     | Form daftar membocorkan bahwa sebuah email sudah terdaftar                                                                                                                                                                        | `src/routes/auth.tsx`                                                                    | Terbuka                                                      |
| SA-10 | Low     | Integritas data | Kotak "Pesan uji" di Pesan Masuk tercentang bawaan (UX-04), sehingga pesan asli bisa tersimpan sebagai uji dan ikut terhapus bila data uji dibersihkan. Catatan: penghapusan hanya mungkin untuk perangkat uji yang sudah dicabut | `src/components/intake/intake-page.tsx` `useState(true)`                                 | Terbuka                                                      |
| SA-11 | Low     | Integritas data | Pada satu jalur perangkat REVIEW_ONLY, tugas Review untuk ETA tidak mencantumkan alasan `RENCANA_BUKAN_KEJADIAN`. Pesan tetap tidak menjadi event (G-03)                                                                          | Uji Preview 20-12 (63/64)                                                                | Terbuka. Perlu migration kecil                               |
| SA-12 | Low     | Operasional DB  | Preview tidak punya tabel pelacak migration. Status migration hanya bisa dibuktikan lewat sidik katalog, sehingga ada risiko selisih antara repo dan database ke depan                                                            | T-15                                                                                     | Terbuka                                                      |
| SA-13 | Low     | Ketersediaan    | RPC milik pengguna login (`submit_incoming_message`, `apply_message_extraction`) tanpa batas laju. Hanya operator berperan yang bisa memanggilnya                                                                                 | Kode 0005                                                                                | Terbuka. Risiko diterima sementara                           |
| SA-14 | Low     | Dependensi      | `esbuild` (moderate) lewat `drizzle-kit` dan alat dev. Tidak ada di runtime (T3-06b)                                                                                                                                              | `bun audit`                                                                              | Terbuka. Perlu persetujuan menghapus paket                   |
| SA-15 | Info    | Data Preview    | Aktivitas `PRIMA SAKTI 31` (dibuat manual oleh admin 19-12) tidak bertanda `[UJI]`, sehingga bisa dikira data nyata                                                                                                               | Preview §3.3                                                                             | Catatan                                                      |
| SA-16 | Info    | Sisa kode       | `lovable-error-reporting.ts`, `previewAuthStorage.ts`, dan `client.server.ts` adalah sisa template Lovable dan tidak aktif di workers.dev (P-03)                                                                                  | Kode                                                                                     | Catatan                                                      |
| SA-17 | Info    | DB              | `rls_auto_enable()` adalah bawaan platform dan tidak ada di repo                                                                                                                                                                  | T-15 §4.1                                                                                | Catatan                                                      |
| SA-18 | Info    | API             | Pesan error PostgREST menyebut nama tabel                                                                                                                                                                                         | T-14                                                                                     | Catatan                                                      |
| SA-19 | Info    | Android         | `BootReceiver` diekspor dan hanya merespons siaran sistem (T3-09). Aplikasi dibekukan sampai uji HP fisik                                                                                                                         | `android/`                                                                               | Catatan                                                      |
| SA-20 | Info    | Lint            | 1.194 temuan format di file bawaan Lovable/generate. Tidak ada temuan logika                                                                                                                                                      | T-04                                                                                     | Catatan                                                      |

## 4. Temuan lama yang sudah tertutup (diverifikasi ulang)

| ID lama             | Isi                                                  | Bukti verifikasi ulang 21-12                                                                                       |
| ------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| F-1                 | Bacaan palsu lolos ke linimasa                       | `dbtest_guard` 37/0, `guard_corpus` 151/0 (51 palsu dihentikan), 0008 aktif di Preview (penanda dan sidik identik) |
| T3-12               | ETA disamarkan                                       | `dbtest_guard_deep` 49/0                                                                                           |
| T3-10               | INSERT langsung dengan metadata palsu                | Hak INSERT tidak ada di 322/41 hak Preview; T-14 no. 25, 28                                                        |
| T3-05               | TRUNCATE/TRIGGER/REFERENCES untuk anon/authenticated | 41 hak tabel Preview = repo                                                                                        |
| T3-02 / P-01        | Header keamanan, HTTPS                               | T-17                                                                                                               |
| Mode AUTO perangkat | Terkunci                                             | Preview `device_auto_mode = {"allowed": false}`; E2E `AUTO_MODE_LOCKED`                                            |

## 5. Yang belum bisa diperiksa (NOT VERIFIED)

1. Pengaturan Supabase Auth Preview dan Production (izin `auth_config_read` tidak ada). Daftar 11 butir yang harus diperiksa pemilik ada di `docs/JETTYFLOW_SECURITY_AUDIT.md` §5.
2. Login dan layar setelah login di Preview (tidak ada kredensial; memang tidak boleh diminta).
3. Production: struktur, migration, dan data (tidak diizinkan).
4. Uji tulis di Preview (dilarang). Penggantinya kesetaraan katalog dan uji lokal.
5. Android di HP fisik.
6. Pengaturan akun Cloudflare: variabel build, akses akun, rate limiting (tidak diizinkan diubah dan tidak dibaca).
