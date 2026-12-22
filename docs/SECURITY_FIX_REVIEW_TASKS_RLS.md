# JETTYFLOW — Security Fix: Review Tasks RLS Access Control

Tanggal: 22-12-2026 (WITA, BERAU)
Temuan: Lovable Advanced Security Scan, "Anyone with a staff account can see review tasks."
Status: **perbaikan dan tes siap. Migration BELUM diterapkan ke Preview maupun Production.** Menunggu persetujuan.

| Item          | Nilai                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Branch        | `fix/review-tasks-rls` (dari `dev` @ `ac66fb6`), hanya lokal, tidak di-push                          |
| Migration     | `docs/jettflow/proposed-migrations/0009_review_tasks_reviewer_read.sql`                              |
| Rollback      | `docs/jettflow/proposed-migrations/0009_review_tasks_reviewer_read_down.sql`                         |
| Tes baru      | `docs/jettflow/db-tests/dbtest_review_rls.sql` (31 pemeriksaan) + uji API PostgREST (23 pemeriksaan) |
| Kode aplikasi | **Tidak diubah**                                                                                     |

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

## 5. Dampak pada aplikasi

- **Admin dan Coordinator:** tidak berubah. ReviewBell, Dashboard dan Review Center tetap menampilkan data (terbukti lewat API dan RLS).
- **Activity Creator:**
  - Mengirim pesan tetap berjalan, dan hasil "masuk Review" tetap tampil karena berasal dari respons RPC, bukan dari tabel.
  - Tautan "Lihat Review Queue" di halaman Pesan Masuk (`src/components/intake/intake-page.tsx:407`) kini membuka **daftar kosong**. Halaman tidak error, tetapi isinya kosong.
- **Staff:** bila membuka `/review` langsung lewat URL, daftar kosong. Menu Review Center sudah tersembunyi untuk Staff.
- Tidak ada kode aplikasi yang diubah. Rapikan tampilan (lihat R-2) hanya bila disetujui.

---

## 6. Risiko yang tersisa

| ID  | Risiko                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Level                    | Rekomendasi                                                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R-1 | **Jalur samping lewat `incoming_messages.processing_result`.** Kolom ini dapat dibaca semua role. Isinya per item: `review_task_id`, `reasons` (kode dan detail alasan), `event_type`, `occurred_at`, `activity_id`. Uji API: Staff dan Creator masing-masing melihat 2 `review_task_id` dan kode alasan `JETTY_TIDAK_DISEBUT`, `TONGKANG_TIDAK_DISEBUT`. Isi pesan mentah juga terbaca (keputusan SH-09). Yang **tidak** bocor: usulan lengkap, keputusan, catatan reviewer, `final_item`. | Medium                   | Perlu keputusan karena menyentuh tabel lain: (a) batasi pembacaan `processing_result` untuk non-reviewer, misalnya lewat view/RPC yang menyaring `review_task_id` dan `reasons`, atau (b) terima sebagai bagian dari keputusan SH-09 bahwa Staff boleh membaca pesan. Belum diubah. |
| R-2 | Tautan "Lihat Review Queue" untuk Creator dan `/review` untuk Staff kini menampilkan daftar kosong tanpa penjelasan.                                                                                                                                                                                                                                                                                                                                                                        | Low (UX)                 | Sembunyikan tautan untuk non-reviewer dan tampilkan pesan "Hanya Administrator/Coordinator" di `/review`. Perubahan frontend kecil, menunggu persetujuan.                                                                                                                           |
| R-3 | Belum diterapkan di Preview. Production (Lovable Cloud) memakai policy yang sama dari 0000 dan **juga rentan**. Production dikelola Lovable melalui `drizzle/migrations/`.                                                                                                                                                                                                                                                                                                                  | High (sampai diterapkan) | Preview: terapkan 0009 setelah persetujuan, dengan snapshot sebelum/sesudah dan uji baca-saja. Production: perlu rencana terpisah lewat Lovable dan persetujuan eksplisit.                                                                                                          |
| R-4 | Fungsi SECURITY DEFINER dijalankan sebagai pemilik dan melewati RLS. Ini tidak masalah karena semua fungsi yang bisa dipanggil sudah memeriksa role (diuji). Fungsi baru di masa depan yang membaca `review_tasks` wajib memeriksa `is_reviewer`.                                                                                                                                                                                                                                           | Low                      | Catat di aturan pengembangan (AGENTS.md) saat perbaikan berikutnya.                                                                                                                                                                                                                 |
| R-5 | Policy `review insert` / `review update` yang tidak berfungsi masih ada (tidak berbahaya karena GRANT-nya tidak ada).                                                                                                                                                                                                                                                                                                                                                                       | Info                     | Biarkan sesuai instruksi "preserve write permissions". Bisa dibersihkan nanti.                                                                                                                                                                                                      |

---

## 7. Langkah penerapan ke Preview (setelah disetujui)

1. Snapshot baca-saja Preview: policy, GRANT, jumlah baris dan hash `review_tasks`.
2. Jalankan `0009_review_tasks_reviewer_read.sql` satu kali (Management API, project `zlwlfngsjnwqhcwslggn`), lalu sekali lagi untuk membuktikan idempotensi.
3. Verifikasi katalog dan simulasi baca-saja per role (transaksi read-only dengan klaim JWT).
4. Bandingkan snapshot: data `review_tasks` tidak berubah. Hanya policy `review read` yang berubah.
5. Commit dan push branch `fix/review-tasks-rls`, lalu merge ke `dev` hanya dengan persetujuan terpisah.

---

## 8. Konfirmasi

- Production: **tidak disentuh**.
- Preview: **tidak diubah**. Hanya dibaca: `pg_policies`, GRANT, daftar fungsi, publikasi, view, dan kunci JSON `processing_result`.
- Migration **belum diterapkan** di mana pun selain database lokal sementara.
- Tidak ada deploy, publish, push, atau merge.
- Tidak ada secret yang dicetak.
- Tidak ada migration lama yang diubah.
- File yang berubah:
  - baru: 0009 + rollback, `dbtest_review_rls.sql`, laporan ini;
  - diubah: 4 file tes (helper `t.review_tasks_all()`) dan `docs/jettflow/db-tests/README.md`.
