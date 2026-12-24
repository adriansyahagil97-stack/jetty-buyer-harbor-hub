# JETTYFLOW — Security Hardening Phase 1 (Read-Only Verification)

Tanggal pemeriksaan: 21-12-2026 (WITA, BERAU)
Pemeriksa: Claude Code (peran: Application Security Engineer, Supabase Security, Cloudflare Deployment Security)
Pemilik proyek: Muhammad Adriansyah Agil Anugrah

> Dokumen ini hanya berisi hasil pemeriksaan. Tidak ada perbaikan yang diterapkan.
> Tidak ada nilai secret, kunci, token, atau password yang dicetak di dokumen ini.
> Alamat email pemilik yang ditetapkan sebagai Admin pertama disebut "alamat email pemilik yang ditetapkan".

---

## 1. Executive Summary

Gambaran besar:

- **Hak akses di database sudah kuat.** Role hanya diambil dari tabel `user_roles`, bukan dari metadata akun.
  - Pengguna tidak bisa menaikkan role-nya sendiri.
  - Admin terakhir tidak bisa dihapus.
  - Akun baru tanpa role tidak melihat data apa pun.
  - Semua ini **terbukti dengan uji nyata** di database lokal dan dengan pemeriksaan baca-saja di Preview.
- **Tidak ditemukan secret asli di repository maupun riwayat Git.** Nilai di `.env` adalah kunci publik (publishable), bukan kunci rahasia.
- **Build Preview terbukti memakai database Preview**: bundle yang tayang hanya berisi host Preview.

Yang masih berisiko atau belum bisa dibuktikan:

| No    | Temuan                                                                                                                                                                                     | Level                                              | Status                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | --------------------------------------- |
| SH-01 | Jalur Admin pertama: jika suatu lingkungan **belum punya Admin** dan "Confirm email" **mati**, siapa pun yang mendaftar dengan alamat email pemilik yang ditetapkan langsung menjadi Admin | **High (bersyarat)** di Production, Low di Preview | NOT VERIFIED untuk Production           |
| SH-02 | Pendaftaran publik: UI menyediakan "Daftar"; pengaturan server tidak dapat dibaca                                                                                                          | Medium                                             | NOT VERIFIED (server)                   |
| SH-03 | `.env` ter-commit menunjuk ke Production; build **diam-diam** memakai Production bila variabel Cloudflare hilang                                                                           | Medium                                             | VERIFIED                                |
| SH-04 | Jalur deploy dan migration Production (Lovable, `main`) tidak dapat diverifikasi                                                                                                           | Medium                                             | BLOCKED BY ACCESS                       |
| SH-05 | MFA Admin belum ada di aplikasi; pengaturan MFA Supabase tidak terbaca                                                                                                                     | Medium                                             | VERIFIED (kode) / NOT VERIFIED (server) |
| SH-06 | Backup dan restore belum terbukti                                                                                                                                                          | Medium                                             | BLOCKED BY ACCESS                       |
| SH-07 | Belum ada CI (pemeriksaan otomatis)                                                                                                                                                        | Medium                                             | VERIFIED                                |
| SH-08 | Sesi: token di localStorage, sesi tanpa batas waktu absolut                                                                                                                                | Low                                                | VERIFIED (sebagian)                     |
| SH-09 | Staff dapat membaca seluruh pesan mentah serta nama dan email semua pengguna                                                                                                               | Low (keputusan bisnis)                             | VERIFIED                                |
| SH-10 | Pembatasan laju (rate limit) aplikasi dan RPC belum ada; CSP belum punya `script-src`                                                                                                      | Low                                                | VERIFIED                                |
| SH-11 | Fungsi `has_role` dapat dipanggil oleh semua pengguna yang masuk                                                                                                                           | Low                                                | VERIFIED                                |
| SH-12 | `supabase/config.toml` ter-commit dengan project ref Production                                                                                                                            | Low                                                | VERIFIED                                |
| SH-13 | `rls_auto_enable` dapat dieksekusi `anon` (fungsi bawaan Supabase)                                                                                                                         | Informational                                      | VERIFIED                                |

Kesimpulan:

- Tidak ada temuan **Critical** yang terbukti.
- Satu temuan **High bersyarat** (SH-01). Temuan ini tidak bisa dipastikan aman atau tidak aman tanpa pemilik memeriksa Production.
- **Phase 2 belum dimulai** dan menunggu persetujuan pemilik.

---

## 2. Scope dan batasan

**Diperiksa:**

- Kode di `dev` (`ac66fb6`).
- Riwayat Git seluruh branch.
- Katalog dan data Preview (`zlwlfngsjnwqhcwslggn`), hanya dengan transaksi `set transaction read only`.
- Header HTTP Preview.
- Endpoint Management API Supabase yang tersedia.
- Database PostgreSQL 16 lokal sementara: `jf_p1` dan `jf_p1b`, dibuat dari migration 0000–0008. Server lokal sudah dimatikan kembali.

**Tidak diperiksa (sesuai larangan):**

- Production (`vmiouq…`) tidak disentuh sama sekali.
- Tidak ada perubahan Supabase Auth, Cloudflare, environment variables, RLS, GRANT, schema, atau data.
- Tidak ada akun yang dibuat atau dihapus di Preview atau Production. Akun uji hanya dibuat di database lokal sementara.

**Batasan akses yang ditemui:**

