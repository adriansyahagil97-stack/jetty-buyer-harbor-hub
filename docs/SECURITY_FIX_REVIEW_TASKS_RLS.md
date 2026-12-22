# JETTYFLOW — Security Fix: Review Tasks RLS Access Control + Review Remediation (R-1, R-2)

Tanggal: 22-12-2026 (WITA, BERAU)
Temuan: Lovable Advanced Security Scan, "Anyone with a staff account can see review tasks."
Lanjutan: R-1 (detail Review bocor lewat `incoming_messages.processing_result`) dan R-2 (navigasi dan tampilan Review untuk role yang tidak berhak).
Status: **perbaikan dan tes siap. Migration 0009 dan 0010 BELUM diterapkan ke Preview maupun Production.** Belum ada commit untuk pekerjaan R-1/R-2. Pemeriksaan final pra-penerapan: `docs/FINAL_PREDEPLOYMENT_SECURITY_REVIEW.md` (memperkuat 0010 dan menguji ulang di PostgreSQL 17.12, versi Preview). Menunggu persetujuan.

| Item          | Nilai                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Branch        | `fix/review-tasks-rls` (dari `dev` @ `ac66fb6`), hanya lokal, tidak di-push. Commit lokal `8d2ec6f` (0009); R-1/R-2 belum di-commit |
| Migration     | `0009_review_tasks_reviewer_read.sql`, `0010_message_result_privacy.sql` (di `docs/jettflow/proposed-migrations/`)                  |
| Rollback      | `0010_message_result_privacy_down.sql`, lalu `0009_review_tasks_reviewer_read_down.sql`                                             |
| Tes database  | `dbtest_review_rls.sql` (31), `dbtest_message_privacy.sql` (45, baru)                                                               |
| Tes API       | PostgREST lokal: akses `review_tasks` (23) dan privasi `processing_result` (42, baru)                                               |
| Kode aplikasi | Diubah untuk R-1/R-2: halaman Pesan Masuk, halaman Review Queue, route `/review` dan `/intake`, query pesan (lihat bagian 7)        |
| Tes aplikasi  | `src/test/review-access.test.tsx` (baru), `src/test/intake-page.test.tsx` (ditambah)                                                |

------------- | ---------------------------------------------------------------------------------------------------- |
| Branch | `fix/review-tasks-rls` (dari `dev` @ `ac66fb6`), hanya lokal, tidak di-push |
| Migration | `docs/jettflow/proposed-migrations/0009_review_tasks_reviewer_read.sql` |
| Rollback | `docs/jettflow/proposed-migrations/0009_review_tasks_reviewer_read_down.sql` |
| Tes baru | `docs/jettflow/db-tests/dbtest_review_rls.sql` (31 pemeriksaan) + uji API PostgREST (23 pemeriksaan) |
| Kode aplikasi | **Tidak diubah** |

---

## 1. Root cause

1. `drizzle/migrations/0000_jettyflow_foundation.sql:426` membuat policy:
   ```sql
   create policy "review read" on public.review_tasks for select to authenticated
     using ((select public.has_any_role((select auth.uid()))));
   ```
   `has_any_role` bernilai benar untuk **semua** role (admin, coordinator, activity_creator, staff).
2. `authenticated` memiliki GRANT `SELECT` pada `review_tasks` (0000 baris 369 dan 0003 baris 13).
3. Pembatasan "hanya admin/coordinator" hanya ada di frontend:
   - `src/lib/permissions.ts:10` (`review: ["admin","coordinator"]`);
   - ReviewBell disembunyikan;
   - query Dashboard `enabled: canReview`.
4. Supabase client dapat dipanggil langsung oleh siapa pun yang login. Staff dan Activity Creator dapat menjalankan `supabase.from("review_tasks").select(...)` (sama seperti `src/lib/review.ts:9-12` dan `src/lib/intake/intake-api.ts:74,147`), lalu menerima:
   - semua ID tugas;
   - alasan Review;
   - usulan bacaan (`proposed_item`);
   - keputusan, catatan reviewer dan `final_item`;
   - isi pesan WhatsApp lewat embed.

**Bukti root cause** (tes yang sama dijalankan **tanpa** 0009): `19|12|31`. Ada 12 kebocoran:

