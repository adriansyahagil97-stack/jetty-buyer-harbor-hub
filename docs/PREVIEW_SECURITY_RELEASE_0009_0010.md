# JETTYFLOW — Security Release Preview: Migration 0009 + 0010, merge ke `dev`, deploy Preview

Tanggal: 22-12-2026 (WITA, BERAU). Dijalankan atas persetujuan pemilik ("Phase B: Controlled Security Release to PREVIEW", Pilihan B).
Hasil: **SELESAI DAN TERVERIFIKASI.** Production tidak disentuh.

| Langkah                 | Waktu (WITA)      | Hasil                                                                          |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------ |
| Pre-flight dan snapshot | 16:30–16:44       | Preview identik dengan snapshot B0; cadangan isi 30 tabel (122 baris) disimpan |
| Migration 0009 (2×)     | 16:44:26–16:44:59 | Berhasil; run kedua identik; uji role 7/7                                      |
| Migration 0010 (2×)     | 16:45:47–16:46:08 | Berhasil; semua pemeriksaan bawaan migration lolos di kedua run                |
| Push merge ke `dev`     | 16:46:10          | `ac66fb6..87d2782`                                                             |
| Aplikasi baru tayang    | 16:47:33          | 81/81 file JS identik byte-per-byte dengan build `87d2782`                     |
| Periode gangguan        | 16:45:49–16:47:33 | **±1 menit 44 detik**: daftar "Pesan terakhir" aplikasi lama tidak bisa dimuat |
| Verifikasi menyeluruh   | 16:48–17:00       | Data utuh; uji role 37/37; katalog identik dengan versi yang diuji lokal       |

---

## 1. Identitas database Preview

- Project `zlwlfngsjnwqhcwslggn`, alamatnya tertulis tetap di alat query (Supabase Management API). PostgreSQL 17.12.
- Tanda Preview: objek migration 0004, 0007, dan 0008 ada (hanya pernah diterapkan ke Preview). Kredensial Production tidak ada di lingkungan kerja.
- Semua kueri pemeriksaan memakai transaksi `read only`. Uji role memakai satu transaksi yang **selalu dibatalkan** di akhir.

## 2. Release preflight

| Pemeriksaan                       | Hasil                                                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `fix/review-tasks-rls`            | `a3d42d5` (lokal = GitHub)                                                                                                  |
| `dev` sebelum merge               | `ac66fb6` (sesuai); merge-base = `ac66fb6`; 0 commit `dev` yang belum ada di branch perbaikan, jadi tidak ada yang tertimpa |
| Isi merge                         | 2 commit (`8d2ec6f`, `a3d42d5`), 21 file; tree hasil merge **sama persis** dengan `a3d42d5`                                 |
| File migration                    | md5 0009, 0010, dan kedua rollback sama dengan commit `a3d42d5`                                                             |
| Tujuh dokumen audit lama          | Tidak ikut (tetap untracked)                                                                                                |
| Tes pada hasil merge              | TypeScript 0 error; Vitest **351/351**; build berhasil                                                                      |
| Target deploy                     | Worker `jettyflow-preview` (`wrangler.jsonc`), dibangun Cloudflare Workers Builds dari `dev`                                |
| Versi yang tayang sebelum release | Build `ac66fb6`: 81/81 file JS identik dengan build lokal `ac66fb6` (nilai build publik Preview)                            |
| Urutan terkendali                 | Deploy hanya dipicu push ke `dev`; push dilakukan segera setelah 0010                                                       |

## 3. Migration

### 0009 — Review Queue hanya untuk Admin dan Coordinator

- Satu-satunya perubahan: policy `review read` di `review_tasks` dari `has_any_role` menjadi **`is_reviewer`**.
- Data, izin tabel dan kolom, fungsi, serta trigger **tidak berubah**.
- Run kedua: snapshot identik dengan run pertama.
- Uji role sesudah 0009 (7/7):

| Role               | Isi `review_tasks`           |
| ------------------ | ---------------------------- |
| Admin              | 2 (semua)                    |
| Coordinator        | 2 (semua)                    |
| Activity Creator   | 0                            |
| Staff              | 0                            |
| Login tanpa role   | 0                            |
| Tanpa login (anon) | ditolak: "permission denied" |

Skrip uji yang sama di database lokal sebelum 0009 **gagal** untuk Creator dan Staff (keduanya melihat 1). Jadi uji ini memang mendeteksi celahnya.

### 0010 — detail Review di hasil pesan hanya untuk Admin dan Coordinator

