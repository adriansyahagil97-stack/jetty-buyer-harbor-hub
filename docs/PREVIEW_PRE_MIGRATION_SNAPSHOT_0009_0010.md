# JETTYFLOW — Preview Pre-Migration Snapshot (sebelum 0009 + 0010)

Waktu pengambilan: 22-12-2026 (WITA, BERAU)
Target: Preview, Supabase project `zlwlfngsjnwqhcwslggn`
Kode yang akan diterapkan: branch `fix/review-tasks-rls`, commit `a3d42d5`
Sifat: **baca-saja**. Setiap kueri dijalankan dalam transaksi `set transaction read only`. Tidak ada yang diubah.

---

## 1. Identitas (dipastikan sebelum snapshot)

| Pemeriksaan                     | Hasil                                                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Alamat yang dipakai             | `api.supabase.com/v1/projects/zlwlfngsjnwqhcwslggn/database/query` (Management API). Project ref tertulis tetap di alat query; tidak ada koneksi lain yang dipakai. |
| Kredensial                      | Tidak tersimpan di skrip; disisipkan lingkungan kerja hanya untuk Supabase API. Tidak ada kredensial atau koneksi Production yang dipakai atau tersedia.            |
| Mode transaksi                  | `transaction_read_only = on`                                                                                                                                        |
| Database / versi                | `postgres`, PostgreSQL **17.12**                                                                                                                                    |
| Penanda lingkungan Preview      | Objek migration 0004 (`activity_events`), 0007 (`ingest_devices`), dan 0008 (`_reading_guard`) **ada**. Ketiganya hanya pernah diterapkan ke Preview.               |
| 0009 / 0010                     | **Belum ada**: policy `review read` masih `has_any_role`; tidak ada kolom `processing_outcome` maupun fungsi 0010.                                                  |
| Fungsi yang akan dibungkus 0010 | md5 isi `apply_message_extraction` = `023ed161bae171ec0078a24388336d22`, **sama** dengan yang diuji lokal.                                                          |

Kesimpulan: target dipastikan **Preview**.

---

## 2. A. Jumlah baris

| Tabel               | Baris |
| ------------------- | ----: |
| `activities`        |     3 |
| `activity_events`   |    16 |
| `activity_remarks`  |     0 |
| `incoming_messages` |     8 |
| `review_tasks`      |     2 |
| `ai_extractions`    |     8 |
| `profiles`          |     1 |
| `user_roles`        |     1 |
| `audit_logs`        |    56 |
| `app_settings`      |     3 |

Rincian:

- `incoming_messages`: 6 `PROCESSED` dan 2 `NEEDS_REVIEW`. **Semua 8 ditandai uji** (`is_test`).
- `review_tasks`: 2 `OPEN`.
- `user_roles`: hanya **1 akun (admin)**. Tidak ada akun Staff, Activity Creator, atau Coordinator di Preview.
- Paparan R-1 saat ini: 2 pesan menyimpan `review_task_id` dan alasan Review di `processing_result`. Karena hanya ada akun admin, belum ada pengguna Preview yang bisa memanfaatkannya.

---

## 3. B. RLS dan policy

- **RLS aktif di 30 dari 30 tabel** `public`. Tidak ada yang mati.
- Total 54 policy.

`review_tasks`:

| Policy          | Jenis      | Perintah | Role            | USING                   | WITH CHECK    |
| --------------- | ---------- | -------- | --------------- | ----------------------- | ------------- |
| `review insert` | PERMISSIVE | INSERT   | `authenticated` | —                       | `is_operator` |
| `review read`   | PERMISSIVE | SELECT   | `authenticated` | `has_any_role` (temuan) | —             |
| `review update` | PERMISSIVE | UPDATE   | `authenticated` | `is_reviewer`           | `is_reviewer` |

Tidak ada policy permissive SELECT/ALL tambahan, jadi pemeriksaan `REVIEW_TASKS_EXTRA_SELECT_POLICY` di 0009 akan lolos.

`incoming_messages`:

| Policy                   | Jenis      | Perintah | Role            | USING          | WITH CHECK                                    |
| ------------------------ | ---------- | -------- | --------------- | -------------- | --------------------------------------------- |
| `messages insert`        | PERMISSIVE | INSERT   | `authenticated` | —              | `is_operator` dan `submitted_by = auth.uid()` |
| `messages read`          | PERMISSIVE | SELECT   | `authenticated` | `has_any_role` | —                                             |
| `messages update status` | PERMISSIVE | UPDATE   | `authenticated` | `is_operator`  | `is_operator`                                 |

---

## 4. C. GRANT

| Objek                             | Izin                                                                                                                                                                  |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `review_tasks`                    | `authenticated` = SELECT saja. `service_role` dan `postgres` penuh. `anon` tidak ada.                                                                                 |
| `incoming_messages`               | `authenticated` = SELECT (seluruh tabel, termasuk `processing_result`). UPDATE hanya kolom `processing_status`, `processing_error`, `processed_at`. `anon` tidak ada. |
| `ai_extractions`, `audit_logs`    | `authenticated` = SELECT. `anon` tidak ada.                                                                                                                           |
| Semua tabel `public`              | **Tidak ada izin untuk `anon`** di tingkat tabel maupun kolom.                                                                                                        |
| Publikasi realtime, view, matview | Tidak ada.                                                                                                                                                            |
| Trigger `incoming_messages`       | `protect_message_original`, `protect_message_status`.                                                                                                                 |