| Sumber                                          | Hasil                                  | Akibat                                                      |
| ----------------------------------------------- | -------------------------------------- | ----------------------------------------------------------- |
| `GET /v1/projects/{preview}/config/auth`        | 403 `auth_config_read`                 | Pengaturan Auth Preview tidak terbaca                       |
| `GET …/database/backups`                        | 403 `backups_read`                     | Status backup tidak terbaca                                 |
| `GET …/api-keys`                                | 403 `api_gateway_keys_read`            | Daftar kunci API tidak terbaca (memang tidak perlu dicetak) |
| `GET …/network-restrictions`, `ssl-enforcement` | 403                                    | Pembatasan jaringan dan SSL database tidak terbaca          |
| `GET /v1/projects`                              | 403 `projects_read`                    | Tidak bisa melihat daftar project, termasuk Production      |
| `https://*.supabase.co/auth/v1/settings`        | Host tidak diizinkan jaringan sesi ini | Pengaturan signup publik dari sisi server tidak terbaca     |
| Dashboard Cloudflare                            | Tidak ada akses                        | Variabel build/runtime Worker tidak terbaca langsung        |
| Lovable / Production                            | Tidak ada akses (dan dilarang)         | Kondisi Production tidak terverifikasi                      |

---

## 3. Kondisi branch dan commit

| Ref           | Commit                          | Catatan                                                                                                    |
| ------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `origin/dev`  | `ac66fb6`                       | Sama dengan audit 21-12; Preview Cloudflare dibangun dari sini                                             |
| `origin/main` | `119b0e6`                       | Commit terakhir oleh `gpt-engineer-app[bot]` (Lovable) 19-12; tidak punya `wrangler.jsonc`; tidak disentuh |
| Lokal         | `docs/preview-audit` dari `dev` | Hanya berisi dokumen audit yang belum di-commit (5 dokumen 21-12 + dokumen ini)                            |

Tidak ada commit, push, merge, atau rebase dalam pekerjaan ini.

---

## 4. Authentication Findings

### 4.1 Status per pertanyaan

| Pertanyaan                                         | Status                                                    | Bukti                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apakah public signup aktif?                        | NOT VERIFIED (server)                                     | UI `src/routes/auth.tsx` baris ~98 memanggil `supabase.auth.signUp` (mode `?mode=daftar`). Satu-satunya akun Preview dibuat lewat pendaftaran sendiri (`invited_at` kosong) pada 19-12, jadi signup **aktif saat itu**. Pengaturan saat ini tidak terbaca (403).                             |
| Bisakah orang tak berwenang membuat akun?          | VERIFIED: bisa membuat akun, tetapi **tanpa hak apa pun** | Lihat uji T1, T15, T16: akun baru tanpa role membaca 0 baris pesan dan 0 profil orang lain. Pemeriksaan Preview 21-12 sebelumnya juga menunjukkan pengguna tanpa role melihat 0 baris di 9 tabel.                                                                                            |
| Ada mekanisme undangan/provisioning?               | VERIFIED: belum ada di aplikasi                           | Tidak ada pemanggilan `inviteUserByEmail` atau admin API di kode aplikasi. `client.server.ts` (service role) tidak diimpor oleh kode aplikasi. Admin hanya bisa memberi role ke akun yang **sudah ada**.                                                                                     |
| Apakah bootstrap Admin aman?                       | **Bersyarat** (SH-01)                                     | Lihat 4.2.                                                                                                                                                                                                                                                                                   |
| Bisa jadi Admin lewat manipulasi request/metadata? | VERIFIED: tidak bisa                                      | T1: `raw_user_meta_data` dan `raw_app_meta_data` berisi `role: admin` menghasilkan 0 role. T6: INSERT ke `user_roles` oleh non-admin ditolak RLS. T7: `is_first_admin_candidate` dan `grant_first_admin` "permission denied". Di Preview, 0 akun memiliki kunci `role` di metadata.          |
| Role diambil dari sumber tepercaya?                | VERIFIED                                                  | Frontend `src/lib/account.ts:22` membaca `user_roles`. Database memakai `has_role` / `is_operator` / `is_reviewer` di RLS dan RPC. Metadata JWT tidak dipakai (grep `app_metadata` / `user_metadata` = 0 di `src`).                                                                          |
| Sesi/token, logout, kedaluwarsa                    | Sebagian VERIFIED (SH-08)                                 | Logout memanggil `supabase.auth.signOut()` dengan scope default `global` (auth-js 2.120.1, `GoTrueClient.js:3442`), sehingga semua sesi pengguna dicabut. Token disimpan di localStorage. Sesi Preview `not_after` = null (tanpa batas absolut). Masa berlaku JWT dan timeout tidak terbaca. |
| Kebocoran informasi di pesan error                 | VERIFIED: rendah                                          | Login: "Email atau kata sandi salah" untuk email tidak dikenal maupun sandi salah. Pendaftaran: "Email ini sudah terdaftar" membocorkan keberadaan akun (SA-09). "Email belum dikonfirmasi" hanya muncul setelah sandi benar.                                                                |

### 4.2 SH-01 — Jalur Admin pertama dan "Confirm email" (High bersyarat)

**Bukti teknis**

- `drizzle/migrations/0002_first_admin_designated_email.sql`: trigger `on_auth_user_verified_first_admin` (`after insert or update of email_confirmed_at on auth.users`) memberi role `admin` bila:
  1. email sama dengan alamat email pemilik yang ditetapkan (huruf besar/kecil dan spasi diabaikan),
  2. `email_confirmed_at` terisi, dan
  3. belum ada satu pun Admin.
