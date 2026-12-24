# JETTYFLOW — Bukti Pengujian (Audit Read-Only 21-12-2026)

**JETTYFLOW — Jetty Management System** · Dibuat oleh Muhammad Adriansyah Agil Anugrah

| Item            | Isi                                                                                                                                                                                                                                           |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kode yang diuji | `dev` @ `ac66fb6` (sama dengan yang dideploy di Preview)                                                                                                                                                                                      |
| Waktu uji       | 21-12-2026, ±13:30–14:00 WITA                                                                                                                                                                                                                 |
| Tempat uji      | (a) Container lokal: PostgreSQL 16 sementara, PostgREST, Worker lokal (`wrangler dev --local`). (b) Preview: hanya HTTP GET/POST yang ditolak sebelum menyentuh database, serta kueri katalog dan hitungan dengan `SET TRANSACTION READ ONLY` |
| Data uji        | Lokal: data bertanda `[UJI]` / `JFTEST` / `LOKAL-LAMA` di database sementara. Database itu dibuat baru untuk setiap suite, lalu dimatikan. Preview: **tidak ada data yang ditulis**                                                           |
| Rahasia         | Tidak ada nilai rahasia yang dicetak. Kunci publik hanya disebut dengan awalannya                                                                                                                                                             |

## 1. Ringkasan hasil

| No   | Uji                                                                             | Tempat                             | Hasil                                                                                                                   |
| ---- | ------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| T-01 | Unit test Vitest (24 file)                                                      | Lokal                              | **336 / 0 / 336** lulus                                                                                                 |
| T-02 | TypeScript `tsc --noEmit`                                                       | Lokal                              | **0 error**                                                                                                             |
| T-03 | Production build (`bun run build`)                                              | Lokal                              | **Berhasil**                                                                                                            |
| T-04 | ESLint seluruh repo                                                             | Lokal                              | 1.200 temuan: 1.194 `prettier/prettier` (format) dan 6 `react-refresh` (peringatan dev). **0 temuan logika.** Lihat 2.4 |
| T-05 | `dbtest.sql` (aktivitas, event, nomor sandar, izin)                             | DB lokal 0000–0008                 | **80 / 0 / 80**                                                                                                         |
| T-06 | `dbtest_intake.sql` (pesan masuk)                                               | DB lokal                           | **59 / 0 / 59**                                                                                                         |
| T-07 | `dbtest_review.sql` (Review)                                                    | DB lokal                           | **23 / 0 / 23**                                                                                                         |
| T-08 | `dbtest_device.sql` (perangkat Android)                                         | DB lokal                           | **55 / 0 / 55**                                                                                                         |
| T-09 | `dbtest_guard.sql` (penjaga 0008)                                               | DB lokal                           | **37 / 0 / 37**                                                                                                         |
| T-10 | `dbtest_guard_deep.sql` (penjaga 0008, serangan lanjut)                         | DB lokal                           | **49 / 0 / 49**                                                                                                         |
| T-11 | `guard_corpus.ts` (151 bacaan, 20 serangan F-1, 51 bacaan ragu yang dipalsukan) | DB lokal                           | **LULUS 151 / 0**. Serangan palsu: 51 dihentikan, 0 lolos                                                               |
| T-12 | `parser_pipeline.ts` (pembaca + DB + DAR)                                       | DB lokal                           | **71 / 0 / 71**                                                                                                         |
| T-13 | `stage2_e2e.ts` (end-to-end lewat Worker + PostgREST lokal)                     | Stack lokal, DB baru               | **128 / 0 / 128**                                                                                                       |
| T-14 | Matriks peran langsung ke API (baru, audit ini)                                 | Stack lokal, DB baru               | **31 / 0 / 31**                                                                                                         |
| T-15 | Sidik katalog Preview vs database dari repo                                     | Preview (baca) vs lokal            | **Identik**. Pengecualiannya satu fungsi bawaan Supabase (lihat 4.1)                                                    |
| T-16 | RLS Preview sebagai `anon` dan sebagai pengguna tanpa peran                     | Preview (transaksi baca-saja)      | `anon`: ditolak di 9 dari 9 tabel. Tanpa peran: 0 baris di 9 dari 9 tabel                                               |
| T-17 | Halaman dan header Preview                                                      | Preview (HTTP)                     | Semua halaman merespons. Header keamanan aktif. HTTP → HTTPS 308                                                        |
| T-18 | API perangkat Preview, permintaan tidak sah                                     | Preview (HTTP, ditolak sebelum DB) | 7 dari 7 ditolak dengan kode yang benar                                                                                 |
| T-19 | Browser Preview tanpa login (desktop dan Pixel 7)                               | Preview                            | 5 dari 5 halaman terlindungi dialihkan ke `/auth`. 0 error konsol                                                       |
| T-20 | Backend yang ditanam di bundle Preview                                          | Preview (unduh file JS publik)     | Hanya `zlwlfngsjnwqhcwslggn.supabase.co` (Preview). Tidak ada host Production. Tidak ada kunci rahasia                  |
| T-21 | Pemindaian rahasia di seluruh riwayat Git (2,4 MB patch, semua branch)          | Lokal                              | 0 kunci rahasia. Hanya kunci publik `sb_publishable_…` di `.env`                                                        |
| T-22 | Audit dependensi `bun audit`                                                    | Lokal                              | 1 temuan _moderate_ (esbuild, hanya alat dev)                                                                           |
| T-23 | Uji 16 kalimat aturan bisnis ke pembaca pesan (20-12-2026)                      | Lokal                              | Lihat `docs/JETTYFLOW_BUSINESS_RULES_GAP_ANALYSIS.md` §2 (branch `docs/business-rules`)                                 |

