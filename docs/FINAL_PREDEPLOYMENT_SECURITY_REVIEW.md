# JETTYFLOW — Final Pre-Deployment Security Review (0009 + 0010 + R-1/R-2)

Tanggal: 22-12-2026 (WITA, BERAU)
Branch: `fix/review-tasks-rls` (dari `dev` @ `ac66fb6`), commit lokal `8d2ec6f` (0009). Pekerjaan R-1/R-2 dan pemeriksaan ini **belum di-commit**.
Status: **tidak ada migration yang diterapkan ke Preview atau Production.** Tidak ada commit, push, merge, atau deploy.

---

## 1. Ringkasan dan keputusan

| Hal                        | Keputusan                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Migration 0009 ke Preview  | **SIAP**                                                                                                      |
| Migration 0010 ke Preview  | **SIAP DENGAN SYARAT**: diterapkan bersama deploy aplikasi baru (bagian 9), setelah perbaikan pemeriksaan ini |
| Kode aplikasi R-1/R-2      | **SIAP**                                                                                                      |
| Production (Lovable Cloud) | **BELUM SIAP**: butuh rencana terpisah dan persetujuan eksplisit                                              |

Pemeriksaan ini tidak mengandalkan laporan sebelumnya. SQL, TypeScript, dan tes dibaca ulang langsung. Semua pengujian diulang, termasuk di **PostgreSQL 17.12, versi yang sama dengan Preview**. Pengujian sebelumnya hanya memakai PostgreSQL 16.

Pemeriksaan ini menemukan **7 kelemahan** di file yang belum diterapkan: 5 di migration/rollback, 1 di cakupan pengujian, dan 1 kosmetik. Tidak ada yang membocorkan data pada kondisi Preview saat ini. Ketujuhnya **sudah diperbaiki di file lokal dan diuji ulang** (bagian 5). Tiga catatan informasi tetap terbuka (bagian 7). Tidak ada temuan Critical atau High yang terbuka untuk Preview.

---

## 2. Cara pemeriksaan

1. Membaca langsung `0009`, `0010`, kedua rollback, fungsi asli dari `0005`/`0007`/`0008`, semua policy, GRANT, trigger, dan fungsi yang menyentuh `review_tasks` atau `processing_result`.
2. Membaca langsung semua kode aplikasi yang membaca `incoming_messages` atau `review_tasks`, atau menautkan ke `/review`.
3. Memeriksa kondisi Preview **baca-saja** (transaksi `read only`): versi, izin tabel dan kolom, trigger, publikasi realtime, isi fungsi.
4. Menguji ulang di database lokal sementara, PostgreSQL 16 dan 17.12. Binary 17.12 berasal dari paket npm `@embedded-postgres/linux-x64`, di `/var/tmp/pg17`, port 5434, hanya lokal.
5. Menulis serangan tambahan lewat API (PostgREST) dan skenario kegagalan migration.

---

## 3. Migration 0009 (`review_tasks`)

