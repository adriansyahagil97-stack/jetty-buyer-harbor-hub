# JETTYFLOW — Users & Permissions (pilihan B)

Tanggal: 24-12-2026 (WITA) · Branch: `feature/users-permissions` (dari `dev` `d1526d4`)

**Status:** dikerjakan dan diuji **lokal saja**. Migration 0016 **belum** diterapkan ke Preview atau
Production. Branch ini belum digabung ke `dev`, sehingga Preview belum berubah. Tidak ada akun yang dibuat
di Preview, dan `main` serta AUTO tidak disentuh.

## 1. Arsitektur yang ditemukan (sebelum perubahan)

| Bagian | Keadaan | Bukti |
|---|---|---|
| Peran | Tabel `user_roles` (user_id, role) dengan enum `admin`, `coordinator`, `activity_creator`, `staff`. Satu akun boleh punya lebih dari satu peran | `drizzle/migrations/0000_jettyflow_foundation.sql:15-24` |
| Hak tulis | `authenticated` punya INSERT/DELETE langsung ke `user_roles`. RLS hanya mengizinkan admin, tetapi **admin bisa memberi peran `admin` lewat API tabel tanpa alasan dan tanpa catatan sebelum/sesudah** | 0000 baris 24 dan 60-62; grant di Preview: `DELETE,INSERT,SELECT` |
| Admin terakhir | Trigger `protect_last_admin` menolak DELETE baris admin terakhir. UPDATE belum dijaga | 0000 baris 80-89 |
| Audit | Trigger `audit_user_roles` mencatat baris INSERT/DELETE dengan `actor_id = auth.uid()`, tetapi tanpa alasan dan tanpa daftar peran sebelum/sesudah | 0000 baris 554-583 |
| Akun baru | Daftar di `/auth` hanya membuat profil (`handle_new_user`) tanpa peran. Admin pertama diberikan otomatis untuk email yang ditentukan (`grant_first_admin`) | Preview: trigger `on_auth_user_created` dan `on_auth_user_verified_first_admin` |
| Halaman | Menu "Users & Permissions" sudah ada (khusus admin) tetapi belum punya halaman | `src/lib/navigation.ts:71` |

## 2. Perubahan

### Database: `docs/jettflow/proposed-migrations/0016_user_role_admin.sql`
sha256 `2ee7d9b3879fc9b0…`. Rollback: `0016_user_role_admin_down.sql` (`ca5c70f5025ab136…`). Bisa dijalankan
berulang dan tidak mengubah satu baris data pun.

| Objek | Fungsi |
|---|---|
| `admin_list_users()` | Daftar akun, peran, dan status konfirmasi email. Hanya Administrator; peran lain ditolak dengan `FORBIDDEN` |
| `admin_set_user_role(user, role, grant, reason)` | Memberi atau mencabut **satu** peran. Hanya Administrator, hanya `coordinator` / `activity_creator` / `staff`, alasan wajib 3–300 karakter, peran hanya diberikan ke email yang sudah dikonfirmasi. Setiap perubahan dicatat di audit |
| `admin_role_history(limit)` | Riwayat perubahan peran beserta nama pelaku dan target. Hanya Administrator |
| Cabut INSERT/UPDATE/DELETE `user_roles` dari `anon`/`authenticated` | Semua perubahan wajib lewat fungsi di atas, jadi aturannya tidak bisa dilewati lewat API tabel. Hak baca (SELECT) dan RLS tetap |
| Trigger `protect_last_admin_update` | Admin terakhir juga tidak bisa dipindah atau diubah lewat UPDATE (DELETE sudah dijaga sejak 0000) |

**Catatan audit per perubahan:** `table_name = user_roles`, `action = ROLE_GRANT / ROLE_REVOKE`. Isinya:
- `actor_id` = pelaku;
- `row_id` = akun target;
- `old_data.roles` = peran sebelum;
- `new_data.roles` = peran sesudah;
- `new_data.role` dan `new_data.reason`;
- `created_at` = waktu tepat.