Catatan: angka T-05 s.d. T-13 sama dengan angka yang tercatat di gerbang pra-merge 20-12-2026. Semuanya **dijalankan ulang** pada audit ini, pada database yang baru dibuat dari file migration di repo.

## 2. Rincian uji lokal

### 2.1 Cara membuat database uji

Skrip `mk.sh` (scratchpad, tidak di-commit) membuat database baru dengan urutan:

1. `harness.sql`, yaitu pengganti `auth` Supabase.
2. `drizzle/migrations/0000`–`0003`.
3. `docs/jettflow/proposed-migrations/0004`–`0007`.
4. `0008_reading_guard.sql` **dua kali**, untuk membuktikan migration aman dijalankan ulang.

Setiap suite memakai database barunya sendiri.

### 2.2 Matriks peran langsung ke API (T-14)

Uji ini dikirim lewat PostgREST lokal (`127.0.0.1:54321`) dengan token per peran. Pengguna yang dipakai: admin, coordinator, activity_creator, staff, satu pengguna tanpa peran, dan anon.

Setiap uji membandingkan **sidik data** sebelum dan sesudah. Sidik itu berupa md5 dari tabel activities, activity_events, user_roles, incoming_messages, buyers, jetties, profiles, serta jumlah audit_logs dan ingest_devices. Sebuah uji dianggap lulus hanya bila (a) responsnya sesuai harapan **dan** (b) data tidak berubah untuk aksi yang harus ditolak, atau berubah untuk aksi yang memang boleh.