- Activity Creator dan Staff bisa menghitung baris, mengambil ID, membaca isi, dan melakukan join dari `incoming_messages`.
- Kebocoran tetap ada setelah tugas diputuskan.
- Mantan coordinator yang diturunkan menjadi staff tetap bisa membaca.

---

## 2. Pemetaan semua jalur akses ke `review_tasks` (dibaca dari Preview, baca-saja)

| Jalur                                                                                         | Kondisi sebelum 0009                                                                                                                                                     | Setelah 0009                                                              |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Policy SELECT `review read` (PERMISSIVE)                                                      | `has_any_role` → semua role                                                                                                                                              | `is_reviewer` → admin, coordinator                                        |
| Policy lain yang bisa memberi SELECT (SELECT/ALL, permissive)                                 | Tidak ada                                                                                                                                                                | Tidak ada; dijaga oleh pemeriksaan di migration                           |
| Policy `review insert` / `review update`                                                      | Ada, tetapi tidak berfungsi: GRANT INSERT/UPDATE/DELETE dicabut di 0006                                                                                                  | Tidak diubah                                                              |
| GRANT `anon`                                                                                  | Tidak ada                                                                                                                                                                | Tetap tidak ada (di-`revoke` lagi secara eksplisit)                       |
| GRANT `authenticated`                                                                         | SELECT saja                                                                                                                                                              | SELECT saja (baris disaring RLS)                                          |
| View yang memakai `review_tasks`                                                              | Tidak ada                                                                                                                                                                | —                                                                         |
| Publikasi Realtime                                                                            | Tidak terdaftar                                                                                                                                                          | —                                                                         |
| Fungsi SECURITY DEFINER yang dapat dipanggil `authenticated`                                  | `resolve_review_task` (cek reviewer), `apply_message_extraction` (cek operator; hanya mengembalikan hasil pesan yang diproses), `ingest_device_delete_test_data` (admin) | Tidak diubah; uji: Staff dan Creator mendapat `FORBIDDEN` saat memutuskan |
| Fungsi internal (`_apply_extraction_item*`, `_ingest_review_only`, `_refresh_message_status`) | Tidak dapat dieksekusi `authenticated`                                                                                                                                   | Tidak diubah                                                              |
| `incoming_messages.processing_result` (berisi `review_task_id` dan `reasons`)                 | Dapat dibaca semua role                                                                                                                                                  | **Masih dapat dibaca**: lihat Risiko R-1                                  |

---

## 3. Policy lama dan policy baru

**Lama** (0000):

```sql
create policy "review read" on public.review_tasks for select to authenticated
  using ((select public.has_any_role((select auth.uid()))));
```

**Baru** (0009):

```sql
create policy "review read" on public.review_tasks for select to authenticated
  using ((select public.is_reviewer((select auth.uid()))));
```

- `is_reviewer` (0001) = punya role `admin` atau `coordinator`. Fungsi ini sama dengan pemeriksaan yang dipakai `resolve_review_task`.
- Bentuk `(select …)` dipertahankan supaya fungsi dievaluasi sekali per query (konvensi Supabase dan proyek ini).

**Isi migration 0009:**

1. `enable row level security` (memastikan RLS aktif).
2. `revoke all … from anon` dan `from public`.
3. Hapus dan buat ulang policy `review read` dengan `is_reviewer`.
4. Pemeriksaan pengaman di dalam transaksi yang sama. Migration **gagal dan tidak mengubah apa pun** bila:
   - ada policy permissive lain dengan `cmd` SELECT atau ALL di `review_tasks`, karena PostgreSQL menggabungkan policy permissive dengan OR;
   - policy baru tidak terpasang sesuai harapan;
   - `anon` masih punya SELECT.
5. Seluruhnya di dalam `begin … commit`. Aman dijalankan berulang kali.

---

## 4. Bukti pengujian

Lingkungan: PostgreSQL 16 lokal sementara (bukan Preview atau Production):

- `harness.sql` + migration 0000–0008, lalu 0009 dijalankan **dua kali**;
- PostgREST lokal dengan JWT uji sebagai pengganti Supabase API.

Semua nama data uji ditandai `UJI`. Server lokal sudah dimatikan setelah tes.

### 4.1 Lima kasus akses wajib: langsung di database (RLS), `dbtest_review_rls.sql`

Hasil: **`31|0|31`** (sebelum 0009: `19|12|31`).