| Pertanyaan                                                   | Jawaban dan bukti                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hanya admin dan coordinator yang bisa membaca?               | **Ya.** Policy `review read` memakai `is_reviewer(auth.uid())`. Bukti: RLS 31/31, API 23/23 (non-reviewer 0 baris, anon 401), kueri Review Queue asli aplikasi: Admin/Coordinator 200 dengan data, Creator/Staff 200 dengan 0 baris.                                                   |
| Ada policy SELECT/ALL lain yang membuka akses lewat OR?      | **Tidak ada.** Migration berhenti bila ada. Diuji: policy SELECT `TO public` dan policy `FOR ALL` tambahan → ditolak `REVIEW_TASKS_EXTRA_SELECT_POLICY` tanpa mengubah apa pun. Policy RESTRICTIVE (hanya mempersempit) → diterima.                                                    |
| GRANT `anon`, `public`, `authenticated` tepat?               | **Ya.** `anon` dan `public` dicabut semua. `authenticated` tetap punya SELECT tingkat tabel (diperlukan agar Admin/Coordinator bisa membaca; RLS yang menyaring). Tidak ada INSERT/UPDATE/DELETE untuk `authenticated` (sejak 0006).                                                   |
| RLS benar-benar aktif?                                       | **Ya.** 0009 menyalakannya. Diuji: RLS sengaja dimatikan dan anon diberi SELECT → setelah 0009 RLS menyala lagi dan SELECT anon tercabut.                                                                                                                                              |
| `is_reviewer` aman dan tidak bisa dimanipulasi?              | **Ya.** SECURITY DEFINER, `search_path = public`, membaca `user_roles`. Hanya bisa menanyakan diri sendiri kecuali Admin. Diuji lewat API: Coordinator, Creator, dan Staff menanyakan id Admin → `false`. `user_roles` hanya bisa diubah Admin.                                        |
| Pemeriksaan di migration benar-benar menggagalkan penerapan? | **Ya.** Semua di dalam satu transaksi, sehingga `raise exception` membatalkan seluruh perubahan (diuji).                                                                                                                                                                               |
| Aman dijalankan berulang?                                    | **Ya.** Dua kali berturut-turut di PostgreSQL 16 dan 17.                                                                                                                                                                                                                               |
| Rollback benar?                                              | **Ya.** Hash policy setelah rollback sama persis dengan sebelum 0009 (PostgreSQL 17).                                                                                                                                                                                                  |
| Jalur lain ke data Review?                                   | Diperiksa semua fungsi yang menyentuh `review_tasks`. Yang bisa dipanggil pengguna hanya `resolve_review_task` (memeriksa `is_reviewer`) dan `ingest_device_delete_test_data` (memeriksa Admin). Tidak ada view. Tidak ada publikasi realtime di Preview. `audit_logs` hanya reviewer. |

---

## 4. Migration 0010 (`incoming_messages.processing_result`)

| Pertanyaan                                                      | Jawaban dan bukti                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Izin per kolom aman?                                            | **Ya.** `authenticated` membaca semua kolom kecuali `processing_result`. `anon` tidak punya izin kolom apa pun. Izin lewat `PUBLIC` juga dicabut.                                                                                                                                                                                                                                                              |
| `select *`, `to_jsonb`, filter, join, dan jalur PostgREST lain? | **Semuanya ditolak** untuk semua role. Total 64 serangan tambahan: embed lewat `ai_extractions` dan `review_tasks`, `order=`, filter `is.null`, filter `cs.` JSON, HEAD count + filter, alias, cast `::text`, PATCH `return=representation`, tulis `processing_result`, tulis `processing_outcome`, INSERT langsung, panggil fungsi internal. Di SQL: `select *`, baris utuh, `to_jsonb(row)` ditolak (45/45). |
| `processing_outcome` selalu dihitung dari data asli?            | **Ya.** Trigger BEFORE INSERT/UPDATE `sync_processing_outcome` (SECURITY DEFINER) menghitung ulang setiap kali. Trigger ini berjalan terakhir (urutan abjad setelah `protect_message_original` dan `protect_message_status`), dan dua trigger itu tidak mengubah `processing_result`.                                                                                                                          |
| Pengguna bisa memalsukan hasil tersaring?                       | **Tidak.** Pengguna tidak punya izin tulis ke kolom itu (403). Bila pemilik database menulis nilai palsu, trigger langsung menghitung ulang (diuji). Filter memakai daftar-izin (whitelist): kunci baru di masa depan tidak ikut tampil.                                                                                                                                                                       |
| RPC `get_message_processing_result` memeriksa role?             | **Ya.** `FORBIDDEN` untuk selain Admin/Coordinator, diperiksa **sebelum** mencari pesan, sehingga tidak bisa dipakai menebak id. Anonim 401.                                                                                                                                                                                                                                                                   |
| `apply_message_extraction`?                                     | Nama, argumen, dan perilaku sama. Core asli memeriksa `is_operator` (Staff tetap `FORBIDDEN`). Pembungkus memberi jawaban lengkap hanya ke reviewer. Core tidak bisa dipanggil `authenticated`/`anon`. Jalur HP (`ingest_device_push`) hanya meneruskan `status`/`applied`/`reviews`, jadi tidak terdampak (device 55/55). Alur duplikat di aplikasi juga lewat pembungkus.                                    |
| SECURITY DEFINER dan `search_path`?                             | Semua fungsi baru memakai `set search_path = public`, dan semua tabel/fungsi dirujuk dengan nama skema lengkap. Catatan informasi FR-8 (bagian 7).                                                                                                                                                                                                                                                             |
| Data berubah?                                                   | **Tidak.** Hash `incoming_messages` (termasuk `processing_result` dan `raw_text`), `review_tasks`, `activity_events`, `activities`, dan `ai_extractions` identik sebelum dan sesudah 0010. Hanya kolom baru yang terisi.                                                                                                                                                                                       |
| Aman dijalankan berulang?                                       | **Ya** (2× di setiap pengujian, PostgreSQL 16 dan 17).                                                                                                                                                                                                                                                                                                                                                         |
| Rollback benar?                                                 | **Ya, persis.** Izin tabel, izin kolom, fungsi (isi dan izin), policy, dan trigger sama dengan sebelum 0010, dan data sama (setelah perbaikan FR-5). Pasang ulang setelah rollback (2×) berhasil.                                                                                                                                                                                                              |