| No  | Skenario                                                                       | HTTP                     | Data    | Hasil |
| --- | ------------------------------------------------------------------------------ | ------------------------ | ------- | ----- |
| 1   | Staff mengubah `activities.tb_name` langsung                                   | 200 `[]` (0 baris)       | tetap   | LULUS |
| 2   | Staff menambah event lewat RPC                                                 | 400 `FORBIDDEN`          | tetap   | LULUS |
| 3   | Staff menghapus `activity_events` langsung                                     | 403 permission denied    | tetap   | LULUS |
| 4   | Staff membaca activities (boleh)                                               | 200                      | tetap   | LULUS |
| 5   | Creator menambah event ke aktivitas milik orang lain (IDOR)                    | 400 `FORBIDDEN`          | tetap   | LULUS |
| 6   | Creator mengubah event aktivitas orang lain (IDOR)                             | 400 `FORBIDDEN`          | tetap   | LULUS |
| 7   | Creator menghapus event aktivitas orang lain (IDOR)                            | 400 `FORBIDDEN`          | tetap   | LULUS |
| 8   | Creator menutup aktivitas (hanya coordinator/admin)                            | 400 `FORBIDDEN`          | tetap   | LULUS |
| 9   | Creator mengubah `activities.status` langsung                                  | 403                      | tetap   | LULUS |
| 10  | Creator INSERT activities langsung dengan `created_by=admin` (mass assignment) | 403                      | tetap   | LULUS |
| 11  | Creator menambah data master `buyers`                                          | 403 RLS                  | tetap   | LULUS |
| 12  | Creator mengirim jenis event tidak sah `HACK`                                  | 400 `EVENT_TYPE_INVALID` | tetap   | LULUS |
| 13  | Creator mengirim waktu tidak valid                                             | 400 (22007)              | tetap   | LULUS |
| 14  | Creator menambah Stop di aktivitasnya sendiri (kontrol positif)                | 200                      | berubah | LULUS |
| 15  | Coordinator menutup aktivitas (boleh)                                          | 204                      | berubah | LULUS |
| 16  | Coordinator membuka kembali aktivitas (hanya admin)                            | 400 `FORBIDDEN`          | tetap   | LULUS |
| 17  | Coordinator memberi dirinya peran admin                                        | 403 RLS                  | tetap   | LULUS |
| 18  | Coordinator mengubah data master `jetties`                                     | 200 `[]`                 | tetap   | LULUS |
| 19  | Coordinator membuat perangkat (`ingest_device_create`)                         | 400 `FORBIDDEN`          | tetap   | LULUS |
| 20  | Coordinator mengubah mode perangkat ke AUTO                                    | 400 `FORBIDDEN`          | tetap   | LULUS |
| 21  | Admin membuat perangkat (kontrol positif)                                      | 200                      | berubah | LULUS |
| 22  | Pengguna tanpa peran memberi dirinya admin                                     | 403 RLS                  | tetap   | LULUS |
| 23  | Pengguna tanpa peran mengubah profil orang lain                                | 200 `[]`                 | tetap   | LULUS |
| 24  | Creator mengubah profil orang lain                                             | 200 `[]`                 | tetap   | LULUS |
| 25  | Admin mengubah teks pesan asli                                                 | 403                      | tetap   | LULUS |
| 26  | Admin menghapus `audit_logs`                                                   | 403                      | tetap   | LULUS |
| 27  | Admin mengubah `audit_logs`                                                    | 403                      | tetap   | LULUS |
| 28  | Admin menghapus pesan masuk                                                    | 403                      | tetap   | LULUS |
| 29  | Anon menambah event                                                            | 401                      | tetap   | LULUS |
| 30  | Anon membaca profiles                                                          | 401                      | tetap   | LULUS |
| 31  | Staff mengirim filter berisi SQL injection `' or 1=1--`                        | 200 `[]`                 | tetap   | LULUS |

Catatan jujur: percobaan pertama matriks ini memakai nama fungsi perangkat yang salah, dan percobaan kedua dijalankan di database yang sudah diubah oleh percobaan pertama. Ada 3 kegagalan, dan semuanya kesalahan skrip uji saya sendiri, bukan kesalahan aplikasi. Hasil di atas berasal dari **satu kali jalan pada database yang dibuat ulang dari nol**, setelah `stage2_e2e.ts` juga dijalankan ulang (128/0).

### 2.3 Cakupan `stage2_e2e.ts` (T-13)