- Hasil uji lokal:
  - T2: email pemilik, belum dikonfirmasi → 0 role.
  - T3: setelah dikonfirmasi → `admin`. Ini jalur yang dimaksud dan membutuhkan akses ke kotak masuk.
  - **T10: email pemilik dengan `email_confirmed_at` terisi saat akun dibuat, kondisi yang terjadi bila "Confirm email" dimatikan, dan belum ada Admin → langsung `admin`.**
  - T5: email mirip (`… .evil`) → 0 role, saat Admin sudah ada.

**Kondisi lingkungan**

- Preview:
  - Ada 1 Admin, jadi jalur ini tidak aktif.
  - `confirmation_sent_at` terisi dan konfirmasi terjadi 15 detik setelah pendaftaran. Ini menunjukkan "Confirm email" **aktif** pada 19-12. Pengaturan saat ini tidak terbaca.
- Production: jumlah Admin dan pengaturan "Confirm email" **tidak diketahui**.

**Skenario risiko:** Production belum punya Admin (misalnya pemilik belum pernah mendaftar di sana) dan "Confirm email" dimatikan. Orang yang mengetahui alamat email pemilik mendaftar lebih dulu dengan alamat itu tanpa perlu membuka kotak masuk, lalu menjadi Admin penuh.

**Dampak:** pengambilalihan Admin, yang memberi akses ke:

- pengelolaan role;
- perangkat Android;
- penghapusan data uji;
- semua data operasional.

**Rekomendasi:**

1. Pemilik memeriksa di Production bahwa Admin sudah ada (dan miliknya), dan bahwa "Confirm email" aktif.
2. Setelah Admin pertama terpasang di semua lingkungan, pertimbangkan migration yang mematikan jalur bootstrap ini. Ini Phase 2 dan memerlukan persetujuan.

**Butuh akses/keputusan pemilik:** Ya.

### 4.3 SH-02 — Pendaftaran publik (Medium)

**Bukti:**

- Tombol dan form "Daftar" ada di `src/routes/auth.tsx`.
- Akun Preview yang ada dibuat lewat pendaftaran mandiri.
- Pengaturan server (`disable_signup`) tidak terbaca (403 dan host diblokir).

**Dampak yang tersisa:** akun tanpa role tidak bisa melihat atau mengubah data (VERIFIED). Risiko yang tersisa:

- akun sampah;
- penyalahgunaan pengiriman email konfirmasi atau reset;
- enumerasi email (SA-09);
- digabung dengan SH-01 bila Production belum punya Admin.

**Rekomendasi:** jangan menutup signup sebelum ada cara aman untuk menambah pengguna dan memulihkan Admin. Pilihan:

- pembuatan pengguna lewat "Invite user" di dashboard Supabase oleh pemilik; atau
- fitur undangan di aplikasi yang berjalan di server dengan service role (Phase 2).

Prosedur pemulihan Admin harus ditulis dahulu, misalnya pemilik menambah role lewat SQL Editor dashboard.

**Koreksi atas SA-02 (audit 21-12):** bukti SA-02 sebelumnya hanya kode UI. Status server yang benar adalah **NOT VERIFIED**.

---

## 5. Authorization dan RLS Findings

### 5.1 Pengujian yang membuktikan penolakan (uji nyata)

| Uji                                                         | Lingkungan                  | Hasil                                                                                                                 |
| ----------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| T1 metadata `role: admin` saat daftar                       | Lokal `jf_p1`               | 0 role ✅                                                                                                             |
| T6 non-admin INSERT `user_roles` (admin untuk diri sendiri) | Lokal                       | `new row violates row-level security policy` ✅                                                                       |
| T7 non-admin memanggil fungsi bootstrap                     | Lokal                       | `permission denied` ✅                                                                                                |
| T8 Admin terakhir menghapus role admin-nya                  | Lokal                       | `LAST_ADMIN` ✅                                                                                                       |
| T4a menghapus akun Admin terakhir (cascade)                 | Lokal (superuser, rollback) | `LAST_ADMIN`, ikut tertahan ✅                                                                                        |
| T9 pengguna mengubah kolom `email` di profil sendiri        | Lokal                       | `permission denied for table profiles` (hanya `full_name` yang boleh diubah) ✅                                       |
| T11b Staff UPDATE status pesan                              | Lokal                       | 0 baris berubah (RLS `is_operator`) ✅                                                                                |
| T15/T16 pengguna tanpa role membaca pesan dan profil        | Lokal                       | 0 / 0 ✅                                                                                                              |
| T13/T14 Staff membaca audit log dan role orang lain         | Lokal                       | 0 / 0 ✅                                                                                                              |
| Matriks role 31 skenario (audit 21-12, commit sama)         | Lokal PostgREST + Worker    | 31/31 ditolak sesuai harapan: IDOR creator, Staff tulis, Coordinator ke AUTO/jetty/perangkat, anon, injeksi filter ✅ |
| Preview: anon dan pengguna tanpa role (21-12)               | Preview baca-saja           | anon `permission denied` di 9 tabel; pengguna tanpa role 0 baris ✅                                                   |
| Katalog Preview = katalog lokal (21-12)                     | Preview baca-saja           | identik: 54 policy, 41 table grant, 322 column grant, 17 trigger; RLS 30/30 tabel ✅                                  |

### 5.2 Kebijakan baca data sensitif di Preview (dibaca 21-12, `pg_policies`)