| Perubahan                                                           | Sesudah                                                                                                                                                                     |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kolom baru `processing_outcome`                                     | Ada; terisi untuk **8/8** pesan; isinya sama dengan hasil penyaringan `processing_result`; **0** berisi `review_task_id` atau alasan Review                                 |
| Izin `incoming_messages`                                            | SELECT seluruh tabel untuk `authenticated` dicabut, diganti SELECT per kolom (15 kolom) **tanpa** `processing_result`; UPDATE 3 kolom status tetap; `anon` tetap tanpa izin |
| `apply_message_extraction`                                          | Kini pembungkus: Admin dan Coordinator mendapat hasil lengkap, role lain hasil tersaring                                                                                    |
| `_apply_message_extraction_core`                                    | Fungsi lama yang diganti nama; isi **identik** (md5 `023ed161…`); tidak bisa dipanggil `authenticated` atau `anon`                                                          |
| `get_message_processing_result(uuid)`                               | Baru; hanya Admin dan Coordinator (role lain: FORBIDDEN; anon: permission denied)                                                                                           |
| `_intake_result_without_review(jsonb)`, `sync_processing_outcome()` | Baru; hanya `postgres`                                                                                                                                                      |
| Trigger                                                             | + `sync_processing_outcome` (BEFORE INSERT OR UPDATE) di `incoming_messages`                                                                                                |

Run kedua berhasil; semua pemeriksaan bawaan migration (`R1_*`) lolos lagi.

**Katalog Preview sesudah release identik** dengan database lokal teruji (0000–0008, 0009 dua kali, 0010 dua kali):

| Bagian           | Preview | Lokal teruji | Hasil                                                                           |
| ---------------- | ------: | -----------: | ------------------------------------------------------------------------------- |
| Status RLS tabel |      30 |           30 | sama                                                                            |
| Policy           |      54 |           54 | sama                                                                            |
| Izin tabel       |      30 |           30 | sama                                                                            |
| Izin kolom       |      27 |           27 | sama                                                                            |
| Trigger          |      18 |           18 | sama                                                                            |
| Fungsi           |      72 |           71 | sama, kecuali `rls_auto_enable()` (fungsi platform Supabase, lihat snapshot B0) |

## 4. Perbandingan data sebelum dan sesudah

| Data                                                                     | Sebelum        | Sesudah     | Hasil                                                |
| ------------------------------------------------------------------------ | -------------- | ----------- | ---------------------------------------------------- |
| Jumlah baris 10 tabel                                                    | sama dengan B0 | sama        | **tidak berubah**                                    |
| Total baris 30 tabel `public`                                            | 122            | 122         | **tidak berubah**                                    |
| `auth.users`                                                             | 1              | 1           | tidak berubah                                        |
| `incoming_messages.raw_text` (pesan asli)                                | `8f327fac…`    | `8f327fac…` | **identik**                                          |
| `incoming_messages.processing_result`                                    | `35008bfd…`    | `35008bfd…` | **identik**                                          |
| `incoming_messages` tanpa kolom baru                                     | `5e43992b…`    | `5e43992b…` | **identik**                                          |
| `incoming_messages` semua kolom                                          | `5e43992b…`    | `804d0fcf…` | berubah hanya karena kolom baru `processing_outcome` |
| `review_tasks`                                                           | `d097c641…`    | `d097c641…` | identik                                              |
| `activities`, `activity_events`, `activity_remarks`                      | B0             | B0          | identik                                              |
| `ai_extractions`, `audit_logs`, `app_settings`, `profiles`, `user_roles` | B0             | B0          | identik                                              |

Tidak ada data yang hilang atau berubah di luar pengisian `processing_outcome`.

## 5. Uji keamanan semua role (Preview, 37/37 lulus)

- **Admin:** akun Preview yang sudah ada.
- **Coordinator, Activity Creator, Staff, login tanpa role:** identitas sementara di dalam satu transaksi yang selalu dibatalkan, sama dengan metode uji 0008.
  - Sesudah uji: `auth.users` tetap 1, `user_roles` 1, pesan 8, Review 2, skema uji tidak tersisa.
  - Tidak ada akun yang tersimpan atau bisa dipakai login.

| Pemeriksaan                                                  | Admin   | Coordinator | Creator   | Staff     | Tanpa role | Anon    |
| ------------------------------------------------------------ | ------- | ----------- | --------- | --------- | ---------- | ------- |
| Isi Review Queue                                             | 2       | 2           | 0         | 0         | 0          | ditolak |
| Detail Review lengkap (RPC)                                  | ada     | ada         | FORBIDDEN | FORBIDDEN | FORBIDDEN  | ditolak |
| Kolom `processing_result` / `select *` / `to_jsonb` / filter | ditolak | ditolak     | ditolak   | ditolak   | ditolak    | ditolak |
| Daftar pesan (`processing_outcome`)                          | 8       | —           | 8         | 8+        | 0          | ditolak |
| `processing_outcome` berisi detail Review                    | 0       | —           | 0         | 0         | —          | —       |
| Fungsi inti `_apply_message_extraction_core`                 | —       | —           | ditolak   | —         | —          | —       |
| Ubah `processing_outcome`                                    | —       | —           | ditolak   | —         | —          | —       |