Kategori yang diuji (128 cek):

- e2e-browser 22;
- review 20;
- otorisasi 16;
- e2e-perangkat 15;
- validasi 9;
- rls 7;
- ketahanan 7;
- integritas 7;
- autentikasi 6;
- laporan 5;
- idempotensi 5;
- keamanan 4.

Contoh cek keamanan yang lulus:

- Device API: tanpa tanda tangan → 401; tanda tangan salah → 401; permintaan berumur 10 menit → 401 `STALE_REQUEST`; nonce dipakai ulang → 409 `REPLAYED_REQUEST`; badan > 128 KB → 413; 26 item → 400; field yang diselipkan diabaikan (ETA tidak menjadi ARV).
- Token JWT palsu ditolak. Anon tidak bisa membaca 7 tabel sensitif.
- Staff dan creator tidak bisa menyetujui Review. Staff tidak bisa menulis event. Creator tidak bisa menulis langsung ke `activity_events`.
- Idempotensi: item yang sama 3× menghasilkan PROCESSED, DUPLICATE, DUPLICATE. Dua pesan bersamaan untuk kejadian yang sama menghasilkan satu kejadian.
- Mode AUTO perangkat ditolak selama kunci aktif (`AUTO_MODE_LOCKED`).
- Data lama (`LOKAL-LAMA`) tidak berubah.

### 2.4 ESLint (T-04)

| File                                                                                                                                           | Temuan | Keterangan                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------ |
| `src/integrations/supabase/types.ts`                                                                                                           | 857    | File hasil generate. AGENTS.md melarang mengeditnya                            |
| `android/app/build/reports/…/report.js`                                                                                                        | 169    | Laporan build lokal, tidak di-commit (`git ls-files android/app/build` kosong) |
| `src/integrations/supabase/*.ts` (lainnya)                                                                                                     | 132    | Kode bawaan Lovable, dilindungi AGENTS.md                                      |
| `src/components/master-data-page.tsx`, `src/lib/master-data.ts`, `src/test/master-data.test.ts`, `src/routes/_authenticated/master/buyers.tsx` | 32     | Format saja (`prettier`)                                                       |
| `src/components/ui/*.tsx`                                                                                                                      | 6      | `react-refresh/only-export-components` (peringatan dev)                        |

### 2.5 Pemindaian rahasia (T-21)

Pola yang dicari di `git log --all -p`: `sb_secret_`, JWT tiga bagian (`eyJ….eyJ….…`), `BEGIN … PRIVATE KEY`, `sk-ant-`, `AKIA…`, token GitHub, token Cloudflare, URL postgres dengan kata sandi.

Hasilnya 0 untuk semua pola. File yang di-commit dan bernama mirip rahasia hanya `.env`, yang berisi ID proyek Production dan kunci **publik** `sb_publishable_…`. Ini temuan lama F-6 (Info).

Build lokal `.output` juga diperiksa: tidak ada `SUPABASE_SERVICE_ROLE_KEY`, `LOVABLE_CRON_SECRET`, `sb_secret_`, atau JWT. Klien admin `client.server.ts` tidak diimpor oleh kode aplikasi.

## 3. Rincian uji Preview (non-destruktif)

### 3.1 Halaman (T-17)

| Path                                                                                                                                                                               | HTTP                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `/`                                                                                                                                                                                | 307 → `/dashboard`                                                                           |
| `/auth`, `/reset-password`, `/dashboard`, `/activities`, `/activities/new`, `/intake`, `/review`, `/devices`, `/about`, `/share`, `/manifest.webmanifest`, `/sw.js`, `/robots.txt` | 200 (halaman terlindungi hanya mengirim kerangka; data diambil setelah login dan dijaga RLS) |
| `/master-data`, `/tidak-ada-halaman`                                                                                                                                               | 404 (rute data master yang benar adalah `/master/…`)                                         |
| `http://…/auth`                                                                                                                                                                    | 308 → https                                                                                  |

