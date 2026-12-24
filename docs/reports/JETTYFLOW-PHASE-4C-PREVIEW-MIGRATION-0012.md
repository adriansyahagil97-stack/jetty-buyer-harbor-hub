# JETTYFLOW — Phase 4C: Controlled Preview Release, Migration 0012

Tanggal: 23-12-2026 (WITA). Persetujuan pemilik: "Saya menyetujui penerapan Migration 0012 ke database
JETTYFLOW Preview saja."

**Hasil: PASS.**

- 0012 terpasang di Preview.
- Hash fungsi berubah persis seperti yang diharapkan, dan hanya fungsi itu yang berubah.
- Uji `[UJI]` 9/9 lulus, dan semua data ujinya dibatalkan.

Production tidak disentuh. Tidak ada commit, push, merge, deploy, rollback, atau migration lain.

## 1. Identitas target

| Hal                                    | Nilai                                                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Target                                 | Supabase project `zlwlfngsjnwqhcwslggn` (**PREVIEW**). Ref ini tertulis langsung di alamat Management API yang dipakai (`/v1/projects/zlwlfngsjnwqhcwslggn/database/query`)                       |
| Bukan Production                       | Production adalah Lovable Cloud dengan ref `vmiouq…` (lihat `docs/PRODUCTION_DATABASE_IDENTIFICATION.md`). Ref itu tidak dapat dijangkau dari sesi ini dan tidak dipakai                          |
| Database                               | `postgres`, PostgreSQL 17.12                                                                                                                                                                      |
| Ciri Preview yang terlihat (read-only) | Perangkat "HP cadangan 01 oppo" (REVIEW_ONLY, ACTIVE) dan perangkat uji lama "[UJI] Bukti uji otomatis (skrip)" (REVOKED). Migration 0010 ada, 0011 belum ada. `device_auto_mode.allowed = false` |
| Catatan                                | Token tidak punya izin membaca info project (`project_admin_read`). Identitas dipastikan dari ref di alamat API dan isi database di atas                                                          |

## 2. Urutan kerja dan waktu (WITA)

| Waktu             | Langkah                                                                                                                             | Hasil                                                                                                                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| —                 | Cek lokal: branch `feature/whatsapp-intake-phase1`, 45 file belum di-commit, tidak ada stash. `dev` = `87d2782`, `main` = `119b0e6` | Tidak ada yang ditimpa                                                                                                                                                                                                         |
| 16:00:50          | Read-only: hash `_rg_plan_words()`                                                                                                  | `d45deeffd83a83bebf7aff66725efde5`, **sama dengan yang diharapkan**                                                                                                                                                            |
| 16:00–16:01       | Read-only: snapshot sebelum (877 objek) dan jumlah baris data                                                                       | Disimpan                                                                                                                                                                                                                       |
| 16:01             | Kecocokan skema: snapshot query yang sama dijalankan di database lokal 0000–0010                                                    | 71 dari 72 fungsi Preview identik (isi, izin, security definer, volatility, search_path). Satu-satunya selisih adalah `rls_auto_enable()`, fungsi platform Supabase yang sudah tercatat di snapshot B0 dan tidak disentuh 0012 |
| 16:01:51–16:01:53 | **Menerapkan hanya** `0012_guard_plan_words.sql` (SHA-256 `94d53a44…24cdbedb`)                                                      | Tanpa error                                                                                                                                                                                                                    |
| 16:02:01          | Read-only: hash setelah                                                                                                             | `61f80266d29a562d4b241406082ef154`, **sama dengan yang diharapkan**                                                                                                                                                            |
| 16:02             | Snapshot setelah dan perbandingan                                                                                                   | Hanya isi `_rg_plan_words()` berbeda (lihat bagian 3)                                                                                                                                                                          |
| 16:03:12          | Uji `[UJI]` terkontrol (satu transaksi yang selalu dibatalkan)                                                                      | 9/9 lulus                                                                                                                                                                                                                      |
| 16:03:27          | Read-only: snapshot akhir, hash, perangkat, mode AUTO                                                                               | Tidak ada perubahan lain                                                                                                                                                                                                       |