- **Alur Activity Creator tetap berjalan.** Kirim pesan `[UJI]` → masuk Review → jawaban tanpa `review_task_id` atau alasan → `processing_outcome` tersinkron dan tersaring. Pesan uji ikut dibatalkan.
- "8+" untuk Staff: pesan uji Creator masih ada di dalam transaksi yang sama saat diperiksa.
- Uji langsung ke API Supabase Preview (HTTP) tidak bisa dijalankan: alamat `zlwlfngsjnwqhcwslggn.supabase.co` tidak diizinkan jaringan sesi ini. Uji API serupa (PostgREST, 23 + 42 + 64 serangan) sudah lulus di PostgreSQL 17 lokal pada tahap A.

## 6. GitHub dan deployment

| Hal                             | Nilai                                                                                                                                                                                                                                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commit merge di `dev`           | `87d2782` "Merge fix/review-tasks-rls into dev: Review Queue security (0009, 0010, R-1, R-2)"                                                                                                                                                                                                 |
| Push                            | Berhasil (`ac66fb6..87d2782`), dicek di GitHub                                                                                                                                                                                                                                                |
| `main`                          | `119b0e6` (tidak berubah)                                                                                                                                                                                                                                                                     |
| `fix/review-tasks-rls`          | `a3d42d5` (tidak berubah)                                                                                                                                                                                                                                                                     |
| URL Preview                     | https://jettyflow-preview.adriansyahagil97.workers.dev                                                                                                                                                                                                                                        |
| Versi aktif                     | Build `87d2782`: 81/81 file JS identik byte-per-byte dengan build lokal; tanda kode baru ("Akses terbatas", "Menunggu pemeriksaan Administrator", `processing_outcome`) ada                                                                                                                   |
| Halaman                         | `/` → 307 ke `/dashboard`; `/auth`, `/about`, `/intake`, `/review`, `/devices` → 200; HSTS dan CSP aktif                                                                                                                                                                                      |
| Status Workers Builds di GitHub | "failure" (08:47:37 UTC), padahal aplikasi baru sudah tayang 08:47:33 UTC. Status yang sama muncul di **semua** build `dev` sejak 19-12-2026, termasuk build yang terbukti tayang. Penyebabnya tidak bisa dilihat dari sini (tidak ada akses Cloudflare); kemungkinan langkah sesudah deploy. |

## 7. Pemeriksaan fitur aplikasi

Kueri persis dari aplikasi baru dijalankan ke Preview sebagai Admin (transaksi read-only):

| Fitur                                           | Hasil                                      |
| ----------------------------------------------- | ------------------------------------------ |
| Pesan Masuk — "Pesan terakhir"                  | 8 pesan (kolom baru `processing_outcome`)  |
| Dashboard — pesan terakhir                      | 1 baris                                    |
| Review Queue — terbuka (dengan teks pesan asli) | 2, teks pesan tampil                       |
| Review Queue — riwayat keputusan                | 0 (memang belum ada keputusan)             |
| Detail Review lengkap (Admin)                   | berisi `review_task_id`                    |
| Perangkat — hitung pesan                        | memakai kolom `id`/`device_id` (diizinkan) |
| Kirim pesan                                     | berhasil di uji role (bagian 5)            |

- Kode aplikasi baru hanya membaca kolom yang diizinkan. Tidak ada lagi kueri yang membaca `processing_result` langsung.
- **Belum diuji:** login dan tampilan halaman di HP. Saya tidak punya akun untuk login, dan Preview hanya punya akun Admin. Tampilan "Akses terbatas" untuk Staff/Creator diuji dengan tes otomatis (Vitest), belum di layar nyata.

## 8. Temuan dan risiko yang tersisa

1. **Production masih rentan** (R-3): 0009/0010 belum diterapkan di Production (Lovable Cloud). Butuh rencana dan persetujuan terpisah.
2. **Status "failure" Workers Builds** perlu dicek pemilik di dashboard Cloudflare → Worker `jettyflow-preview` → Deployments/Builds. Deploy-nya sendiri terbukti berhasil.
3. Catatan informasi dari tinjauan akhir tetap terbuka: FR-8 (search_path), FR-9 (`ai_extractions` terbaca semua role), FR-10 (izin bawaan Lovable bisa membuka ulang R-1 di Production).
4. Rollback tersedia tapi **tidak dijalankan**: `0010_message_result_privacy_down.sql` lalu `0009_review_tasks_reviewer_read_down.sql`, dan revert merge `87d2782` bila perlu. Semuanya butuh persetujuan.

## 9. Konfirmasi

- **Production tidak disentuh** dan tidak dapat diakses dari lingkungan ini.
- Tidak ada login ke akun Google, email, GitHub, Cloudflare, atau Lovable. Tidak ada perubahan pengaturan akun, password, MFA, secret, token, API key, billing, permissions, domain, DNS, environment variables, atau konfigurasi Worker. Tidak ada kredensial baru.
- Perubahan hanya: migration 0009 dan 0010 di database Preview, merge `fix/review-tasks-rls` → `dev` (push), dan deploy otomatis Preview yang dipicu push tersebut.
- Bukti mentah (snapshot sebelum/sesudah, cadangan tabel, hasil uji): `/tmp/claude-0/s/241717331604/scratchpad/b2/`.