---

## 5. Temuan pemeriksaan ini dan perbaikannya

| ID   | Temuan                                                                                                                                                                                                                                         | Level  | Status                                                                                                                                                                                          |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-1 | Bila 0005 dijalankan ulang lalu 0010 dijalankan lagi, 0010 tetap memakai **core lama** dan membuang fungsi 0005 yang baru tanpa peringatan.                                                                                                    | Medium | **Diperbaiki.** 0010 mendeteksi bahwa fungsi aktif bukan pembungkus, lalu menjadikannya core baru. Diuji dengan penanda: core = fungsi terbaru, hanya satu core, tidak bisa dipanggil pengguna. |
| FR-2 | 0010 bisa dijalankan tanpa 0009. Detail Review akan tetap bocor lewat `review_tasks`, padahal 0010 terlihat berhasil.                                                                                                                          | Low    | **Diperbaiki.** Berhenti dengan `R1_REQUIRES_0009` tanpa mengubah apa pun (diuji).                                                                                                              |
| FR-3 | Pencabutan tingkat tabel tidak menghapus izin **per kolom** milik `anon`/`PUBLIC`, dan pemeriksaan `has_table_privilege` tidak melihatnya. Preview **tidak** punya izin seperti itu (diperiksa baca-saja), jadi ini pengaman untuk masa depan. | Low    | **Diperbaiki.** Izin kolom `anon`/`PUBLIC` dicabut, dan pemeriksaan memakai `has_any_column_privilege`. Diuji dengan menyuntikkan izin kolom ke `anon` dan `PUBLIC`.                            |
| FR-4 | Pemeriksaan akhir hanya mengecek 2 kolom, tidak mengecek pembungkus dan trigger, dan tidak mengecek eksekusi core oleh `anon`.                                                                                                                 | Low    | **Diperbaiki.** Semua kolom diperiksa, ditambah `R1_WRAPPER_NOT_IN_PLACE`, `R1_TRIGGER_NOT_ACTIVE`, dan core untuk `anon`.                                                                      |
| FR-5 | Rollback 0010 meninggalkan izin per kolom yang berlebih, sehingga klaim "kembali persis" tidak sepenuhnya benar. Tidak berbahaya, tetapi menyesatkan.                                                                                          | Low    | **Diperbaiki.** Izin kolom dicabut sebelum izin tabel dikembalikan. Dibuktikan lewat perbandingan `relacl` + `attacl` + fungsi + policy + trigger.                                              |
| FR-6 | Semua pengujian sebelumnya hanya di PostgreSQL 16, sedangkan Preview memakai **17.12**.                                                                                                                                                        | Info   | **Diperbaiki.** Semua suite, API, skenario kegagalan, dan end-to-end diulang di 17.12 dengan hasil sama.                                                                                        |
| FR-7 | Komentar penjelas Review Queue berpindah ke komponen yang salah (kosmetik).                                                                                                                                                                    | Info   | **Diperbaiki.**                                                                                                                                                                                 |

---

## 6. Kode aplikasi (R-2) dan kompatibilitas R-1