| Role                  | Pemeriksaan                                                                                                                                                                         | Hasil      |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| **Admin**             | Melihat semua tugas (2), jumlah OPEN untuk ReviewBell (1)                                                                                                                           | ✅ Boleh   |
| **Coordinator**       | Melihat 2 tugas OPEN beserta isi dan pesan (query Review Queue); memutuskan `REJECT` berhasil; riwayat keputusan terbaca                                                            | ✅ Boleh   |
| **Activity Creator**  | `count(*)` = 0; ID tugas tidak kembali; `reasons`/`proposed_item` tidak kembali; join dari `incoming_messages` = 0; memutuskan → `FORBIDDEN`; UPDATE langsung → `permission denied` | ✅ Ditolak |
| **Staff**             | `count(*)` = 0; ID tidak kembali; filter `status=OPEN` = 0; join = 0; memutuskan → `FORBIDDEN`; INSERT → `permission denied`                                                        | ✅ Ditolak |
| **Anonymous**         | SELECT → `permission denied`; pencarian ID → `permission denied`                                                                                                                    | ✅ Ditolak |
| Tanpa role (tambahan) | `count(*)` = 0                                                                                                                                                                      | ✅ Ditolak |

Pemeriksaan tambahan yang lulus:

- Katalog: tepat satu policy permissive SELECT/ALL; policy itu memakai `is_reviewer`, bukan `has_any_role`.
- RLS aktif; `anon` tanpa hak; `authenticated` hanya SELECT.
- **Alur Activity Creator tetap berjalan**: kirim pesan → hasil "masuk Review" (`reviews = 1`).
- Setelah keputusan dibuat, Staff dan Creator tetap 0 baris.
- Coordinator yang diturunkan menjadi staff langsung kehilangan akses.

### 4.2 Akses lewat API (PostgREST, sama seperti `supabase-js`), 23/23 lulus

| Role             | `GET` isi + pesan (Review Queue) | `HEAD` jumlah (ReviewBell) | `GET` semua (riwayat)   | Embed dari `incoming_messages` |
| ---------------- | -------------------------------- | -------------------------- | ----------------------- | ------------------------------ |
| admin            | 200, 1 baris, `0-0/1`            | 200, `0-0/1`               | 200, 2 baris, `0-1/2`   | 2 tugas                        |
| coordinator      | 200, 1 baris, `0-0/1`            | 200, `0-0/1`               | 200, 2 baris, `0-1/2`   | 2 tugas                        |
| activity_creator | 200, **0 baris, `*/0`**          | 200, **`*/0`**             | 200, **0 baris, `*/0`** | **0**                          |
| staff            | 200, **0 baris, `*/0`**          | 200, **`*/0`**             | 200, **0 baris, `*/0`** | **0**                          |
| tanpa role       | 200, 0 baris, `*/0`              | 200, `*/0`                 | 200, 0 baris, `*/0`     | 0                              |
| anonymous        | **401**                          | **401**                    | **401**                 | —                              |

**Kesimpulan:** pengguna yang tidak berwenang **tidak bisa mendapatkan jumlah baris** (`Content-Range */0`), **ID**, maupun **isi** tugas Review.

### 4.3 Regresi: semua suite lama dengan 0009 terpasang

| Suite                   | Hasil           | Harapan         |
| ----------------------- | --------------- | --------------- |
| `dbtest.sql`            | `80\|0\|80`     | `80\|0\|80`     |
| `dbtest_intake.sql`     | `59\|0\|59`     | `59\|0\|59`     |
| `dbtest_review.sql`     | `23\|0\|23`     | `23\|0\|23`     |
| `dbtest_device.sql`     | `55\|0\|55`     | `55\|0\|55`     |
| `dbtest_guard.sql`      | `37\|0\|37`     | `37\|0\|37`     |
| `dbtest_guard_deep.sql` | `49\|0\|49`     | `49\|0\|49`     |
| `dbtest_review_rls.sql` | `31\|0\|31`     | baru            |
| `guard_corpus.ts`       | `LULUS\|151\|0` | `LULUS\|151\|0` |
| `parser_pipeline.ts`    | `71\|0\|71`     | `71\|0\|71`     |

**Penyesuaian tes yang perlu diketahui (tanpa melemahkan keamanan):**

- Putaran pertama dengan 0009: 5 pemeriksaan lama gagal:
  - `dbtest_intake` ×2;
  - `dbtest_review` ×1;
  - `dbtest_guard` ×1;
  - `dbtest_guard_deep` ×1.