## 3. Bukti tidak ada perubahan lain

Snapshot read-only berisi 877 objek:

| Jenis                                                                  | Jumlah |
| ---------------------------------------------------------------------- | -----: |
| Fungsi `public` (isi, izin, security definer, volatility, search_path) |     72 |
| Kolom tabel                                                            |    233 |
| Kebijakan RLS (perintah, role, isi)                                    |     54 |
| Status RLS dan izin tabel                                              |     30 |
| Grant tabel                                                            |    460 |
| Trigger                                                                |     18 |
| `app_settings`                                                         |      3 |
| Perangkat (mode, status)                                               |      2 |
| Extension                                                              |      5 |

| Perbandingan                    |                                                                                                                                                                                                      Baris berbeda |
| ------------------------------- | -----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------: |
| Sebelum → sesudah migration     | **2** (satu baris lama, satu baris baru): `fn\|_rg_plan_words()` dengan hash `d45deeff…` → `61f80266…`. Izin `{postgres=X/postgres}`, security definer `false`, volatility `i`, dan `search_path=public` **tetap** |
| Sesudah migration → sesudah uji |                                                                                                                                                                                                              **0** |

Izin fungsi setelah migration:

- `anon` tidak bisa memanggil `_rg_plan_words()`;
- `authenticated` tidak bisa memanggil `_rg_plan_words()`;
- daftar kata memuat "schedule".

Jumlah baris data sebelum, sesudah migration, dan sesudah uji **sama persis**:

| Data                       | Jumlah |
| -------------------------- | -----: |
| Aktivitas                  |      3 |
| Kejadian                   |     16 |
| Pesan                      |      9 |
| Review (OPEN)              |  2 (2) |
| Audit log                  |     56 |
| Ekstraksi                  |      8 |
| Nomor sandar (last_number) |  31, 3 |

Mode perangkat tidak berubah: HP cadangan tetap REVIEW_ONLY, dan AUTO tetap terkunci
(`allowed = false`).

## 4. Uji terkontrol di Preview

Skrip: `docs/jettflow/db-tests/preview_check_0012.sql`.

Cara kerjanya sama dengan uji Preview 0008 dan 0009/0010:

- semua langkah berjalan dalam **satu transaksi yang selalu diakhiri error yang disengaja**, sehingga
  tidak ada yang tersimpan;
- hasil uji dibawa keluar lewat pesan error itu;
- akun uji (`uji-creator@uji.invalid`, peran activity_creator) hanya ada di dalam transaksi tersebut.

| No  | Pemeriksaan                                                                                                                  | Hasil |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ----- |
| 1   | 0012 aktif (daftar kata memuat "schedule")                                                                                   | LULUS |
| 2   | Mode AUTO perangkat tetap terkunci                                                                                           | LULUS |
| 3   | Persiapan: kedatangan `[UJI]` nyata untuk "UJI BG 912" tercatat (APPLIED), agar A/S palsu _akan_ tercatat bila tidak ditahan | LULUS |
| 4   | **T1** Bacaan palsu "yakin" A/S dari pesan `[UJI] … Schedule alongside 09:00`: status **REVIEW**                             | LULUS |
| 5   | **T2** Alasan Review yang tersimpan: **RENCANA_BUKAN_KEJADIAN**                                                              | LULUS |
| 6   | **T3** Satu Review terbuka, pesan berstatus NEEDS_REVIEW                                                                     | LULUS |
| 7   | **T4** Tidak ada A/S, HCI & IDS, atau COMM yang dibuat untuk UJI BG 912                                                      | LULUS |
| 8   | **T5** Tidak ada nomor sandar yang diambil                                                                                   | LULUS |
| 9   | **T6** Data operasional nyata (bukan uji) tidak berubah selama uji                                                           | LULUS |