- `/review`: loader membaca akun dulu dan **tidak** meminta data Review untuk non-reviewer. Komponen menampilkan "Akses terbatas". Menu Review Center, ReviewBell, dan kartu Review di Dashboard sudah digerbangi `can(roles, "review")`, dan hitungan Review hanya dimuat untuk reviewer.
- Pesan Masuk: tautan "Lihat Review Queue" dan alasan Review hanya untuk reviewer. Nilai bawaan `canReview = false` membuat tampilan tertutup bila lupa diisi.
- Semua kueri aplikasi ke `incoming_messages` memakai kolom eksplisit yang tetap boleh dibaca: Dashboard (`received_at, processing_status`), Perangkat (HEAD count `id`), Pesan Masuk (`processing_outcome`), dan embed di Review Queue (`raw_text, sent_at, chat_label, is_test, channel`). `markFailed` hanya UPDATE tanpa membaca balik. Tidak ada kode yang masih membaca `processing_result`.
- Uji mutasi: pengaman dilepas sementara → 8 tes gagal; dikembalikan → lulus.

---

## 7. Risiko yang masih terbuka

| ID    | Risiko                                                                                                                                                                                                                                                | Level                   | Rekomendasi                                                                                                     |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------- |
| R-3   | Production (Lovable Cloud) memakai policy dan fungsi yang sama dan **masih rentan** terhadap temuan awal dan R-1.                                                                                                                                     | High (sampai ditangani) | Rencana terpisah lewat Lovable, dengan persetujuan eksplisit.                                                   |
| R-9   | Aplikasi dan 0010 harus satu paket. Selama jeda deploy (sekitar 2–3 menit), daftar "Pesan terakhir" di Pesan Masuk bisa gagal dimuat.                                                                                                                 | Medium (operasional)    | Ikuti urutan di bagian 9. Preview hampir tanpa pengguna, jadi dampaknya kecil.                                  |
| FR-8  | Fungsi SECURITY DEFINER memakai `search_path = public` tanpa `pg_temp`. Tidak bisa dieksploitasi karena semua objek dirujuk lengkap dan pengguna API tidak bisa membuat objek sementara. Sama dengan pola 0005–0008.                                  | Info                    | Seragamkan ke `public, pg_temp` dalam pengerasan terpisah.                                                      |
| FR-9  | `ai_extractions` (dapat dibaca semua role) menyimpan hasil pembacaan untuk item Review: jenis kejadian, waktu, tongkang. **Tanpa** `review_task_id` dan alasan. Isinya berasal dari teks pesan yang memang sudah bisa dibaca Staff (keputusan SH-09). | Info / keputusan        | Pemilik memutuskan apakah `ai_extractions` perlu dibatasi untuk reviewer.                                       |
| FR-10 | Migration Lovable (`drizzle/0000`, `0003`) berisi `grant select on incoming_messages to authenticated`. Migration Lovable di masa depan yang memberi izin serupa akan membuka R-1 lagi tanpa terlihat.                                                | Low                     | Jalankan `dbtest_message_privacy.sql` setelah setiap migration. Wajib dipertimbangkan dalam rencana Production. |
| R-6   | Staff tetap bisa membaca isi pesan mentah dan status `NEEDS_REVIEW` (keputusan SH-09).                                                                                                                                                                | Info / keputusan        | Sesuai keputusan saat ini.                                                                                      |

---

## 8. Hasil pengujian (semua lokal, database sementara)

| Pengujian                                                           | PostgreSQL 16   | PostgreSQL 17.12 |
| ------------------------------------------------------------------- | --------------- | ---------------- |
| `dbtest.sql`                                                        | 80/80           | 80/80            |
| `dbtest_intake.sql`                                                 | 59/59           | 59/59            |
| `dbtest_review.sql`                                                 | 23/23           | 23/23            |
| `dbtest_device.sql`                                                 | 55/55           | 55/55            |
| `dbtest_guard.sql`                                                  | 37/37           | 37/37            |
| `dbtest_guard_deep.sql`                                             | 49/49           | 49/49            |
| `dbtest_review_rls.sql`                                             | 31/31           | 31/31            |
| `dbtest_message_privacy.sql`                                        | 45/45           | 45/45            |
| `guard_corpus.ts`                                                   | 151/0           | 151/0            |
| `parser_pipeline.ts`                                                | 71/71           | 71/71            |
| Skenario kegagalan 0010 (FR-1..FR-5, rollback, data)                | 15/15           | 15/15            |
| Skenario kegagalan 0009 (policy tambahan, RLS mati, anon, rollback) | —               | 8/8              |
| API `review_tasks` (PostgREST)                                      | 23/23           | 23/23            |
| API privasi `processing_result`                                     | 42/42           | 42/42            |
| API serangan tambahan (embed, order, filter, cast, PATCH, INSERT)   | 64/64           | 64/64            |
| End-to-end `stage2_e2e.ts` (Worker aplikasi lokal)                  | 140/140         | 140/140          |
| Vitest aplikasi                                                     | 351/351         |                  |
| TypeScript, ESLint, Prettier, build                                 | bersih/berhasil |                  |