- Penyebab yang sama untuk kelimanya: setelah mengirim pesan **sebagai Activity Creator**, tes mengecek isi `review_tasks` tanpa berganti peran. Setelah 0009, Creator memang tidak boleh melihatnya. Jadi kegagalan ini **membuktikan perbaikan bekerja**, bukan regresi.
- Perbaikan tes: kelima pengecekan isi tersebut kini membaca melalui fungsi khusus tes `t.review_tasks_all()`, yang hanya ada di database uji.
- Harapan nilainya tidak diubah. Keempat file tetap lulus **dengan maupun tanpa** 0009.
- Pengujian hak akses yang sebenarnya ada di `dbtest_review_rls.sql`.

### 4.4 Rollback, idempotensi, dan isolasi

| Uji                                                                     | Hasil                                                                         |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 0009 dijalankan 2×                                                      | OK, hasil sama                                                                |
| Rollback `_down.sql`                                                    | Kumpulan policy kembali **identik** dengan sebelum 0009 (md5 sama)            |
| 0009 setelah rollback                                                   | Hasil identik dengan penerapan pertama                                        |
| Policy semua tabel lain sebelum/sesudah 0009                            | Identik (md5)                                                                 |
| GRANT semua tabel lain sebelum/sesudah 0009                             | Identik                                                                       |
| Policy liar `for select using (true)` ditambahkan, lalu 0009 dijalankan | Gagal: `REVIEW_TASKS_EXTRA_SELECT_POLICY: rogue read`; tidak ada yang berubah |
| Policy liar `for all to public using (true)`, lalu 0009 dijalankan      | Gagal: `REVIEW_TASKS_EXTRA_SELECT_POLICY: rogue all`                          |

---

## 5. Dampak 0009 pada aplikasi (sebelum R-2)

- **Admin dan Coordinator:** tidak berubah. ReviewBell, Dashboard dan Review Center tetap menampilkan data (terbukti lewat API dan RLS).
- **Activity Creator:** mengirim pesan tetap berjalan. Tanpa R-2, tautan "Lihat Review Queue" membuka **daftar kosong** tanpa penjelasan.
- **Staff:** bila membuka `/review` langsung lewat URL, tanpa R-2 terlihat daftar kosong.
- R-2 (bagian 7) memperbaiki kedua hal ini.

---

## 6. R-1: detail Review bocor lewat `incoming_messages.processing_result`

### 6.1 Akar masalah (fakta)

- `apply_message_extraction` (migration 0005) menyimpan hasil lengkap di kolom `processing_result`. Isinya per item: `review_task_id`, `reasons` (kode dan detail alasan Review), waktu usulan, dan kandidat `activity_id`.
- Kolom ini terbaca oleh **semua role** (policy `messages read` memakai `has_any_role`, dan ada GRANT SELECT tingkat tabel untuk `authenticated`).
- `apply_message_extraction` juga mengembalikan hasil lengkap itu ke operator mana pun yang menanyakan pesan yang sudah diproses, termasuk pesan milik orang lain.
- Bukti sebelum perbaikan (API lokal): Staff dan Activity Creator masing-masing melihat 2 `review_task_id` dan kode `JETTY_TIDAK_DISEBUT`, `TONGKANG_TIDAK_DISEBUT`.
- Jalur lain diperiksa dan aman: tidak ada view atau realtime publication di `incoming_messages`. `submit_incoming_message` hanya mengembalikan id/duplikat/status. Jalur HP (`ingest_device_push`) hanya memakai status/jumlah. Fungsi internal (`_ingest_*`, `_apply_extraction_item*`, `_refresh_message_status`) tidak bisa dipanggil pengguna.

### 6.2 Pilihan yang dipertimbangkan

| Pilihan                                                       | Dinilai                                                                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A. Ubah RLS `messages read` agar hanya reviewer               | Ditolak: Staff dan Creator kehilangan daftar Pesan Masuk (melanggar "jangan rusak alur Creator" dan keputusan SH-09).                |
| B. Hapus detail dari `processing_result`                      | Ditolak: mengubah data yang tersimpan dan menghilangkan jejak keputusan.                                                             |
| C. View tersaring                                             | Ditolak: kolom asli tetap terbaca lewat tabel, jadi celah tetap terbuka.                                                             |
| **D. Kolom tersaring + izin per kolom + RPC khusus reviewer** | **Dipilih.** Data asli tidak berubah, RLS tidak dilemahkan, Creator tetap bisa bekerja, dan kolom asli tertutup di tingkat database. |