Header di `/auth`:

- `strict-transport-security: max-age=31536000`;
- `content-security-policy: frame-ancestors 'none'; object-src 'none'; base-uri 'self'`;
- `x-frame-options: DENY`;
- `x-content-type-options: nosniff`;
- `referrer-policy: strict-origin-when-cross-origin`;
- `permissions-policy: camera=(), microphone=(), geolocation=(), payment=()`.

CSP **belum** punya `script-src` dan `default-src` (temuan lama T3-11).

### 3.2 API perangkat (T-18)

Semua permintaan ini ditolak oleh Worker **sebelum** memanggil database (`src/lib/device/ingest-server.ts`).

| Permintaan                                   | HTTP | Kode               |
| -------------------------------------------- | ---- | ------------------ |
| GET `/api/device/push`                       | 405  | METHOD_NOT_ALLOWED |
| GET `/api/device/pair`                       | 405  | METHOD_NOT_ALLOWED |
| POST `/api/device/push` tanpa tanda tangan   | 401  | UNAUTHORIZED       |
| POST `/api/device/config` tanpa tanda tangan | 401  | UNAUTHORIZED       |
| POST `/api/device/pair` JSON rusak           | 400  | REQUEST_INVALID    |
| POST `/api/device/pair` kode kosong          | 400  | CODE_INVALID       |
| POST `/api/device/pair` badan 300 KB         | 413  | BODY_TOO_LARGE     |

### 3.3 Database Preview, hanya baca (T-15, T-16)

- Tabel pelacak migration Supabase (`supabase_migrations.schema_migrations`) **tidak ada**. Status migration ditentukan dari objek penanda tiap migration dan dari sidik katalog:
  - penanda 0001–0008 semuanya ada (`is_operator`, `on_auth_user_verified_first_admin`, `protect_message_original`, `berthing_sequences`, kolom `sent_at`, `resolve_review_task`, `ingest_device_push`, `protect_message_status`);
  - `device_auto_mode = {"allowed": false}`.
- Sidik katalog Preview dibandingkan dengan database lokal yang dibangun dari repo:

  | Objek                                                           | Preview | Repo (lokal) | Beda                                                   |
  | --------------------------------------------------------------- | ------- | ------------ | ------------------------------------------------------ |
  | Fungsi `public` (md5 isi, SECURITY DEFINER, `search_path`, ACL) | 68      | 67           | Hanya `rls_auto_enable()` (bawaan Supabase, lihat 4.1) |
  | Policy RLS (md5 `qual` / `with_check` / cmd / roles)            | 54      | 54           | 0                                                      |
  | Hak tabel anon/authenticated                                    | 41      | 41           | 0                                                      |
  | Hak kolom anon/authenticated                                    | 322     | 322          | 0                                                      |
  | Trigger                                                         | 17      | 17           | 0                                                      |
  | Tabel dengan RLS aktif                                          | 30 / 30 | —            | —                                                      |
  | Fungsi SECURITY DEFINER tanpa `search_path`                     | 0       | —            | —                                                      |
  | Bucket storage                                                  | 0       | —            | —                                                      |

- Fungsi yang boleh dipanggil `anon`: hanya `ingest_device_pair`, `ingest_device_config`, dan `ingest_device_push`. Ini memang dirancang, karena HP tidak login; tanda tangan HMAC diperiksa di dalam fungsi.
- RLS sebagai `anon`: `permission denied` untuk activities, activity_events, incoming_messages, review_tasks, audit_logs, user_roles, profiles, app_settings, buyers.
- RLS sebagai pengguna login **tanpa peran**: 0 baris di 9 tabel yang sama. Pada saat yang sama database Preview berisi 3 aktivitas, 16 event, 8 pesan, 2 review, dan 56 audit log.
- Isi Preview (hitungan saja):
  - 1 pengguna (admin);
  - 3 aktivitas: `UJI BG 02`, `UJI BG 05`, dan `PRIMA SAKTI 31` (dibuat manual oleh admin pada 19-12-2026 saat mencoba aplikasi);
  - 8 pesan, semuanya `is_test = true`;
  - penghitung sandar BBA 12/2026 = 31, BC 12/2026 = 3.

