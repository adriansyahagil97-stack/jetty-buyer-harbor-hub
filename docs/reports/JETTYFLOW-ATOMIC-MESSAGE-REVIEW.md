# JETTYFLOW — Atomic Message Review (BR-T-15)

Tanggal: 24-12-2026 WITA · Branch: `feature/whatsapp-intake-phase1` · Lingkungan: **LOKAL SAJA**

## 1. Keputusan pemilik

> Jika satu pesan WhatsApp berisi beberapa laporan event yang menghasilkan konflik kronologi setelah
> normalisasi waktu, SELURUH PESAN harus masuk Review.

Dicatat sebagai aturan **BR-T-15** (`docs/JETTYFLOW_BUSINESS_RULES.md` v1.5, branch `docs/business-rules`).

## 2. FAKTA — yang dibuat

| Bagian       | File                                                                                                                                 | Isi                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Database     | `docs/jettflow/proposed-migrations/0015_atomic_message_review.sql`                                                                   | Kolom `review_tasks.review_group` (boleh kosong), penahanan seluruh pesan, fungsi `resolve_message_review`, pengaman trigger |
| Rollback     | `0015_atomic_message_review_down.sql`                                                                                                | Mengembalikan fungsi 0013 persis (md5 sama dengan Preview)                                                                   |
| Aplikasi     | `src/components/intake/message-review-card.tsx`, `src/lib/intake/message-review.ts`, `review-queue.tsx`, `intake-api.ts`, `types.ts` | Kartu Review **"Pesan utuh"**                                                                                                |
| Tes DB       | `dbtest_atomic_review.sql` (52), `dbtest_atomic_concurrency.sh` (5), `dbtest_hci_chronology.sql` B3                                  | Lihat bagian 4                                                                                                               |
| Tes aplikasi | `src/test/review-queue.test.tsx` (+5), `src/test/message-review-decisions.test.ts` (4)                                               |                                                                                                                              |

### Cara kerja