### 6.3 Perbaikan: migration `0010_message_result_privacy.sql`

- Kolom baru `processing_outcome`: hasil yang sama **tanpa** `review_task_id`, `reasons`, waktu usulan, dan kandidat kegiatan untuk item Review. Item yang tercatat tetap membawa `activity_id`, `event_id`, `occurred_at` (jejak sumber tetap utuh).
- Trigger `sync_processing_outcome` mengisi kolom itu dari `processing_result` setiap kali ada INSERT/UPDATE. Isinya tidak bisa dipalsukan pengguna (diuji).
- Izin per kolom: pengguna login boleh membaca **semua kolom kecuali** `processing_result`. Akibatnya `select *` dan pembacaan seluruh baris juga ditolak, sehingga tidak ada jalan memutar.
- Policy RLS **tidak diubah sama sekali** (dibuktikan dengan hash katalog).
- RPC `get_message_processing_result(id)` memberi hasil lengkap hanya untuk Administrator dan Coordinator. Role lain mendapat `FORBIDDEN`.
- `apply_message_extraction` menjadi pembungkus: reviewer menerima jawaban lengkap, role lain menerima jawaban tanpa detail Review. Fungsi aslinya disimpan sebagai `_apply_message_extraction_core` dan tidak bisa dipanggil langsung.
- Isi pesan asli (`raw_text`), `processing_result`, kegiatan, event, dan Review Task **tidak diubah**. Backfill hanya mengisi kolom baru (8 baris di Preview).
- Migration memeriksa dirinya sendiri dan berhenti dengan error `R1_…` bila ada yang tidak sesuai, termasuk bila 0009 belum terpasang (`R1_REQUIRES_0009`). Daftar lengkap pemeriksaan ada di laporan pemeriksaan final.

### 6.4 Bukti pengujian R-1

**Database langsung (`dbtest_message_privacy.sql`):**

| Kondisi                 | Hasil                                                           |
| ----------------------- | --------------------------------------------------------------- |
| Dengan 0009, tanpa 0010 | 12 lulus, **21 gagal** (= temuan terbukti), 12 tidak bisa jalan |
| Dengan 0009 + 0010      | **45/45 lulus**                                                 |

Cakupan 45 pemeriksaan:

- Katalog: kolom tertutup, trigger ada, policy `incoming_messages` tetap 3 policy yang sama.
- Alur Activity Creator: pesan tercatat tetap memberi kegiatan/event/waktu; pesan Review memberi `reviews=1` tanpa detail; tanya ulang tetap tersaring; data tersimpan lengkap; `raw_text` tidak berubah.
- Creator dan Staff: `processing_result`, `select *`, baris utuh, `to_jsonb` ditolak. `processing_outcome` bersih. RPC hasil lengkap `FORBIDDEN`. Fungsi inti ditolak. Menulis `processing_outcome` ditolak.
- Tanpa role: 0 pesan. Anonim: semua ditolak.
- Coordinator dan Admin: hasil lengkap lewat RPC dan jawaban apply. Id tak dikenal memberi `MESSAGE_NOT_FOUND`.
- Pemalsuan `processing_outcome` oleh pemilik dihitung ulang oleh trigger.
- `markFailed` oleh Creator tetap berjalan.

**API PostgREST lokal (cara yang sama dengan `supabase-js`), 42/42 lulus:**

| Role             | `processing_result` | `select=*` | Filter kolom tersembunyi | Daftar pesan (`processing_outcome`) | RPC hasil lengkap | Jawaban apply (pesan sudah diproses) | Fungsi inti |
| ---------------- | ------------------- | ---------- | ------------------------ | ----------------------------------- | ----------------- | ------------------------------------ | ----------- |
| admin            | 403                 | 403        | 403                      | 200, 2 pesan, tanpa detail          | 200, lengkap      | 200, lengkap                         | 403         |
| coordinator      | 403                 | 403        | 403                      | 200, 2 pesan, tanpa detail          | 200, lengkap      | 200, lengkap                         | 403         |
| activity_creator | 403                 | 403        | 403                      | 200, 2 pesan, tanpa detail          | FORBIDDEN         | 200, tanpa detail, `reviews=1`       | 403         |
| staff            | 403                 | 403        | 403                      | 200, 2 pesan, tanpa detail          | FORBIDDEN         | FORBIDDEN                            | 403         |
| tanpa role       | 403                 | 403        | 403                      | 200, 0 pesan                        | FORBIDDEN         | FORBIDDEN                            | 403         |
| anonim           | 401                 | 401        | 401                      | 401                                 | 401               | 401                                  | 401         |