| Tabel                                  | Siapa boleh membaca                         | Catatan                                                                                                                                                                   |
| -------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `incoming_messages`                    | Semua yang punya role (termasuk Staff)      | SH-09. Tulis: INSERT hanya operator dengan `submitted_by = auth.uid()`. UPDATE hanya kolom status, dijaga trigger `protect_message_status` dan `protect_message_original` |
| `profiles`                             | Diri sendiri, atau semua yang punya role    | SH-09. Staff melihat nama dan email semua pengguna (T12: 3 baris)                                                                                                         |
| `audit_logs`                           | `is_reviewer` (Admin, Coordinator)          | Staff dan Activity Creator 0 baris ✅                                                                                                                                     |
| `user_roles`                           | Diri sendiri atau Admin                     | ✅                                                                                                                                                                        |
| `review_tasks`                         | Baca: semua yang punya role; ubah: reviewer | ✅                                                                                                                                                                        |
| `ingest_devices`, `_groups`, `_events` | Admin saja                                  | ✅ `ingest_device_secrets` tidak punya policy baca (tertutup)                                                                                                             |
| `app_settings`                         | Baca: semua yang punya role; ubah: Admin    | ✅                                                                                                                                                                        |

### 5.3 Fungsi (RPC)

- 32 fungsi bisa dipanggil `anon` atau bersifat SECURITY DEFINER untuk `authenticated` (Preview, baca-saja).
- Fungsi yang bisa dipanggil `anon`:
  - `ingest_device_pair/config/push`: dilindungi HMAC dan nonce di dalam fungsi; diuji 55/55 pada 21-12.
  - `norm_name`: fungsi teks murni.
  - `rls_auto_enable`: fungsi event trigger bawaan Supabase (SH-13).
- Fungsi lain memeriksa role di dalam fungsi. Contoh: `reserve_ai_reading`, `record_ai_usage` dan `fill_activity_gaps` memanggil `raise exception 'FORBIDDEN'` bila pemanggil bukan operator.
- Tidak ada fungsi SECURITY DEFINER tanpa `search_path` (audit 21-12).
- **SH-11 (Low):** `has_role(uuid, app_role)` dapat dipanggil semua pengguna yang masuk. Siapa pun yang mengetahui UUID seseorang dapat mengecek apakah orang itu Admin. Untuk pengguna tanpa role, UUID orang lain tidak terlihat (profil 0 baris), jadi dampaknya kecil.

### 5.4 Frontend

- Pembatasan menu dan tombol (`can(roles, …)`) hanya untuk tampilan.
- Penegakan yang sebenarnya ada di database. Ini sudah terbukti (5.1), jadi manipulasi frontend tidak membuka akses.

---

## 6. Environment dan Secret Findings