---

## 5. Perbandingan dengan isi repository (tidak ada perubahan "asing")

Katalog Preview dibandingkan dengan database lokal PostgreSQL 17.12 yang dibangun hanya dari file migration 0000–0008 di repository.

| Bagian                                            | Preview | Lokal | Selisih            |
| ------------------------------------------------- | ------: | ----: | ------------------ |
| Status RLS tabel                                  |      30 |    30 | 0                  |
| Policy (nama, jenis, role, ekspresi)              |      54 |    54 | 0                  |
| Izin tabel                                        |      30 |    30 | 0                  |
| Izin kolom                                        |      12 |    12 | 0                  |
| Fungsi (isi, SECURITY DEFINER, search_path, izin) |      68 |    67 | 1 (lihat di bawah) |
| Trigger                                           |      17 |    17 | 0                  |

Satu-satunya selisih adalah `rls_auto_enable()`:

- Fungsi bawaan **platform Supabase**, bukan dari migration kita.
- Dijalankan oleh event trigger `ensure_rls` saat `CREATE TABLE` untuk otomatis menyalakan RLS pada tabel baru di `public`.
- Jenisnya `event_trigger`, jadi tidak bisa dipanggil pengguna atau API.
- Tidak bersinggungan dengan 0009/0010, karena keduanya tidak membuat tabel baru. Tidak perlu tindakan.

---

## 6. Hash data (untuk dibandingkan sesudah migration)

md5 dari seluruh isi baris, diurutkan berdasarkan id.

| Data                                      | md5                                |
| ----------------------------------------- | ---------------------------------- |
| `incoming_messages` (semua kolom)         | `5e43992b8b65a219b163a1229b69b0b6` |
| `incoming_messages.raw_text` (pesan asli) | `8f327fac8cb68f2e854496086761079c` |
| `incoming_messages.processing_result`     | `35008bfd159786536b55c7e0d576e28d` |
| `review_tasks`                            | `d097c6419cdcd996a1736603d43bdb8b` |
| `activities`                              | `1dd8c8728277d53b9ba33904bcec580b` |
| `activity_events`                         | `4cc97ce0d22112d818c1245d1d71bb1b` |
| `activity_remarks` (kosong)               | `d41d8cd98f00b204e9800998ecf8427e` |
| `ai_extractions`                          | `81fb0cd21f43821e57fc50e87ef0aebd` |
| `user_roles`                              | `31381e487a3ce56daf9d54f2cbf12462` |
| `audit_logs`                              | `134179c200c79ce6e629c654a9215b5c` |
| `app_settings`                            | `a21d0d7d7cc9563862ab8ccbf30c898f` |
| `profiles`                                | `fdb099f8c83c87d0d62db456d9e9e17d` |

Harapan sesudah 0009 + 0010:

- Semua hash di atas **tetap sama**, kecuali hash `incoming_messages` "semua kolom", yang berubah **hanya** karena ada kolom baru `processing_outcome`.
- Hash `raw_text` dan `processing_result` harus tetap sama.
- Hash `incoming_messages` tanpa kolom `processing_outcome` harus sama dengan `5e43992b…`.
- `audit_logs` tetap 56, karena `incoming_messages` tidak punya trigger audit.

---

## 7. Catatan untuk Tahap B

1. **Hanya ada akun admin di Preview.** Pemeriksaan role Staff, Activity Creator, Coordinator, dan tanpa role sesudah migration bisa dilakukan baca-saja dengan klaim JWT simulasi di dalam transaksi read-only, tanpa membuat akun. Uji tampilan "Akses terbatas" di HP butuh akun uji Staff/Creator, dan membuat akun memerlukan persetujuan tersendiri.
2. Semua prasyarat 0009 dan 0010 terpenuhi: 0004–0008 ada, tidak ada policy tambahan, fungsi yang dibungkus identik dengan versi yang diuji, dan tidak ada izin `anon`.
3. Backfill 0010 akan mengisi `processing_outcome` untuk **8** pesan.

---

## 8. Lokasi data mentah dan konfirmasi

- Data mentah snapshot (JSON): `/tmp/claude-0/s/241717331604/scratchpad/b0/` (folder kerja sementara, tidak di repository): identitas, jumlah baris, RLS, policy, izin tabel dan kolom, fungsi, trigger, lain-lain, hash, serta katalog lokal pembanding.
- Preview: **tidak diubah**. Production: **tidak disentuh** dan tidak dapat diakses dari lingkungan ini.
- Tidak ada migration, commit, push, merge, atau deploy. Tidak ada secret yang ditampilkan.
- Database lokal pembanding sudah dimatikan.
