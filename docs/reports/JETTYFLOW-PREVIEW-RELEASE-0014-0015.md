# JETTYFLOW — Preview Release: Migration 0014, 0015 dan tampilan "Pesan utuh"

Tanggal: 24-12-2026 WITA · Target: **PREVIEW saja** (Supabase `zlwlfngsjnwqhcwslggn`, Worker `jettyflow-preview`)
Production (`vmiouqpxtkzzdpwumdmb`), branch `main` (`119b0e6`) dan mode AUTO **tidak disentuh**.

Persetujuan pemilik (24-12-2026): terapkan 0014 dan 0015 ke Preview, lalu gabungkan tampilan "Pesan utuh" ke
`dev`. Pesan dengan beberapa laporan yang diragukan karena alasan **bukan kronologi** tetap Review per baris.

## Tahap 1 — Preview menjalankan `b8dd814`: LULUS

- `dev` = `0210444` = `b8dd814` + catatan README saja (`git diff b8dd814 0210444` = hanya `README.md`).
- Build Cloudflare `0210444`: berhasil (12:43 WITA).
- `0210444` di-build ulang secara lokal dengan URL Supabase Preview. Hasilnya dibandingkan dengan file yang
  tayang di link Preview: **82 dari 82 file identik isinya** (nama file ber-hash dan kunci publik disamarkan
  sebelum dibandingkan).
- Aplikasi tersambung ke `https://zlwlfngsjnwqhcwslggn.supabase.co` (Preview).
- Catatan: `VITE_SUPABASE_PROJECT_ID` dari `.env` (ID project Production) ikut terbawa ke bundle sebagai sisa
  variabel. Variabel ini **tidak dipakai** kode `src/`. Temuan lama, bukan dari rilis ini.

## Tahap 2 — Pengaturan Cloudflare: LULUS (dari bukti tidak langsung)

Claude tidak punya akses ke dashboard Cloudflare. Buktinya:

- Screenshot pemilik: Production branch `dev`, Disable builds **OFF**, Deploy command `npx wrangler deploy`.
- Push ke `dev` memicu build produksi yang berhasil dan tayang (`0210444`, lalu `82bfb8d`).
- "Builds for Preview branches" dimatikan pemilik. Bukti: commit `82bfb8d` hanya punya **satu** GitHub check
  (berhasil). Sebelumnya ada dua (satu gagal karena `wrangler preview`).

## Tahap 3 — Snapshot dan cadangan: LULUS

- Snapshot katalog + data S0 diambil **dua kali**, hasilnya identik: 918 baris, sha256 `e4e3cad049544eef`
  (fungsi + ACL, kolom, policy, RLS, grant, trigger, pengaturan, perangkat, ekstensi, sidik jari isi setiap
  tabel, `auth.users`).
- Cadangan data: 30 tabel, 537 baris, JSON per tabel (`backup_before_0014_0015.tgz`, sha256
  `10dde7d76e30f9bf…`). Disimpan di scratchpad sesi, **tidak di-commit** karena berisi data dan hash rahasia
  perangkat.
- Data sama dengan sesudah rilis 0013: 3 aktivitas, 16 kejadian, 9 pesan, 2 review (OPEN), 56 audit,
  8 ekstraksi.
- Katalog Preview identik dengan database uji lokal 0000–0010 + 0012 + 0013. Perbedaannya hanya fungsi Supabase
  `rls_auto_enable()` (sudah tercatat sejak 0013).
- Tepat sebelum migration, snapshot diambil lagi: sama dengan S0.

## Tahap 4 — Isi dan urutan migration: LULUS

| File                                  | SHA-256             | Isi                                                                                                               |
| ------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `0014_lock_confirmed_auto.sql`        | `ef4845df47e10635…` | Mengganti 1 fungsi (`_record_reported_event`), revoke ulang. Butuh 0013                                           |
| `0015_atomic_message_review.sql`      | `b536433c0bdd5d62…` | Kolom `review_tasks.review_group` (boleh kosong), 1 index, 1 trigger, 2 fungsi baru, 2 fungsi diganti. Butuh 0013 |
| `0014_lock_confirmed_auto_down.sql`   | `1dab062cd0e14f0f…` | Rollback 0014                                                                                                     |
| `0015_atomic_message_review_down.sql` | `462ace7fab385f02…` | Rollback 0015                                                                                                     |

- Tidak ada `insert`/`update`/`delete`. Masing-masing satu transaksi (`begin … commit`).
- 0015 tidak menyentuh fungsi yang diganti 0014. Urutan: 0014 lalu 0015.

## Tahap 5 — Penerapan: LULUS