| Item                                      | Status                           | Bukti                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File `.env*` yang di-track Git            | VERIFIED                         | Hanya `.env`, dari commit `f12a441` (17-12, `gpt-engineer-app[bot]`), satu-satunya commit yang mengubahnya. Isinya `SUPABASE_PROJECT_ID`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL` dan versi `VITE_`-nya. Nilainya menunjuk ke **Production**. Kuncinya bertipe `sb_publishable_…` (publik).        |
| `.gitignore`                              | VERIFIED                         | Mengabaikan `.dev.vars`, `.wrangler/`, `*.local`, `.output`. **Tidak** mengabaikan `.env` karena file itu memang sengaja di-track oleh Lovable.                                                                                                                                                       |
| Secret asli di riwayat Git (semua branch) | VERIFIED: tidak ada              | Pencarian pola `sb_secret_`, JWT `eyJ…`, `service_role=…`, `jwt_secret`, password/api key literal: 1 hasil, yaitu baris kode `process.env['SUPABASE_SERVICE_ROLE_KEY']` (nama variabel, bukan nilai). File kunci (`.pem`/`.key`/`.jks`): 0.                                                           |
| Pemakaian secret di server vs browser     | VERIFIED                         | Browser hanya memakai `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`. `client.server.ts` (service role) dan `cron-auth.ts` (`LOVABLE_CRON_SECRET`) **tidak diimpor** oleh kode aplikasi. Kunci perangkat Android hanya disimpan sebagai hash HMAC di tabel tertutup `ingest_device_secrets`. |
| Bundle Preview                            | VERIFIED (21-12, `dev` sama)     | Hanya host `zlwlfngsjnwqhcwslggn.supabase.co` dan kunci `sb_publishable_…` milik Preview.                                                                                                                                                                                                             |
| Rahasia uji lokal                         | VERIFIED                         | `jwt-secret` untuk uji lokal disimpan di file mode 600 di luar repo (`docs/jettflow/db-tests/README.md:87`).                                                                                                                                                                                          |
| `supabase/config.toml` (SH-12)            | VERIFIED                         | Di-track, hanya berisi `project_id` Production. Bukan secret, tetapi perintah Supabase CLI yang dijalankan di repo ini dapat merujuk ke Production.                                                                                                                                                   |
| Rotasi secret                             | Tidak diperlukan oleh temuan ini | Tidak ditemukan secret yang bocor. Tidak ada rotasi yang dilakukan.                                                                                                                                                                                                                                   |

### SH-03 — Fallback diam-diam ke Production (Medium)

- `src/integrations/supabase/client.ts:52-53`: `import.meta.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL`.
- Vite mengisi `VITE_*` dari variabel proses (variabel build Cloudflare) dan, bila tidak ada, dari `.env` yang ter-commit, yaitu **Production**.
- Tidak ada pemeriksaan yang menghentikan build Preview bila hasilnya menunjuk ke Production.
- Bukti 21-12: build lokal tanpa variabel Cloudflare berisi host Production. Build Preview berisi host Preview.

**Skenario:**

- Variabel build Cloudflare terhapus, salah nama, atau project Cloudflare baru dibuat tanpa variabel.
- Preview lalu terhubung ke **database Production** tanpa ada peringatan.
- Pengujian `[UJI]` di Preview kemudian dapat masuk ke data Production.

**Rekomendasi (Phase 2):**

- Tambahkan pemeriksaan saat build: gagal bila host yang dipakai adalah host Production pada build Preview.
- Atau pindahkan nilai Production dari `.env` ke variabel lingkungan Lovable. Ini perlu keputusan, karena `.env` dikelola Lovable.

---

## 7. Preview/Production Isolation Findings

| Pertanyaan                                                               | Status                           | Bukti / catatan                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dev` memakai DB Preview                                                 | VERIFIED (build-time)            | Bundle Preview hanya berisi host Preview. Worker `jettyflow-preview` (`wrangler.jsonc`) tidak berisi nilai Supabase; nilainya dari variabel build Cloudflare.                                                                                                                       |
| Variabel **runtime** Worker (`SUPABASE_URL` untuk API perangkat dan SSR) | NOT VERIFIED                     | `src/lib/device/ingest-server.ts:104` memakai `process.env.SUPABASE_URL` lalu jatuh ke nilai build. Tanpa akses Cloudflare, isi variabel runtime tidak terbaca. Bila kosong, Worker memakai nilai build (Preview), jadi tetap Preview.                                              |
| `main` memakai Production                                                | NOT VERIFIED / BLOCKED BY ACCESS | `main` tidak punya `wrangler.jsonc` dan dideploy oleh Lovable. Tidak ada akses ke Lovable.                                                                                                                                                                                          |
| Build Preview tidak bisa memakai kredensial Production                   | **Tidak terjamin** (SH-03)       | Bergantung pada keberadaan variabel build Cloudflare.                                                                                                                                                                                                                               |
| Fallback diam-diam ke Production                                         | **Ada** (SH-03)                  | Lihat bagian 6.                                                                                                                                                                                                                                                                     |
| Migration Preview tidak bisa ke Production                               | Sebagian                         | Migration 0004–0008 ada di `docs/jettflow/proposed-migrations/` (bukan folder migration Lovable) dan diterapkan manual ke project ref Preview. Kredensial Management API sesi ini ditolak membaca daftar project (403 `projects_read`). Tidak dicoba ke Production karena dilarang. |
| Jalur migration Production (SH-04)                                       | BLOCKED BY ACCESS                | Lovable menerapkan `drizzle/migrations/` (0000–0003) ke Production. Bila suatu saat `dev` digabung ke `main`, kode membutuhkan 0004–0008 yang tidak ada di folder itu: aplikasi Production bisa rusak, dan migration tidak berjalan otomatis.                                       |

---

## 8. Supabase Configuration Findings

| Pengaturan                         | Status                  | Bukti / catatan                                                                                                               |
| ---------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Email/password provider            | VERIFIED (Preview)      | `auth.identities` provider hanya `email`; tidak ada pengguna anonim                                                           |
| Signup publik                      | NOT VERIFIED            | 403 `auth_config_read`; lihat SH-02                                                                                           |
| Email confirmation                 | NOT VERIFIED (saat ini) | Petunjuk tidak langsung: aktif pada 19-12 (konfirmasi 15 detik setelah daftar)                                                |
| Kebijakan password                 | NOT VERIFIED            | Aplikasi hanya memeriksa minimal 8 karakter di klien                                                                          |
| Masa berlaku JWT, timeout sesi     | NOT VERIFIED            | Sesi Preview: `not_after` kosong, `aal1`, 1 refresh token aktif                                                               |
| MFA (SH-05)                        | VERIFIED: belum dipakai | 0 faktor MFA di Preview; kode tidak memanggil `auth.mfa` dan tidak memeriksa `aal2`. Ketersediaan MFA di project NOT VERIFIED |
| Rate limit Auth                    | NOT VERIFIED            | Aplikasi menampilkan pesan bila Supabase mengembalikan "rate limit"                                                           |
| RLS / grants / anon                | VERIFIED                | Bagian 5                                                                                                                      |
| Backup (SH-06)                     | BLOCKED BY ACCESS       | 403 `backups_read`. **Backup aktif: tidak diketahui. Backup berhasil: tidak diketahui. Restore teruji: belum pernah.**        |
| Network restrictions, SSL database | BLOCKED BY ACCESS       | 403                                                                                                                           |

**Daftar periksa untuk pemilik** (dashboard Supabase Preview dan Production → Authentication). Hasilnya belum diisi karena belum diperiksa:

1. Allow new users to sign up (aktif/mati)
2. Confirm email (wajib aktif)
3. Secure email change (aktif)
4. Minimum password length dan password strength
5. Leaked password protection
6. JWT expiry
7. Time-box user sessions / inactivity timeout
8. Single session per user
9. Rate limits (email, sign-in, token refresh)
10. MFA (TOTP) tersedia
11. Site URL dan Redirect URLs (hanya domain JETTYFLOW yang sah)
12. Production: jumlah Admin di `user_roles` (harus ≥ 1 dan milik pemilik)
13. Database → Backups: jadwal dan tanggal backup terakhir yang berhasil

---

## 9. API dan Abuse Protection Findings