Admin dan Coordinator juga tidak membaca kolom `processing_result` langsung. Mereka memakai RPC dan Review Queue (`review_tasks`), dan halaman yang ada tidak membutuhkan kolom itu.

**Keamanan migration:**

- Dijalankan dua kali berturut-turut: berhasil (idempoten).
- Data sebelum dan sesudah 0010 identik (hash `incoming_messages` termasuk `processing_result`, `review_tasks`, `activity_events`, `activities`).
- Policy RLS di semua tabel dan GRANT di semua tabel lain identik.
- Rollback `0010_…_down.sql`: policy, izin tabel dan kolom, trigger, dan fungsi (isi dan izin) kembali persis sama dengan sebelum 0010 (diuji di PostgreSQL 16 dan 17). Satu-satunya sisa adalah kolom `processing_outcome`, yang sengaja dibiarkan agar rollback tidak menghapus data. Data identik.
- Pasang ulang setelah rollback (dua kali): berhasil.

---

## 7. R-2: navigasi dan tampilan Review untuk role yang tidak berhak

### 7.1 Perubahan

| File                                     | Perubahan                                                                                                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/routes/_authenticated/review.tsx`   | Loader membaca akun dulu. Data Review hanya dimuat untuk Administrator/Coordinator.                                                                                                     |
| `src/components/intake/review-queue.tsx` | `ReviewCenter` memilih tampilan per role. Role lain melihat **"Akses terbatas — Review Queue hanya dapat dibuka oleh Administrator dan Coordinator"**, bukan daftar kosong.             |
| `src/components/intake/intake-page.tsx`  | Tautan "Lihat Review Queue" dan alasan Review hanya untuk reviewer. Role lain melihat "Menunggu pemeriksaan Administrator atau Coordinator." Daftar pesan memakai `processing_outcome`. |
| `src/routes/_authenticated/intake.tsx`   | Mengirim `canReview` ke halaman.                                                                                                                                                        |
| `src/lib/intake/intake-api.ts`           | Query daftar pesan membaca `processing_outcome` (wajib setelah 0010).                                                                                                                   |

Menu "Review Center" sudah tersembunyi untuk non-reviewer sejak sebelumnya (tidak diubah, kini diuji). Admin dan Coordinator tidak mengalami perubahan.

### 7.2 Bukti pengujian frontend

- `src/test/review-access.test.tsx` (11 tes):
  - Creator, Staff, tanpa role: tampil "Akses terbatas", tidak ada daftar atau "Tidak ada yang perlu direview", tidak ada permintaan data Review.
  - Admin, Coordinator: daftar tampil.
  - Loader route: data Review dimuat hanya untuk Admin/Coordinator (5 role).
  - Menu Review Center hanya untuk Admin/Coordinator.
- `src/test/intake-page.test.tsx` (4 tes baru):
  - Creator: tanpa tautan Review Queue, tanpa alasan, ada catatan "Menunggu pemeriksaan…".
  - Creator dengan jawaban tersaring dari database: ringkasan tetap tampil.
  - Coordinator: alasan dan tautan tampil.
  - Daftar pesan dibaca dari `processing_outcome`.
- **Uji mutasi:** pengaman di tiga file dilepas sementara. Hasilnya 8 tes gagal. Setelah dikembalikan, semua lulus. Ini membuktikan tes benar-benar menjaga perilakunya.

---

## 8. Hasil regresi lengkap (0000–0010 pada database lokal baru)

| Suite                                             | Hasil                        |
| ------------------------------------------------- | ---------------------------- |
| `dbtest.sql`                                      | 80/80                        |
| `dbtest_intake.sql`                               | 59/59                        |
| `dbtest_review.sql`                               | 23/23                        |
| `dbtest_device.sql`                               | 55/55                        |
| `dbtest_guard.sql`                                | 37/37                        |
| `dbtest_guard_deep.sql`                           | 49/49                        |
| `dbtest_review_rls.sql` (akses `review_tasks`)    | 31/31                        |
| `dbtest_message_privacy.sql` (baru, R-1)          | 45/45                        |
| `guard_corpus.ts`                                 | LULUS 151/0                  |
| `parser_pipeline.ts`                              | 71/71                        |
| API `review_tasks` (PostgREST)                    | 23/23                        |
| API privasi `processing_result` (PostgREST, baru) | 42/42                        |
| `stage2_e2e.ts` (Worker lokal + PostgREST)        | 140/140 (128 lama + 12 baru) |
| Vitest (seluruh aplikasi)                         | 351/351 (25 file)            |
| TypeScript `tsc --noEmit`                         | 0 error                      |
| ESLint (file yang berubah)                        | bersih                       |
| Build produksi (`bun run build`)                  | berhasil                     |

**Penyesuaian tes (tanpa melemahkan pemeriksaan keamanan):**

- Sejak 0010, jawaban ke Activity Creator memang tidak membawa detail Review. Pemeriksaan lama yang ingin tahu **apa yang diputuskan database** kini membaca hasil tersimpan lewat helper khusus tes `t.full(...)` (tampilan pemilik). Ekspektasinya tidak berubah.
- `stage2_e2e.ts` membaca alasan Review dari baris tersimpan, dan **menambah** 12 pemeriksaan bahwa jawaban untuk Creator tidak berisi `review_task_id` atau alasan.
- Satu tes aplikasi lama kini dijalankan sebagai Coordinator karena memeriksa tampilan alasan. Tampilan untuk Creator diuji terpisah.

---

## 9. Risiko yang tersisa (diperbarui)

| ID  | Risiko                                                                                                                                                                                                               | Level                    | Status / rekomendasi                                                                                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R-1 | Detail Review lewat `processing_result`                                                                                                                                                                              | Medium                   | **Diperbaiki oleh 0010** (lokal, terbukti). Terbuka di Preview sampai 0010 diterapkan.                                                                                                                 |
| R-2 | Daftar kosong tanpa penjelasan untuk non-reviewer                                                                                                                                                                    | Low (UX)                 | **Diperbaiki** di kode (lokal, terbukti). Tampil di Preview setelah merge dan deploy.                                                                                                                  |
| R-3 | Preview dan Production belum diperbaiki. Production (Lovable Cloud) memakai policy dan fungsi yang sama dan **juga rentan** terhadap temuan awal dan R-1.                                                            | High (sampai diterapkan) | Preview: ikuti bagian 10. Production: butuh rencana terpisah lewat Lovable dan persetujuan eksplisit.                                                                                                  |
| R-4 | Fungsi SECURITY DEFINER melewati RLS. Fungsi baru yang membaca `review_tasks` atau `processing_result` wajib memeriksa `is_reviewer`.                                                                                | Low                      | Catat di AGENTS.md pada perbaikan berikutnya.                                                                                                                                                          |
| R-5 | Policy `review insert`/`review update` yang tidak berfungsi masih ada (tidak berbahaya karena tidak ada GRANT).                                                                                                      | Info                     | Dibiarkan.                                                                                                                                                                                             |
| R-6 | Staff tetap bisa membaca isi pesan mentah dan status `NEEDS_REVIEW` (keputusan SH-09).                                                                                                                               | Info / keputusan         | Sesuai keputusan saat ini. Perlu keputusan pemilik bila ingin dibatasi.                                                                                                                                |
| R-7 | Kolom baru di `incoming_messages` di masa depan **tidak otomatis terbaca** (izin per kolom). Gagal tertutup: aplikasi mendapat "permission denied", tidak bocor. Migration berikutnya wajib menambah GRANT kolomnya. | Low                      | Menjalankan ulang 0010 menambahkan GRANT untuk semua kolom kecuali `processing_result`; pemeriksaan `R1_COLUMN_GRANTS_INCOMPLETE` kini memeriksa semua kolom.                                          |
| R-8 | Bila 0005 dijalankan ulang, pembungkus `apply_message_extraction` tertimpa (celah R-1 terbuka) sampai 0010 dijalankan lagi.                                                                                          | Low                      | **Diperkecil:** 0010 kini memakai fungsi hasil 0005 yang baru sebagai core (tidak memakai core lama) dan memeriksa wrapper (`R1_WRAPPER_NOT_IN_PLACE`). Urutan wajib tetap: 0005 → 0008 → 0009 → 0010. |
| R-9 | Aplikasi dan 0010 harus satu paket. Aplikasi lama membaca `processing_result` dan gagal setelah 0010. Aplikasi baru membaca `processing_outcome`, yang baru ada setelah 0010.                                        | Medium (operasional)     | Terapkan 0010 dan deploy aplikasi baru berdekatan (bagian 10). Selama jeda beberapa menit, hanya daftar "Pesan terakhir" di Pesan Masuk yang bisa gagal dimuat.                                        |

---

## 10. Prosedur penerapan ke Preview (diusulkan, menunggu persetujuan)

Target: project Preview `zlwlfngsjnwqhcwslggn` dan Worker `jettyflow-preview`. Production tidak disentuh.

1. **Snapshot baca-saja Preview:** policy dan GRANT `review_tasks` dan `incoming_messages`, izin kolom, daftar fungsi beserta hash isi dan ACL, jumlah baris, dan hash data `incoming_messages` (termasuk `processing_result`), `review_tasks`, `activity_events`, `activities`.
2. **Commit dan push** branch `fix/review-tasks-rls` (kode R-1/R-2, migration, tes, laporan). Tidak ke `dev` dulu.
3. **Terapkan 0009** lewat Management API, dua kali (bukti idempoten). Verifikasi katalog.
4. **Terapkan 0010** lewat Management API, dua kali. Migration berhenti sendiri bila ada pemeriksaan `R1_…` gagal.
5. **Segera merge ke `dev` dan push**, agar Cloudflare membangun Preview dengan aplikasi baru (sekitar 2–3 menit). Selama jeda ini, daftar "Pesan terakhir" di halaman Pesan Masuk versi lama bisa gagal dimuat. Fitur lain tidak terdampak. Alternatif tanpa jeda: merge dan deploy dulu, lalu 0009+0010 segera. Pada urutan itu, daftar pesan versi baru gagal sampai 0010 terpasang. Jedanya sama, jadi urutan 3→4→5 dipilih karena keamanan tertutup lebih dulu.
6. **Verifikasi baca-saja per role** di Preview (transaksi read-only dengan klaim JWT simulasi: admin, coordinator, activity_creator, staff, tanpa role, anon): `review_tasks` hanya reviewer; `processing_result` ditolak; `processing_outcome` tanpa detail Review.
7. **Bandingkan snapshot:** data identik. Hanya policy `review read`, izin kolom `incoming_messages`, kolom/trigger/fungsi baru yang berubah. Kolom `processing_outcome` terisi untuk 8 pesan.
8. **Uji di Preview lewat HP:** login sebagai Admin/Coordinator (Review Queue normal) dan, bila ada akun uji, sebagai Activity Creator/Staff ("Akses terbatas"). Kirim satu pesan `[UJI]` sebagai Creator dan pastikan hasil tampil tanpa detail Review.

**Rollback (bila ada masalah), urutan wajib:**

1. `0010_message_result_privacy_down.sql`: fungsi dan izin kembali seperti setelah 0009. Data tidak hilang. Kolom `processing_outcome` tetap ada, jadi aplikasi baru tetap bisa memuat daftar pesan.
2. `0009_review_tasks_reviewer_read_down.sql`: policy lama kembali.
3. Revert merge aplikasi di `dev` hanya bila tampilan baru yang bermasalah.

Rollback membuka kembali celah keamanan. Lakukan hanya bila ada gangguan operasional.

---

## 11. Konfirmasi

- Production: **tidak disentuh**.
- Preview: **tidak diubah**. Hanya dibaca (izin tabel `incoming_messages`, jumlah pesan, keberadaan kolom/fungsi baru, daftar policy `review_tasks`). Hasilnya: 0009 dan 0010 belum ada, 8 pesan, izin sama dengan database uji lokal.
- Migration **belum diterapkan** di mana pun selain database lokal sementara (sudah dimatikan).
- Tidak ada deploy, publish, push, merge, atau commit baru. Commit `8d2ec6f` (0009) tetap hanya lokal.
- Tidak ada secret yang dicetak. Tidak ada migration lama yang diubah.
- Layanan lokal (PostgreSQL, PostgREST, gateway, Worker) sudah dimatikan. Build aplikasi dibuat ulang secara normal.