| Langkah                        | Hasil                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------- |
| 0014 ke `zlwlfngsjnwqhcwslggn` | HTTP 201, `[]`, tanpa error. md5 fungsi di Preview = md5 lokal (`9af498c0…`) |
| 0015 ke `zlwlfngsjnwqhcwslggn` | HTTP 201, `[]`, tanpa error                                                  |

Migration lain tidak dijalankan (0011 tetap belum ada di Preview).

## Tahap 6 — Verifikasi sesudah: LULUS

- **Katalog** Preview = database uji lokal 0000–0010 + 0012 + 0013 + 0014 + 0015 yang lulus semua tes: 0 baris
  berbeda (selain `rls_auto_enable()`). S1 = 923 baris: S0 + 1 kolom, 1 trigger, 3 fungsi baru (`resolve_message_review`, `_resolve_review_task_core`, `_trg_review_group_guard`); fungsi yang diganti tetap 1 baris dengan md5 baru.
- **Policy (54), RLS (30), grant tabel (460), pengaturan, ekstensi:** tidak berubah.
- **Data:** semua tabel sama, kecuali `ingest_devices` dan `ingest_nonces`. Perubahan ini berasal dari HP
  penerima uji yang masih aktif melapor (terakhir 12:58:33 WITA, nonce 375 → 377, mode `REVIEW_ONLY`), bukan
  dari migration. Pesan tetap 9, kejadian 16, audit 56.
- **Hak akses fungsi:** `resolve_message_review`, `resolve_review_task`, `apply_message_extraction` hanya
  `authenticated`. Fungsi internal (`_apply_message_extraction_core`, `_resolve_review_task_core`,
  `_trg_review_group_guard`, `_record_reported_event`) tidak bisa dijalankan `anon` maupun `authenticated`.
- **Uji panggilan di Preview** (transaksi yang berakhir error/rollback, tidak ada data tertulis):
  - pengguna tanpa peran → `FORBIDDEN`;
  - admin dengan ID pesan yang tidak ada → `MESSAGE_NOT_FOUND`;
  - `update review_tasks` langsung sebagai pengguna aplikasi → `permission denied`.
- **Trigger** `review_tasks_group_guard` dan `audit_review_tasks` aktif. RLS `review_tasks` aktif, policy tetap
  `review insert, review read, review update`.
- **Kronologi** `_check_hci_chronology`: lulus untuk ketiga aktivitas.
- 2 tugas Review lama: `OPEN`, tanpa grup. Tetap diputuskan per baris seperti sebelumnya.
- **Rollback:** di database lokal yang identik, 0015_down lalu 0014_down → katalog **identik dengan Preview
  sebelum migration (S0)**, 0 perbedaan. Rollback tidak dijalankan di Preview.
- Uji tulis (memutuskan pesan utuh, konflik, konkurensi) tidak dijalankan di Preview karena akan menulis data
  dan memakai nomor sandar. Uji itu sudah lulus di database lokal yang katalognya terbukti identik
  (`docs/reports/JETTYFLOW-ATOMIC-MESSAGE-REVIEW.md`).

## Tahap 7 — Tampilan "Pesan utuh" di `dev`: LULUS

- Merge `feature/whatsapp-intake-phase1` (`a2e2942`) ke `dev` → `82bfb8d` (tanpa force push).
- Pemeriksaan pada hasil merge: Vitest **543/543**, `tsc --noEmit` bersih, ESLint 0 error, Prettier bersih,
  build berhasil.
- Build Cloudflare `82bfb8d`: **berhasil** (13:01:52–13:02:46 WITA), satu-satunya check.
- Isi Preview dibandingkan dengan build lokal `82bfb8d`: **82 dari 82 file identik**. Tanda "Pesan utuh" ada
  di bundle yang tayang.
- Belum diverifikasi: membuka `/review` sebagai admin di Preview (Claude tidak punya akun login Preview).
  Tampilan sudah diuji di aplikasi lokal dengan database identik.

## Risiko dan hal terbuka

- 0011 belum di Preview. Satu waktu lama (PRIMA SAKTI 31 STOP 19:52) belum dibulatkan sampai diedit.
- Pesan dengan beberapa laporan yang diragukan karena alasan bukan kronologi: tetap Review per baris (keputusan
  pemilik 24-12-2026). Tidak diubah tanpa persetujuan.
- Sisa variabel `VITE_SUPABASE_PROJECT_ID` (Production) di bundle Preview: tidak dipakai, perlu dirapikan nanti.
- Production belum menerima 0013–0015. Butuh persetujuan terpisah.