Selain itu tetap ada baris INSERT/DELETE dari trigger lama dengan pelaku yang sama.

### Aplikasi
- `src/routes/_authenticated/users.tsx`: halaman `/users`. Data hanya diminta bila peran Administrator.
- `src/components/users/users-page.tsx`:
  - daftar akun dengan lencana peran dan tanda "Email belum dikonfirmasi";
  - tombol Berikan/Cabut untuk 3 peran, dengan dialog yang menampilkan peran sebelum dan sesudah serta alasan wajib;
  - riwayat perubahan (waktu WITA, pelaku, target, sebelum → sesudah, alasan).
  - Peran Administrator **tidak punya tombol**.
- `src/lib/users-api.ts`: panggilan RPC, pesan galat dalam bahasa Indonesia, dan aturan alasan.
- `src/lib/navigation.ts`: menu "Users & Permissions" sekarang menuju `/users`.
- `src/routeTree.gen.ts`: dibuat ulang oleh build (tidak diedit manual).
- Tes: `src/test/users-page.test.tsx` (12 tes).

### Tes database
- `docs/jettflow/db-tests/dbtest_user_roles.sql` (67 cek).
- `docs/jettflow/db-tests/dbtest_user_roles_concurrency.sh` (7 cek).
- `harness.sql`: `auth.users` lokal ditambah kolom `created_at` dan `last_sign_in_at`, seperti di Supabase.
- `docs/jettflow/db-tests/README.md`: bagian 0016.

## 3. Bukti pengujian (lokal)

Database lokal PostgreSQL 17 disusun sama seperti Preview sekarang (0000–0010, 0012, 0013, 0014, 0015),
lalu ditambah 0016 dua kali.

| Pengujian | Hasil |
|---|---|
| `dbtest_user_roles.sql` | **67/67 lulus**. Kontrol tanpa 0016: 9 lulus, 41 gagal (membuktikan tes ini memang memeriksa 0016) |
| `dbtest_user_roles_concurrency.sh` (2 admin bersamaan) ×3 | **7/7** setiap kali: peran yang sama tersimpan 1 kali dengan 1 baris audit, dan dua peran berbeda membentuk rantai sebelum→sesudah yang tepat |
| Semua suite database lain, dengan dan tanpa 0016 | Hasil identik: 80, 52, 55, 37, 49, 30, 132, 25, 59, 45, 23, 31 lulus. `group_identity` 6/14 di kedua sisi karena 0011 belum diterapkan, sama seperti Preview |
| Tes bersamaan lama (atomic 5/5, hci 9/9) dengan dan tanpa 0016 | Sama |
| Rollback | Turun ×2 → struktur **identik** dengan sebelum 0016. Naik lagi → identik dengan naik pertama |
| Vitest | **555/555** (32 file) |
| `tsc --noEmit`, ESLint, Prettier, `bun run build` | Lulus |

**Lewat API sungguhan** (PostgREST lokal, cara kerja sama dengan Supabase):

| # | Pemanggil | Tindakan | Hasil |
|---|---|---|---|
| A1 | anon | daftar akun | `permission denied` (401) |
| A2 | Staff | daftar akun | `FORBIDDEN` |
| A3 | Coordinator | memberi peran | `FORBIDDEN` |
| A4 | Admin | daftar akun | 6 akun |
| A5–A7 | Admin | POST / DELETE / PATCH langsung ke `user_roles` | `permission denied` (403) |
| A8 | Staff | POST peran admin untuk diri sendiri | `permission denied` (403) |
| A9 | Admin | memberi peran admin lewat fungsi | `ROLE_NOT_ALLOWED` |
| A10 | Admin | mencabut admin miliknya sendiri | `ROLE_NOT_ALLOWED` |
| A11 | Admin | tanpa alasan | `REASON_REQUIRED` |
| A12 | Staff | membaca `user_roles` | hanya barisnya sendiri |