Catatan kejujuran:

- Hasil PostgreSQL 16 untuk "API privasi" dan "End-to-end" berasal dari 0010 sebelum perbaikan FR-1..FR-5. Setelah perbaikan, keduanya diulang di 17.12 (versi Preview) dan suite database diulang di kedua versi.
- Dua kegagalan awal di skenario 0009 disebabkan sintaks SQL yang salah **di skrip tes saya**, bukan di migration. Setelah skrip diperbaiki, 8/8 lulus.

---

## 9. Kondisi Preview (dibaca, tidak diubah) dan prosedur penerapan

Fakta Preview saat ini (transaksi baca-saja):

- PostgreSQL 17.12.
- `incoming_messages`: 8 pesan, semuanya punya `processing_result`, 18 kolom.
- Izin tabel: `authenticated` hanya SELECT. `anon` tanpa izin tabel maupun kolom. Tidak ada publikasi realtime.
- Trigger: `protect_message_original`, `protect_message_status`.
- Isi `apply_message_extraction` di Preview (md5 `023ed161…`) **identik** dengan fungsi yang diuji lokal sebagai core.
- `review_tasks`: policy `review insert`, `review read` (masih `has_any_role`), `review update`. 0009 dan 0010 belum ada.

Prosedur yang diusulkan (setelah persetujuan, hanya Preview):

1. Snapshot baca-saja: policy, izin tabel dan kolom, fungsi (hash isi dan izin), trigger, jumlah baris, dan hash data `incoming_messages`, `review_tasks`, `activity_events`, `activities`, `ai_extractions`.
2. Pastikan fakta di atas masih sama, terutama md5 `apply_message_extraction`. Bila berbeda, berhenti dan laporkan.
3. Commit dan push branch `fix/review-tasks-rls`.
4. Terapkan 0009 dua kali, lalu 0010 dua kali, lewat Management API. Masing-masing berhenti sendiri bila pemeriksaannya gagal.
5. Segera merge ke `dev` dan push agar Cloudflare memperbarui Preview.
6. Verifikasi baca-saja per role dengan klaim JWT simulasi, lalu bandingkan snapshot. Data harus identik; `processing_outcome` terisi untuk 8 pesan.
7. Uji di HP: Admin/Coordinator melihat Review Queue normal. Akun uji Creator/Staff (bila ada) melihat "Akses terbatas".

Rollback (urutan wajib): `0010_…_down.sql`, lalu `0009_…_down.sql`, lalu revert merge di `dev` bila tampilan baru bermasalah. Rollback membuka kembali celah.

---

## 10. File yang berubah dalam pemeriksaan ini (belum di-commit)

- `docs/jettflow/proposed-migrations/0010_message_result_privacy.sql`: FR-1..FR-4.
- `docs/jettflow/proposed-migrations/0010_message_result_privacy_down.sql`: FR-5.
- `src/components/intake/review-queue.tsx`: FR-7 (komentar).
- `docs/jettflow/db-tests/README.md`, `docs/SECURITY_FIX_REVIEW_TASKS_RLS.md`: diperbarui.
- Laporan ini (baru).
- Skrip uji tambahan disimpan di folder kerja sementara (`/tmp/claude-0/s/241717331604/scratchpad/r17/` dan `/tmp/claude-0/s/241717331604/scratchpad/r9/`), tidak di repository.

## 11. Konfirmasi

- Production: **tidak disentuh**.
- Preview: **tidak diubah**. Hanya dibaca dalam transaksi `read only`.
- Tidak ada migration yang diterapkan selain ke database lokal sementara. PostgreSQL lokal 16 dan 17 serta semua layanan uji sudah dimatikan.
- Tidak ada commit, push, merge, deploy, atau publish. Tidak ada secret yang dicetak di laporan.