| Item                                | Status              | Bukti                                                                                                                                                                            |
| ----------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Autentikasi API perangkat           | VERIFIED            | HMAC per perangkat, nonce anti-replay, kode pairing sekali pakai, perangkat bisa dicabut. Uji `device` 55/55 dan `guard` 37/37 (21-12)                                           |
| Batas ukuran body                   | VERIFIED            | 413 `BODY_TOO_LARGE` di atas 128 KB. Preview negatif 405/405/401/401/400/400/413 (21-12)                                                                                         |
| Mode perangkat                      | VERIFIED            | `device_auto_mode` `{"allowed": false}` di Preview; REVIEW_ONLY dipaksa                                                                                                          |
| CORS                                | VERIFIED            | Preflight `OPTIONS /api/device/push` dari origin asing: tanpa header `Access-Control-Allow-*`, sehingga browser lain tidak bisa memanggilnya. Aplikasi Android tidak terpengaruh |
| Header keamanan                     | VERIFIED            | HSTS (1 tahun), CSP `frame-ancestors 'none'; object-src 'none'; base-uri 'self'`, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy. HTTP → 308 HTTPS      |
| CSP `script-src` (SH-10)            | VERIFIED: belum ada | Bila suatu saat ada celah XSS, CSP tidak membatasi skrip                                                                                                                         |
| Rate limit RPC dan aplikasi (SH-10) | VERIFIED: belum ada | Pengguna yang sudah masuk dapat memanggil RPC berulang kali. Dibatasi oleh role dan validasi. Satu-satunya rate limit nyata adalah penguncian pairing (F-4)                      |
| Pesan error                         | VERIFIED            | Error PostgREST menyebut nama tabel (SA-18, Low)                                                                                                                                 |

**Skenario penyalahgunaan realistis** (tidak dijalankan terhadap Production):

1. Orang luar mendaftar massal: akun sampah dan email konfirmasi berlebihan. Tidak ada akses data (SH-02).
2. Orang luar mendaftar dengan alamat email pemilik di lingkungan tanpa Admin dan dengan "Confirm email" mati: menjadi Admin (SH-01).
3. Activity Creator yang nakal memanggil RPC berulang-ulang untuk membanjiri pesan atau review. Tidak ada rate limit, tetapi semua tercatat di audit log dengan identitasnya (SH-10).
4. Kode pairing perangkat ditebak: dibatasi penguncian F-4 dan kode sekali pakai.
5. Variabel Cloudflare hilang: Preview menulis data uji ke Production (SH-03).

---

## 10. Risk Classification

| ID    | Judul                                                 | Level            | Status              | Perlu akses/keputusan pemilik |
| ----- | ----------------------------------------------------- | ---------------- | ------------------- | ----------------------------- |
| SH-01 | Bootstrap Admin + Confirm email mati                  | High (bersyarat) | NOT VERIFIED (Prod) | Ya                            |
| SH-02 | Signup publik                                         | Medium           | NOT VERIFIED        | Ya                            |
| SH-03 | Fallback `.env` ke Production                         | Medium           | VERIFIED            | Ya (perubahan berkas Lovable) |
| SH-04 | Jalur deploy/migration Production                     | Medium           | BLOCKED BY ACCESS   | Ya                            |
| SH-05 | MFA Admin                                             | Medium           | VERIFIED (kode)     | Ya                            |
| SH-06 | Backup/restore                                        | Medium           | BLOCKED BY ACCESS   | Ya                            |
| SH-07 | Belum ada CI                                          | Medium           | VERIFIED            | Ya                            |
| SH-08 | Sesi di localStorage, tanpa time-box                  | Low              | VERIFIED (sebagian) | Ya (pengaturan Auth)          |
| SH-09 | Staff membaca pesan mentah serta email semua pengguna | Low              | VERIFIED            | Ya (keputusan bisnis/PDP)     |
| SH-10 | Tanpa rate limit RPC; CSP tanpa `script-src`          | Low              | VERIFIED            | Tidak                         |
| SH-11 | `has_role` dapat dipanggil semua pengguna masuk       | Low              | VERIFIED            | Tidak                         |
| SH-12 | `supabase/config.toml` berisi ref Production          | Low              | VERIFIED            | Tidak                         |
| SH-13 | `rls_auto_enable` dapat dieksekusi anon               | Informational    | VERIFIED            | Tidak                         |

### Tabel ringkasan area

| Area                   | Status                                            | Risk           | Evidence                                                                               |
| ---------------------- | ------------------------------------------------- | -------------- | -------------------------------------------------------------------------------------- |
| Authentication         | Sebagian VERIFIED                                 | Medium         | Kode `auth.tsx`/`account.ts`; auth-js 2.120.1 signOut global; sesi Preview `aal1`      |
| Account Provisioning   | VERIFIED (tanpa undangan) / NOT VERIFIED (server) | High bersyarat | T1–T10 lokal; akun Preview self-signup; 403 `auth_config_read`                         |
| Role Authorization     | VERIFIED                                          | Low            | T6–T9, T11b–T16; matriks 31/31; role dari `user_roles`                                 |
| RLS                    | VERIFIED                                          | Low            | `pg_policies` Preview; RLS 30/30; katalog Preview = lokal                              |
| Secret Management      | VERIFIED                                          | Low            | Scan riwayat Git 0 secret; `client.server.ts` tidak diimpor; bundle hanya kunci publik |
| Preview Isolation      | VERIFIED (build) / NOT VERIFIED (runtime)         | Medium (SH-03) | Bundle Preview = host Preview; fallback `.env` → Production                            |
| Production Isolation   | BLOCKED BY ACCESS                                 | Medium (SH-04) | `main` via Lovable; 403 `projects_read`                                                |
| Supabase Configuration | NOT VERIFIED                                      | Medium         | 403 `auth_config_read`, `network/ssl` 403                                              |
| API Protection         | VERIFIED                                          | Low            | HMAC/nonce/413/401/405; CORS tertutup; header keamanan                                 |
| Backup & Recovery      | BLOCKED BY ACCESS                                 | Medium         | 403 `backups_read`; restore belum pernah diuji                                         |