1. **Penahanan.** Pesan dengan lebih dari satu laporan, lalu salah satunya kena konflik kronologi setelah
   pembulatan (`HCI_IDS_SEBELUM_AS`, `HCI_IDS_SESUDAH_COMM`, `AS_KOREKSI_KONFLIK`, `AUTO_TIDAK_SESUAI_AS`,
   `WAKTU_SEBELUM_ARV`): semua yang sempat dikerjakan untuk pesan itu dibatalkan dalam transaksi yang sama,
   lalu **setiap** baris masuk Review dengan satu `review_group`. Baris tanpa konflik diberi alasan
   "Ditahan bersama seluruh pesan" + apa yang akan tercatat (mis. "Tanpa konflik akan tercatat
   24-12-2026 09:55"). Status pesan `NEEDS_REVIEW`, `held_whole: true`, 0 APPLIED. Pesan asli tidak diubah.
2. **Keputusan.** Administrator/Coordinator memilih Setujui / Ubah / Tolak untuk **setiap** baris, mengisi
   satu alasan (wajib bila ada Ubah/Tolak), lalu menekan satu tombol **Simpan keputusan pesan**.
3. **Atomik.** `resolve_message_review` menerapkan baris yang disetujui berurutan (ARV, A/S, HCI & IDS, COMM,
   lainnya) dengan aturan yang sama seperti jalur lain. Bila satu saja ditolak aturan, **tidak ada** yang
   tercatat dan alasannya tampil di kartu. Keputusan harus mencakup semua baris (tidak bisa sebagian).
4. **Tanpa duplikat.** Kejadian yang sudah tercatat sebelumnya dicatat sebagai DUPLICATE, bukan baris baru.
5. **Audit.** Satu baris audit `review_groups / RESOLVE` berisi keputusan setiap baris, alasan dan hasil;
   ditambah audit biasa per tugas Review dan per kejadian.
6. **Pengaman.** `resolve_review_task` (per baris) menolak baris yang termasuk pesan utuh
   (`REVIEW_PESAN_UTUH`). Trigger menolak perubahan baris grup di luar `resolve_message_review`. Hak tulis
   tabel untuk pengguna aplikasi tetap tidak ada (sejak 0006). RLS tidak diubah.

**Lingkup (pertanyaan terbuka dicatat):** pesan dengan satu laporan saja, atau yang diragukan karena alasan
bukan kronologi (tongkang tidak disebut, kata rencana, dll.), tetap diperiksa per baris seperti sebelumnya.

## 3. HASIL PENGUJIAN — kasus pemilik (A/S 21:51 dan HCI & IDS 21:52 dalam satu pesan)

| Cek                                                | Hasil                                                                                         |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Sesudah pesan masuk: kejadian A/S tercatat?        | **Tidak** (0 APPLIED, 2 baris Review satu grup)                                               |
| Alasan konflik tersimpan                           | `HCI_IDS_SEBELUM_AS` pada baris HCI & IDS; baris A/S "Ditahan bersama seluruh pesan"          |
| Setujui keduanya tanpa ubah                        | **Ditolak seluruhnya**: "HCI & IDS hanya dapat dicatat sesudah A/S…"; A/S juga tidak tercatat |
| Setujui A/S + Ubah HCI & IDS ke jam yang sah       | A/S 21:55, HCI & IDS dicatat, COMM AUTO menyusul, dalam satu transaksi                        |
| Keputusan tidak lengkap / per baris / tanpa alasan | Ditolak (`REVIEW_PESAN_TIDAK_LENGKAP`, `REVIEW_PESAN_UTUH`, `NOTE_REQUIRED`)                  |
| Staff / Activity Creator memutuskan                | Ditolak (`FORBIDDEN`), tulis langsung ke tabel ditolak                                        |
| Dua coordinator bersamaan                          | Yang kedua menunggu 2,04 dtk lalu ditolak `REVIEW_ALREADY_DECIDED`; satu A/S saja             |
| Pesan asli                                         | Tidak berubah (teks tersimpan sama persis dengan yang dikirim, tes M1e)                       |
| Audit                                              | Baris `RESOLVE` + audit per tugas + audit per kejadian                                        |

### Uji di aplikasi (browser lokal, Pixel 7, data `[UJI]`)

Aplikasi hasil build dijalankan dengan Worker lokal → PostgREST → PostgreSQL lokal (bukan Preview). Coordinator
membuka `/review`:

- Kartu "Pesan utuh, 2 baris kejadian", pesan asli dan alasan setiap baris tampil
  (`img/atomic-review-pesan-utuh.png`).
- Setujui + Setujui → pesan merah "Ditolak: HCI & IDS hanya dapat dicatat sesudah A/S… Tidak ada data yang
  berubah." (`img/atomic-review-ditolak.png`); database: hanya ARV.
- Ubah HCI & IDS ke 10:00 + alasan → tersimpan. Database: `ARV 09:00`, `AS 09:55`, `HCI_IDS 10:00`,
  `COMM 10:05 AUTO`, kedua tugas RESOLVED (APPROVE, EDIT), 1 baris audit `RESOLVE`. Antrean kosong.

## 4. HASIL PENGUJIAN — seluruh tes

Basis: A = seperti Preview (0000–0010, 0012) + 0013 + 0014 + 0015 · B = dengan 0011 + 0013 + 0014 + 0015 ·
C = 0013 + 0015 tanpa 0014 · D = 0013 + 0014 tanpa 0015 (kontrol).

| Suite                   | A   | B   | C               | D   |
| ----------------------- | --- | --- | --------------- | --- |
| dbtest                  | 80  | 80  | 80              | 80  |
| dbtest_intake           | 59  | 59  | 58 \| 1 gagal   | 59  |
| dbtest_review           | 23  | 23  | 23              | 23  |
| dbtest_review_rls       | 31  | 31  | 31              | 31  |
| dbtest_message_privacy  | 45  | 45  | 45              | 45  |
| dbtest_device           | 55  | 55  | 55              | 55  |
| dbtest_guard            | 37  | 37  | 37              | 37  |
| dbtest_guard_deep       | 49  | 49  | 49              | 49  |
| dbtest_guard_plan_words | 30  | 30  | 30              | 30  |
| dbtest_hci_ids          | 25  | 25  | 21 \| 4 gagal   | 25  |
| dbtest_hci_chronology   | 132 | 132 | 110 \| 22 gagal | 132 |
| dbtest_atomic_review    | 52  | 52  | 52              | —   |
| dbtest_group_identity   | —   | 14  | —               | —   |

- Kegagalan di C **hanya** tes khusus 0014 (jumlahnya sama persis dengan kontrol tanpa 0014 sebelum 0015
  dibuat). Artinya 0015 tidak bergantung pada 0014 dan tidak merusak apa pun.
- guard_corpus 151/0 · parser_pipeline 71/71 · konkurensi kronologi 9/9 · konkurensi pesan utuh 5/5.
- Uji ujung-ke-ujung (Worker + PostgREST + DB): stage2 140/140 (A) dan 141/141 (B), phase4 corpus 80/80 (A, B).
- Aplikasi: Vitest **543/543** (31 file), `tsc --noEmit` bersih, ESLint file yang diubah 0 error/0 peringatan,
  Prettier bersih, `bun run build` berhasil.
- Rollback 0015 dengan data uji: snapshot sebelum = sesudah naik ×2 lalu turun ×2; naik lagi = naik pertama.
  Fungsi yang dipulihkan md5-nya sama dengan Preview.

**Tes yang diubah (transparan):** `dbtest_hci_chronology.sql` B3 (kasus pemilik dalam satu pesan) dulu
mengharapkan A/S tercatat dan hanya HCI & IDS ke Review. Sekarang: bila 0015 ada → seluruh pesan ditahan;
bila belum → hasil lama. Tidak ada tes yang dihapus.

## 5. Status Preview dan Cloudflare

- **FAKTA:** Preview masih menjalankan kode `87d2782` (22-12). Build `dev` `b8dd814` pada 02:10 dan 02:12 UTC
  gagal; sesudah pemilik mematikan "Disable builds", **belum ada build baru** (dicek 04:17 UTC).
- **Database Preview:** 0014 dan 0015 **belum** diterapkan (sesuai instruksi). Tidak ada data Preview diubah.
- Kode 0015 **belum** di-push ke `dev` (tidak ada deployment tambahan).

## 6. Rencana rilis yang diusulkan (masing-masing butuh persetujuan)

1. Pemilik menekan **Retry build** untuk `dev` di Cloudflare → saya memastikan Preview benar-benar
   menjalankan `b8dd814` (cek isi file JavaScript yang tayang).
2. Terapkan **0014** ke database Preview (snapshot sebelum/sesudah, rollback siap).
3. Terapkan **0015** ke database Preview (snapshot sebelum/sesudah, rollback siap). Antrean Review Preview
   saat ini: 2 tugas lama tanpa grup, tetap bisa diputuskan per baris.
4. Gabungkan branch fitur ke `dev` dan push → Cloudflare build → verifikasi tampilan "Pesan utuh".
   Aplikasi baru aman dijalankan **sebelum** 0015 ada (tanpa `review_group` tampil seperti biasa), jadi
   urutan 3 dan 4 boleh ditukar.

## 7. Masalah yang masih terbuka

- Cloudflare: build `dev` belum berjalan lagi sejak "Disable builds" dimatikan.
- 0011, 0014, 0015 belum ada di Preview; satu baris data lama di Preview belum dibulatkan.
- Keputusan pemilik: apakah pesan dengan beberapa laporan yang diragukan karena alasan **bukan kronologi**
  juga harus ditahan utuh? Saat ini tidak.
- Baris ARV di dalam pesan utuh hanya bisa Setujui/Tolak di kartu (perbaikan data ARV lewat formulir
  aktivitas), supaya keputusan pesan tetap sederhana.
- AUTO tetap terkunci; Production tidak disentuh.