### 3.4 Bukti aturan bisnis di data Preview

| Aturan                                          | Data Preview                                                                                     | Kesimpulan                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| HCI & IDS = A/S + 5                             | `UJI BG 02` A/S 08:30 → HCI 08:35 (AUTO). `PRIMA SAKTI 31` A/S 15:10 → HCI 15:15 (AUTO)          | Terverifikasi                                                     |
| COMM = A/S + 10                                 | `UJI BG 02` COMM 08:40 (AUTO)                                                                    | Terverifikasi                                                     |
| Koreksi manusia tidak ditimpa                   | `PRIMA SAKTI 31` COMM 16:10, sumber MANUAL (diubah orang)                                        | Terverifikasi                                                     |
| Final Draft = COMP + 5                          | `UJI BG 02` COMP 13:40 → Final Draft 14:10 dari pesan                                            | **Belum diterapkan** (jam dari pesan yang dipakai)                |
| CSOF tidak sama dengan FINAL                    | `UJI BG 02` punya CSOF 14:30 dan status tetap ACTIVE                                             | Sesuai, tetapi Dashboard menghitungnya sebagai "Selesai hari ini" |
| FINAL perlu CSOF + Laporan muatan + Final Draft | `UJI BG 05` berstatus **COMPLETED** dengan hanya 1 event (ARV)                                   | **Bertentangan**: "Selesai" bisa diberikan tanpa syarat           |
| Nomor sandar pada A/S                           | `PRIMA SAKTI 31` = BBA-12-30, `UJI BG 02` = BBA-12-31. `UJI BG 05` (tanpa A/S) tidak punya nomor | Terverifikasi                                                     |
| Event dari pesan tertelusur                     | Semua event sumber `AI` punya `message_id`                                                       | Terverifikasi                                                     |

## 4. Catatan teknis

### 4.1 `rls_auto_enable()`

Fungsi ini ada di Preview tetapi tidak ada di repo.

- Pemiliknya `postgres`, SECURITY DEFINER, `search_path=pg_catalog`, bertipe `event_trigger`.
- Fungsi ini dipakai oleh event trigger `ensure_rls` untuk otomatis menyalakan RLS pada tabel baru di schema `public`. Ini fitur platform Supabase.
- Fungsi bertipe event trigger tidak bisa dipanggil lewat RPC. Risikonya: Info.

### 4.2 Batasan uji

- Login ke Preview **tidak diuji**, karena tidak ada kredensial yang diberikan dan memang tidak boleh diminta. Pengujian layar setelah login sudah dilakukan di stack lokal pada usability audit 20-12-2026.
- Pengaturan Supabase Auth Preview **tidak bisa dibaca**:
  - Management API menjawab 403 `Missing required permission(s): auth_config_read`;
  - endpoint publik `/auth/v1/settings` tidak bisa dijangkau dari container (host tidak diizinkan).
- Production **tidak diperiksa sama sekali**, karena tidak diizinkan.
- Uji tulis di Preview (staff mencoba menulis dan seterusnya) **tidak dijalankan**, karena dilarang. Penggantinya ada dua: (a) sidik katalog Preview terbukti identik dengan database lokal yang lulus T-05 s.d. T-14, dan (b) uji keamanan Preview 64 cek yang di-rollback pada 20-12-2026 (`docs/JETTYFLOW_PREVIEW_MIGRATION_0008.md`, 63/64, temuan G-03).
- Uji HP Android fisik belum bisa dilakukan, karena belum ada HP cadangan dan izin tertulis perusahaan.