---

## 11. Evidence dan Test Results

**Uji baru Phase 1** (database lokal `jf_p1` dan `jf_p1b`, migration 0000–0008, 0008 dua kali; server lokal dimatikan setelah selesai):

| ID   | Skenario                                                                         | Hasil                              | Lulus                     |
| ---- | -------------------------------------------------------------------------------- | ---------------------------------- | ------------------------- |
| T1   | Daftar dengan metadata `role: admin`                                             | 0 role                             | ✅                        |
| T2   | Email pemilik belum dikonfirmasi, belum ada Admin                                | 0 role                             | ✅                        |
| T3   | Email pemilik setelah dikonfirmasi                                               | `admin` (jalur yang dimaksud)      | ✅                        |
| T4a  | Hapus akun Admin terakhir (superuser, rollback)                                  | `LAST_ADMIN`                       | ✅                        |
| T5   | Email mirip, Admin sudah ada                                                     | 0 role                             | ✅                        |
| T6   | Non-admin memberi dirinya role admin                                             | Ditolak RLS                        | ✅                        |
| T7   | Non-admin memanggil fungsi bootstrap                                             | `permission denied` (2 fungsi)     | ✅                        |
| T8   | Admin terakhir menghapus role-nya                                                | `LAST_ADMIN`                       | ✅                        |
| T9   | Pengguna mengubah email di profil                                                | `permission denied`                | ✅                        |
| T10  | Email pemilik **dikonfirmasi saat dibuat** (Confirm email mati), belum ada Admin | `admin`. **Risiko SH-01 terbukti** | ⚠️ (temuan)               |
| T11  | Staff membaca pesan mentah                                                       | 1 dari 1 baris terbaca             | ⚠️ (SH-09, sesuai policy) |
| T11b | Staff mengubah status pesan                                                      | 0 baris berubah                    | ✅                        |
| T12  | Staff membaca profil orang lain                                                  | 3 baris (nama dan email)           | ⚠️ (SH-09)                |
| T13  | Staff membaca audit log                                                          | 0                                  | ✅                        |
| T14  | Staff membaca role orang lain                                                    | 0                                  | ✅                        |
| T15  | Pengguna tanpa role membaca pesan                                                | 0                                  | ✅                        |
| T16  | Pengguna tanpa role membaca profil orang lain                                    | 0                                  | ✅                        |

**Pemeriksaan Preview baca-saja (21-12, Phase 1):**

- `pg_policies` untuk 11 tabel sensitif (bagian 5.2).
- Column grants: `incoming_messages` UPDATE hanya kolom status; `profiles` hanya `full_name`.
- Trigger `protect_message_status` dan `protect_message_original` aktif.
- Data `auth` (hanya hitungan dan waktu, tanpa email atau token):
  - 1 pengguna, 0 belum dikonfirmasi, 0 faktor MFA;
  - 1 sesi (`not_after` kosong, `aal1`), 1 refresh token aktif;
  - provider `email`, 0 pengguna anonim;
  - 1 Admin; 0 akun dengan `role` di metadata.
- Daftar 32 fungsi anon/SECURITY DEFINER (bagian 5.3).
- Header HTTP dan preflight CORS (bagian 9).
- Endpoint Management API: semuanya 403 (bagian 2).

**Pemeriksaan repository:**

- Scan pola secret di seluruh riwayat Git: 0 secret asli.
- Scan pola secret di tree `dev`: 0.
- `git ls-files` untuk file kunci: 0.

**Bukti yang dipakai ulang dari audit 21-12** (commit `dev` sama, `ac66fb6`, belum berubah):

- Matriks role 31/31.
- Suite DB: `dbtest` 80, `intake` 59, `review` 23, `device` 55, `guard` 37, `guard_deep` 49, `guard_corpus` 151, `parser_pipeline` 71, `stage2_e2e` 128. Semuanya lulus.
- Vitest 336/336.
- Bundle Preview.
- Katalog Preview = lokal.

Catatan: unit test yang lulus **bukan** bukti keamanan. Bukti keamanan di dokumen ini adalah uji penolakan langsung terhadap database dan pemeriksaan katalog.

---

## 12. Unverified Items