**Browser dengan layar Pixel 7, aplikasi hasil build lokal:**
- Admin memberi Coordinator ke `[UJI] Baru`. Tanpa alasan, dialog menolak. Dengan alasan, perubahan
  tersimpan dan riwayat menampilkan "Staff Operasional → Coordinator, Staff Operasional", pelaku, waktu
  WITA, dan alasan.
- Baris audit di database cocok: ROLE_GRANT, pelaku admin, sebelum `["staff"]`, sesudah
  `["coordinator","staff"]`, alasan tersimpan.
- Kartu admin tidak punya tombol untuk peran Administrator.
- Staff yang membuka `/users` melihat "Halaman ini hanya untuk Administrator."

Screenshot: `docs/reports/img/users-1-daftar-akun.png`, `users-2-dialog-alasan.png`, `users-3-riwayat.png`,
`users-4-kartu-admin.png`, `users-5-staff-ditolak.png`.

## 4. Risiko dan hal yang perlu diketahui

1. **Coordinator dapat membaca riwayat perubahan peran lewat API tabel `audit_logs`**, termasuk alasannya.
   Penyebabnya aturan lama: audit bisa dibaca admin dan coordinator. Halaman `/users` sendiri hanya untuk
   admin. Bila riwayat ini mau dibatasi khusus admin, policy RLS `audit read` perlu diubah, dan itu
   butuh persetujuan Anda.
2. **Semua peran bisa membaca semua profil**, termasuk email. Ini aturan lama `profiles read` dan tidak
   diubah.
3. **Peran Administrator** hanya bisa diberikan atau dicabut oleh pemilik database (SQL), tidak dari
   aplikasi. Ini disengaja (ketentuan 5).
4. **Penjaga admin terakhir** berupa trigger. Pemilik database masih bisa mematikan trigger. Hal ini tidak
   bisa dilakukan dari aplikasi maupun API.
5. **Pengaturan Supabase Auth Preview** (pendaftaran terbuka, konfirmasi email) tidak bisa saya baca. Siapa
   pun bisa mendaftar, tetapi tanpa peran dan tidak bisa melihat data.
6. Admin boleh memegang peran lain juga (misalnya Coordinator). Tidak berbahaya karena admin sudah punya
   semua hak.
7. Tipe Supabase hasil generate belum memuat fungsi baru. Kode memakai klien tanpa tipe, sama seperti
   halaman Perangkat.

## 5. Rencana penerapan ke Preview (menunggu persetujuan)

1. Snapshot katalog dan data Preview, lalu backup.
2. Terapkan 0016 ke Preview saja (`zlwlfngsjnwqhcwslggn`). Pastikan katalog sama dengan versi lokal dan
   data tidak berubah.
3. Uji read-only setelah penerapan: hak akses fungsi dan grant `user_roles`.
4. Gabungkan `feature/users-permissions` ke `dev`. Pastikan build Cloudflare berhasil dan Preview menjalankan
   commit tersebut.
5. Anda mendaftarkan 3 akun uji di Preview (misalnya alamat email Anda dengan tambahan `+koordinator`,
   `+creator`, `+staff`, nama diawali `[UJI]`). Saya tidak membuat akun.
6. Anda, sebagai admin, memberi peran dari halaman `/users` dengan alasan. Saya memeriksa audit secara
   read-only.
7. Jalankan skenario Review 1–6 (laporan sebelumnya).
8. Setelah selesai, cabut peran akun uji dari halaman yang sama.

Rollback bila perlu: `0016_user_role_admin_down.sql`, lalu revert commit di `dev`.

---

## 6. Tahap lanjutan: Migration 0017 (24-12-2026 WITA, lokal saja)

Tujuan: riwayat perubahan peran hanya terlihat oleh Administrator, dan email pengguna tidak bisa dibaca
lewat API.

### 6.1 Perubahan database: `0017_audit_profile_least_privilege.sql`