Setelah uji, read-only:

- skema bantu `uji_t` tidak ada;
- 0 akun `@uji.invalid`;
- 0 aktivitas "UJI BG 912";
- 0 pesan "UJI BG 912".

Data uji tidak tersimpan, jadi **tidak ada data uji yang perlu atau yang telah dihapus manual**.

Skrip yang sama sebelumnya dicoba di database lokal:

| Database lokal           | Hasil                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| 0000–0010 + 0012         | 9/9, semua dibatalkan                                                                            |
| 0000–0010 **tanpa** 0012 | 3 lulus / 6 gagal: A/S palsu tercatat. Ini membuktikan uji ini benar-benar mendeteksi celah P4-3 |

## 5. Ringkasan

| Langkah                                                                           | Penilaian  |
| --------------------------------------------------------------------------------- | ---------- |
| Pemeriksaan lokal (pekerjaan Phase 1–4B utuh)                                     | PASS       |
| Target dipastikan Preview                                                         | PASS       |
| Hash sebelum `d45deeff…`                                                          | PASS       |
| Snapshot sebelum dan kecocokan dengan skema yang diuji                            | PASS       |
| Hanya 0012 yang diterapkan                                                        | PASS       |
| Hash sesudah `61f80266…`                                                          | PASS       |
| Izin fungsi tidak berubah                                                         | PASS       |
| Satu-satunya perubahan: isi `_rg_plan_words()`                                    | PASS       |
| Uji `[UJI]` "Schedule alongside" → Review, RENCANA_BUKAN_KEJADIAN, tanpa kejadian | PASS (9/9) |
| Data uji tidak tertinggal, data nyata tidak berubah                               | PASS       |
| **Keseluruhan**                                                                   | **PASS**   |

Rollback **tidak** diperlukan dan **tidak** dijalankan. Bila suatu saat diperlukan:

1. jalankan `docs/jettflow/proposed-migrations/0012_guard_plan_words_down.sql`;
2. hash akan kembali `d45deeff…`.

Rollback ini sudah diuji di database lokal pada Phase 4B: setelahnya database identik 100%.

## 6. Dampak pada temuan Phase 4

| Temuan                                              | Status sekarang                                                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| P4-3 (pengaman database tidak mengenal kata jadwal) | **Ditutup di Preview**                                                                                                                           |
| Penilaian Security Phase 4                          | Dari PARTIAL menjadi **PASS** untuk temuan yang diketahui. Tidak ada sistem yang benar-benar aman                                                |
| Mode Otomatis                                       | **Tetap tidak siap dan tetap terkunci.** Keputusan aturan bisnis P4-4 sampai P4-7 masih terbuka, dan belum ada uji dengan pesan operasional asli |

## 7. Hal yang tidak dilakukan (sesuai batasan)

- Production tidak disentuh.
- Tidak ada migration lain. 0011 tetap belum diterapkan ke Preview.
- Mode perangkat tidak diubah. REVIEW_ONLY tetap berlaku dan AUTO tetap terkunci.
- Kode aplikasi dan aturan bisnis tidak diubah. Satu-satunya file baru selain laporan ini adalah skrip
  uji `preview_check_0012.sql`.
- Tidak ada commit, push, merge, atau deploy. `dev` = `87d2782` dan `main` = `119b0e6` tidak berubah.

## 8. Lampiran bukti (lokal, di luar repository)

Folder `/tmp/claude-0/s/241717331604/scratchpad/p4c/` berisi:

- `identity_before.json` dan `identity_after.json`;
- `snap_before.txt`, `snap_after.txt`, dan `snap_final.txt` (877 baris masing-masing);
- `counts_before.json`, `counts_after_migration.json`, dan `counts_after_test.json`;
- `apply_result.json` dan `preview_check.json`;
- `migration_sha.txt`.

Folder ini sementara; isi pentingnya sudah disalin ke laporan ini.