| Item                                                                                      | Alasan                                      | Cara memverifikasi                                                                                                                  |
| ----------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Pengaturan Auth Preview (signup, confirm, password, JWT, sesi, MFA, rate limit, redirect) | 403 `auth_config_read`, host diblokir       | Pemilik membuka dashboard → Authentication (daftar periksa bagian 8)                                                                |
| Semua pengaturan Production                                                               | Dilarang dan tidak ada akses                | Pemilik memeriksa langsung                                                                                                          |
| Jumlah Admin di Production                                                                | Dilarang                                    | Pemilik: SQL Editor `select count(*) from user_roles where role='admin'`                                                            |
| Variabel build/runtime Cloudflare                                                         | Tidak ada akses Cloudflare                  | Pemilik: dashboard Cloudflare → Worker `jettyflow-preview` → Settings → Variables (cukup nama variabel dan host, bukan nilai kunci) |
| Jalur deploy Lovable untuk `main`                                                         | Tidak ada akses                             | Pemilik: pengaturan project Lovable                                                                                                 |
| Backup dan restore                                                                        | 403 `backups_read`                          | Pemilik: Database → Backups; uji restore ke project terpisah                                                                        |
| Network restrictions dan SSL enforcement database                                         | 403                                         | Pemilik: Database → Settings                                                                                                        |
| Apakah kredensial Management API sesi ini dapat menjangkau Production                     | Tidak dicoba (dilarang); daftar project 403 | Pemilik: periksa cakupan token di Supabase → Access Tokens                                                                          |

---

## 13. Prioritized Remediation Plan

Urutan sesuai instruksi pemilik. **Belum ada yang diimplementasikan.**

1. **Risiko pengambilalihan Admin (SH-01)**
   - a. Pemilik memastikan di Production: ada ≥ 1 Admin miliknya dan "Confirm email" aktif.
   - b. Phase 2 (perlu persetujuan): migration yang menonaktifkan trigger bootstrap setelah Admin ada, atau menyaratkan pemicu manual.
   - c. Tulis prosedur pemulihan Admin.
2. **Kebocoran atau penyalahgunaan secret**
   - Tidak ada secret yang bocor. Tidak perlu rotasi.
   - Tetap verifikasi cakupan token Management API (sebaiknya hanya project Preview).
3. **Preview menjangkau Production (SH-03, SH-04, SH-12)**
   - a. Pemeriksaan build yang gagal bila build Preview menunjuk host Production.
   - b. Pastikan variabel build Cloudflare tercatat di README beserta cara memeriksanya.
   - c. Putuskan nasib `.env` dan `supabase/config.toml` (milik Lovable).
   - d. Rencana tertulis migration Production sebelum `dev` digabung ke `main`.
4. **Bypass authorization/RLS (SH-09, SH-11)**
   - Tidak ada bypass yang ditemukan.
   - Keputusan bisnis: apakah Staff perlu membaca pesan mentah serta email semua pengguna.
   - Opsional: batasi `has_role` agar hanya mengecek diri sendiri.
5. **Signup publik (SH-02)**
   - Siapkan cara menambah pengguna (Invite dari dashboard atau fitur undangan server-side).
   - Lalu matikan "Allow new users to sign up" dan sembunyikan form Daftar.
   - Perbaiki pesan "sudah terdaftar" (SA-09).
6. **API abuse dan rate limit (SH-10)**
   - Rate limit per pengguna untuk RPC intake dan review (di database atau Worker).
   - Tambahkan `script-src` ke CSP setelah diuji.
7. **MFA dan penguatan auth (SH-05, SH-08)**
   - Aktifkan TOTP dan wajibkan `aal2` untuk tindakan Admin.
   - Time-box sesi dan inactivity timeout.
   - Leaked password protection, panjang sandi minimal ≥ 10.
8. **Backup dan recovery (SH-06)**
   - Pastikan backup aktif dan berhasil.
   - Lakukan satu uji restore ke project terpisah dan dokumentasikan RPO/RTO.
9. **CI (SH-07)**
   - GitHub Actions: Vitest, typecheck, build, scan secret, scan dependensi pada setiap push ke `dev` dan branch fitur.

---

## 14. Decisions Required from Project Owner

1. **SH-01:** Bersediakah Anda memeriksa Production: (a) apakah Admin sudah ada dan milik Anda, (b) apakah "Confirm email" aktif? Hasilnya menentukan level SH-01.
2. **Daftar periksa Auth (bagian 8):** Bersediakah Anda membuka dashboard Supabase Preview dan Production lalu mencatat 13 pengaturan? Atau memberi token Management API berizin `auth_config_read` dan `backups_read` **khusus project Preview**?
3. **Cara menambah pengguna** sebelum signup ditutup: lewat dashboard Supabase ("Invite user") atau dibuatkan fitur undangan di aplikasi?
4. **Staff dan data pribadi (SH-09):** Apakah Staff boleh membaca pesan WhatsApp mentah dan email semua rekan kerja, atau cukup data aktivitas saja?
5. **`.env` milik Lovable (SH-03):** Bolehkah build Preview diberi pemeriksaan yang gagal bila menunjuk Production? Apakah Lovable masih dipakai untuk Production?
6. **MFA Admin (SH-05):** Wajibkan MFA (aplikasi autentikator) untuk Admin?
7. **Backup (SH-06):** Paket Supabase apa yang dipakai Production, dan apakah uji restore boleh dilakukan ke project terpisah?
8. **CI (SH-07):** Setuju menambah GitHub Actions di Phase 2?
9. **Phase 2:** Mulai setelah Anda membaca laporan ini dan memberi persetujuan eksplisit.

---

### Konfirmasi akhir pekerjaan

- Source code: **tidak berubah**. `git status`: hanya file dokumen yang belum di-track.
- Migration: **tidak berubah**.
- Database Preview dan Production: **tidak berubah**. Semua kueri Preview diawali `set transaction read only`. Production tidak disentuh.
- Pengaturan Supabase dan Cloudflare: **tidak berubah**.
- Deployment: **tidak ada**.
- Commit, push, merge, rebase: **tidak ada**.
- Branch `main` (`119b0e6`): **tidak tersentuh**.