| Bagian | Sebelum | Sesudah |
|---|---|---|
| Audit Trail operasional (aktivitas, event, review, pengaturan) | Admin + Coordinator | Admin + Coordinator (tetap) |
| Riwayat peran (`user_roles`: ROLE_GRANT, ROLE_REVOKE, INSERT, DELETE) | Admin + Coordinator | **Admin saja** |
| Kolom `profiles.email` lewat API | semua yang punya peran | **tidak ada** (permission denied) |
| Nama di `profiles` | semua yang punya peran | Admin + Coordinator: semua nama; Activity Creator, Staff, akun tanpa peran: hanya dirinya sendiri |
| Email untuk Admin | lewat tabel | lewat fungsi khusus Admin `admin_list_users` / `admin_role_history` (0016) |

- RLS tetap aktif, dan tidak ada hak baru yang diberikan. Hak baca tabel penuh diganti dengan hak baca tiga
  kolom saja (`id`, `full_name`, `created_at`).
- Migration lama tidak diubah. 0017 aman dijalankan ulang.
- Rollback: `0017_audit_profile_least_privilege_down.sql`.

### 6.2 Perubahan aplikasi
- `src/lib/account.ts`: nama diambil dari `profiles` (hanya `full_name`); email akun sendiri diambil dari
  sesi login, dan hanya jika sesi itu milik akun yang sama.
- `src/lib/intake/intake-api.ts`: riwayat Review hanya meminta `id, full_name` pemutus. Email tidak lagi
  dipakai sebagai pengganti nama; jika nama kosong, tampil "—".
- Tes baru `src/test/profile-email-queries.test.ts` (4 tes). Pada kode lama, 3 tes gagal (kontrol).

### 6.3 Bukti pengujian (semua lokal, PostgreSQL 17 + PostgREST + aplikasi di Worker lokal)

**Database**

| Tes | Tanpa 0017 | Dengan 0017 |
|---|---|---|
| `dbtest_least_privilege.sql` (baru, 74 cek: A1–A6, E1, E2, E6, E7, tambahan) | 24 lulus, 50 gagal (kontrol) | **74/74** |
| dbtest 80, atomic_review 52, device 55, guard 37, guard_deep 49, plan_words 30, hci_chronology 132, hci_ids 25, intake 59, message_privacy 45, review 23, review_rls 31, user_roles 67 | semua lulus | semua lulus, angka sama |
| group_identity | 6 lulus, 8 gagal | sama (0011 memang belum diterapkan) |
| Uji bersamaan: atomic 5/5, hci 9/9, user_roles 7/7 | lulus | lulus |

**R1 — Rollback.** Yang dibandingkan: katalog, hak tabel, hak per kolom, dan teks persis setiap policy
(1.235 baris).
- Sebelum 0017 = setelah 0017 dua kali lalu rollback dua kali: **identik**.
- 0017 lagi setelah rollback = 0017 pertama: **identik**.
- Yang berubah oleh 0017 hanya: hak baca tabel profiles, hak kolom `id`/`full_name`/`created_at`, policy
  "profiles read", dan policy audit (1 dipecah menjadi 2).

**API (PostgREST lokal, database dengan 0017)**
- E1: `profiles?select=email` untuk Staff, Activity Creator, Coordinator dan Admin → **403 permission
  denied**.
  - Ditolak juga: `select=*`, filter `email=like`, `order=email`, `or=(email…)`, CSV, anon (401), dan
    aplikasi lama `select=email,full_name`.
  - Embed `profiles(email)` dari review_tasks juga ditolak (tidak ada relasi).
- E2: Staff dan Activity Creator mendapat 1 baris (dirinya sendiri). Coordinator dan Admin mendapat 9 baris.
  Kolom yang terbaca hanya `id` dan `full_name`.
- A1/A4: Coordinator dengan `table_name=eq.user_roles`, `action=like.ROLE_*`, `or=(…)`, filter
  `new_data->>user_id`, maupun `ilike.USER_ROLES` → semua **0 baris**. `rpc/admin_role_history` → FORBIDDEN.
  - Total audit untuk Coordinator 135 = total Admin 144 − 9 baris peran. Selisihnya hanya baris peran.
- A2: riwayat perubahan aktivitas uji (query yang sama dengan aplikasi): Coordinator 16 = Admin 16, sama
  dengan sebelum 0017.
- A6: Staff dan Activity Creator → 0 baris audit.
- E5: `admin_list_users` untuk Admin → 9 akun, semuanya dengan email.

**Browser (Pixel 7, aplikasi baru, per peran)**

| Pemeriksaan | Database dengan 0017 | Database tanpa 0017 |
|---|---|---|
| E3 menu akun berisi nama + email sendiri (4 peran) | ya | ya |
| E4 riwayat Review menampilkan nama pemutus, tanpa email (Admin, Coordinator) | 17 nama, 0 email | 17 nama, 0 email |
| A2 "Riwayat perubahan" aktivitas (Admin, Coordinator) | 16 baris | 16 baris |
| E5 `/users` Admin menampilkan daftar + email | ya | ya |
| Halaman Users untuk Coordinator, Creator, Staff | terbatas | terbatas |
| Permintaan API gagal / error halaman (Dashboard, Pesan Masuk, Review, Aktivitas, detail, Users) | 0 | 0 |

- A5 dan fungsi Users & Permissions: di database dengan 0017, Admin memberikan Coordinator kepada
  "[UJI] LP Baru" dengan alasan. Riwayat di `/users` langsung menampilkan sebelum→sesudah, alasan, dan
  pelaku. Coordinator yang memeriksa `audit_logs?action=eq.ROLE_GRANT` mendapat `[]`.
- **E7:** aplikasi **lama** di database **dengan** 0017 menampilkan "Data akun gagal dimuat", karena
  permintaan `profiles?select=email,full_name` ditolak 403. Gambar:
  `img/least-privilege-old-app-on-0017.png`.
  - Aplikasi lama di database tanpa 0017 tetap normal.
  - Artinya: **aplikasi baru harus tayang dulu, baru 0017 dijalankan.**
- E6: pendaftaran akun baru tetap menyimpan nama dan email di `profiles` (cek E6 di tes database).
- Vitest 559/559 (33 file). tsc, ESLint, Prettier dan build OK.

### 6.4 Risiko yang masih ada
- Urutan rilis wajib: kode aplikasi baru ke Preview → cek Preview normal → baru 0017. Jika terbalik,
  semua pengguna melihat "Data akun gagal dimuat" sampai aplikasi baru tayang atau rollback 0017
  dijalankan.
- Aplikasi atau skrip lain di luar repo ini yang membaca `profiles.email` akan ditolak setelah 0017. Di repo
  ini tidak ada lagi yang membacanya (sudah diperiksa).
- `created_at` profiles tetap terbaca oleh yang boleh membaca baris itu. Ini tidak sensitif dan tidak dipakai
  untuk login.
- Administrator tetap bisa membaca seluruh riwayat dan email. Ini memang sesuai keputusan.
- Pengujian memakai database lokal yang dibangun dari migration repo. Kondisi Preview sebenarnya baru akan
  diperiksa saat rilis (snapshot sebelum/sesudah), setelah ada persetujuan.

### 6.5 Rencana rilis ke Preview (menunggu persetujuan)
1. Merge `feature/users-permissions` ke `dev` → Cloudflare membangun Preview → cek aplikasi baru tayang.
2. Snapshot Preview sebelum 0016/0017. Terapkan 0016 → tes. Terapkan 0017 → tes. Bandingkan dengan
   snapshot.
3. Cek per peran di Preview dengan akun `[UJI]`. Pembuatan akun uji perlu persetujuan terpisah.
4. Jika ada masalah: rollback 0017, lalu 0016 bila perlu. Aplikasi baru tetap berjalan di database lama.
