# JETTYFLOW — Approved Decisions Implementation & Preview Deployment Recovery

Tanggal: 24-12-2026 (WITA). Branch kerja: `feature/whatsapp-intake-phase1`.

## Keputusan pemilik (24-12-2026)

1. Production branch Cloudflare Worker `jettyflow-preview` harus `dev`.
2. Konflik kronologi akibat pembulatan waktu masuk Review.
3. Event AUTO yang dikonfirmasi secara eksplisit oleh laporan WhatsApp dikunci terhadap perhitungan ulang
   A/S, juga bila jam laporannya sama dengan jam AUTO.

Dicatat sebagai BR-T-14 di `docs/JETTYFLOW_BUSINESS_RULES.md` versi 1.4 (branch `docs/business-rules`).

---

## 1. Status perubahan Production branch Cloudflare

**FAKTA**

- Sesi ini tidak punya akses ke Cloudflare Dashboard atau API (host Cloudflare ditolak oleh jaringan sesi,
  dan tidak ada token Cloudflare). Pengaturan **tidak diubah** oleh Claude, dan **tidak diklaim berhasil**.
- Bukti dari GitHub (check-runs): sampai 22-12-2026 setiap push ke `dev` menghasilkan 2 build, yaitu build
  production yang berhasil (deploy) dan build non-production yang gagal. Sejak 24-12-2026, push ke `dev`
  (`9ba34fa`, `965be57`) hanya menghasilkan build yang gagal dalam ±30 detik. Tanda ini sama dengan build
  branch fitur. Penyebab yang paling mungkin: Production branch sudah tidak lagi `dev`.

**Langkah manual untuk pemilik** (dari HP atau laptop, di dash.cloudflare.com):

1. Buka **Workers & Pages** → pilih **jettyflow-preview** (bukan Worker lain).
2. Buka **Settings** → **Build** → **Branch control**.
3. **Periksa dulu** nilai _Production branch_ sekarang, lalu catat atau foto layarnya.
4. Ubah _Production branch_ menjadi `dev`, lalu **Save**. Jangan ubah Build command, Deploy command,
   Variables, Secrets, atau pengaturan lain.
5. Buka tab **Deployments** / **Builds** → pada build terbaru dari `dev`, pilih **Retry build**. Cara lain:
   tunggu build baru dari push `dev` berikutnya.
6. Kabari Claude. Claude akan memeriksa kode yang benar-benar tayang (lihat bagian 3).

## 2. Status Retry build

**BELUM DAPAT DIVERIFIKASI / BELUM DILAKUKAN.** Retry hanya bisa dilakukan dari Cloudflare. Pada
24-12-2026 pukul 10:07 WITA, kedua build untuk `965be57` masih _failure_ (00:51 dan 00:52 UTC), dan belum
ada build baru.

## 3. SHA yang benar-benar berjalan di Preview

**FAKTA (hasil pemeriksaan 24-12-2026 pukul 10:07 WITA):** Preview masih menjalankan kode `87d2782`
(dari build production terakhir yang berhasil, 22-12-2026), **bukan** `965be57`.

Bukti: seluruh 82 file JavaScript/CSS yang dimuat Preview diunduh (mengikuti redirect 307 ke `/dashboard`).
Hasilnya dibandingkan dengan build lokal kode terbaru:

| Penanda kode 0013                  | Build lokal terbaru | Preview tayang |
| ---------------------------------- | ------------------- | -------------- |
| teks "Dicatat sebagai"             | ada (1 file)        | 0              |
| `AS_KOREKSI_KONFLIK`               | ada (3 file)        | 0              |
| teks "dilaporkan"                  | ada (2 file)        | 0              |
| teks "menggantikan waktu otomatis" | ada (1 file)        | 0              |
| kolom `source_occurred_at`         | ada (2 file)        | 0              |

## 4. Verifikasi tampilan aplikasi terbaru

**BELUM DAPAT DIVERIFIKASI** di Preview, karena kode baru belum tayang (bagian 3). Kompatibilitas: kode lama
di Preview tetap berjalan dengan database 0013. Database tetap menolak urutan yang salah. Hanya teks
penjelasan baru di formulir yang belum tampil.

## 5. Implementasi penguncian event aktual (migration 0014)

**FAKTA**

- File baru: `docs/jettflow/proposed-migrations/0014_lock_confirmed_auto.sql` dan
  `0014_lock_confirmed_auto_down.sql`. Hanya satu fungsi yang diubah, `_record_reported_event`, dengan
  signature dan hak akses yang sama (tidak bisa dipanggil pengguna aplikasi).
- Laporan WhatsApp eksplisit HCI & IDS / COMM atas baris AUTO, termasuk yang disetujui di Review, mengubah
  baris itu menjadi **aktual**: sumber AI, pesan terhubung, jam laporan disimpan, audit `AUTO → AI`. Ini
  berlaku juga untuk **jam yang sama** (hasil `CONFIRMED_AUTO`, status `APPLIED`). Tidak ada baris kedua.
- Koreksi A/S hanya menghitung ulang baris yang masih AUTO, jadi baris yang sudah dikonfirmasi tidak
  bergeser. Bila koreksi membuat urutan tidak sah terhadap baris itu, koreksi ditolak seluruhnya
  (`AS_KOREKSI_KONFLIK`, alasannya menyebut "(dari pesan)").
- Bukan konfirmasi: jam yang sama diketik di formulir, pesan tentang kejadian lain, dan bacaan ragu yang
  belum disetujui di Review.
- Laporan yang sama lagi dicatat `DUPLICATE`. Laporan berbeda setelah konfirmasi masuk Review (KONFLIK).
- Aplikasi tidak perlu diubah: di aplikasi, event bersumber AI sudah dianggap terkunci
  (`asCorrectionPreview` / `eventBlockers`). Tes aplikasi ditambahkan.
- **0014 belum diterapkan ke Preview maupun Production.** Ini perlu persetujuan terpisah. Pemeriksaan
  read-only Preview 24-12-2026: 0 baris AUTO yang sudah ditandai pesan, dan definisi fungsi di Preview sama
  dengan 0013 lokal (md5 `85f649dc…`).

**HASIL PENGUJIAN (lokal, PostgreSQL 17 sementara)**

- 0014 ×2 (bisa dijalankan ulang). Rollback ×2 mengembalikan definisi 0013 persis. Snapshot katalog dan
  sidik jari data sebelum = sesudah (up ×2, down ×2), dan up lagi = up pertama.
- Kontrol tanpa 0014: suite kronologi 110|22|132 dan hci_ids 21|4|25. Jadi tes baru benar-benar menguji
  perilaku 0014.

## 6. Hasil pengujian konflik kronologi

**HASIL PENGUJIAN** (`dbtest_hci_chronology.sql` grup B dan L, semua lulus):

- B1–B2e, contoh pemilik: A/S 21:51 dicatat 21:55, lalu HCI & IDS 21:52 → 21:50. Hasilnya Review dengan
  kode `HCI_IDS_SEBELUM_AS`, dan alasannya menyebut A/S 19-12-2026 21:55. Laporan ditolak utuh: kejadian
  yang sah, ID baris, dan audit event tidak berubah. Pesan asli tersimpan apa adanya, dan tugas Review
  menyimpan alasannya. Setujui tanpa perubahan tetap ditolak, dan tugas tetap terbuka.
- B3: kedua baris dalam satu pesan menghasilkan A/S tercatat, HCI & IDS ke Review, dan status pesan
  NEEDS_REVIEW.
- L1–L8c: konfirmasi pada jam yang sama; koreksi A/S setelah konfirmasi (diizinkan bila urutan sah,
  ditolak bila tidak); AUTO yang belum dikonfirmasi tetap dihitung ulang; laporan sama berulang
  (DUPLICATE); laporan bertentangan (Review); jam yang diketik bukan konfirmasi; konfirmasi lewat Review;
  pergantian tanggal tengah malam WITA.

## 7. Hasil seluruh test suite

Base A = sama seperti Preview sebelum 0013 (0000–0010, 0012). Base B = dengan 0011. Keduanya ditambah 0013
dan 0014.

| Suite                     | Base A  | Base B  |
| ------------------------- | ------- | ------- |
| dbtest                    | 80/80   | 80/80   |
| dbtest_intake             | 59/59   | 59/59   |
| dbtest_review             | 23/23   | 23/23   |
| dbtest_review_rls         | 31/31   | 31/31   |
| dbtest_message_privacy    | 45/45   | 45/45   |
| dbtest_device             | 55/55   | 55/55   |
| dbtest_guard              | 37/37   | 37/37   |
| dbtest_guard_deep         | 49/49   | 49/49   |
| dbtest_guard_plan_words   | 30/30   | 30/30   |
| dbtest_hci_ids            | 25/25   | 25/25   |
| dbtest_hci_chronology     | 132/132 | 132/132 |
| dbtest_group_identity     | —       | 14/14   |
| dbtest_hci_concurrency.sh | 9/9     | —       |
| guard_corpus              | 151/0   | —       |
| parser_pipeline           | 71/71   | —       |
| stage2_e2e (stack lokal)  | 140/140 | 141/141 |
| phase4_corpus_e2e         | 80/80   | 80/80   |

Lain-lain: Vitest 534/534 (30 file), `tsc --noEmit` bersih, ESLint dan Prettier bersih untuk file yang
diubah, `bun run build` berhasil. Suite kronologi sengaja mencetak 3 baris ERROR (E34–E34c: penulisan
langsung yang harus ditolak).

**Tes yang diubah, secara terbuka, karena aturan lama "jam sama = DUPLICATE, tetap AUTO" diganti keputusan
24-12-2026:** intake (COMM sama dengan hitungan), hci_ids 2a, 4a, 7a (dipindah ke aktivitas yang belum
dikonfirmasi; 7c/7d ditambahkan), kronologi AU2, AU2b, AU3, AU9, AU12–AU14, K5/K6 (dipecah menjadi
K5–K5c dan K6–K6c), A4, D22, serta E2E D4 (D4b ditambahkan). Tidak ada tes yang dihapus atau dilemahkan.

## 8. Masalah yang masih terbuka

1. **Production branch Cloudflare dan Retry build:** menunggu pemilik (bagian 1). Selama belum diubah,
   push ke `dev` tidak akan tayang di Preview.
2. **0014 belum di Preview:** perlu persetujuan pemilik. Sampai diterapkan, laporan WhatsApp pada jam yang
   sama dengan AUTO di Preview masih dicatat DUPLICATE dan baris tetap AUTO (aturan 0013).
3. **Pertanyaan tafsiran:** bila satu pesan berisi A/S dan HCI & IDS yang bertentangan setelah pembulatan,
   sekarang A/S tetap dicatat dan hanya baris HCI & IDS yang ke Review (diproses per baris). Apakah seluruh
   pesan harus ke Review? Belum diputuskan, jadi tidak diubah.
4. Halaman Pesan Masuk belum menampilkan teks khusus "mengonfirmasi waktu otomatis" untuk `CONFIRMED_AUTO`
   (hanya "tercatat"). Ini perbaikan tampilan kecil, bisa dikerjakan bila disetujui.
5. Migration 0011 belum di Preview (sudah diketahui sebelumnya).
6. Satu baris data lama di Preview belum dibulatkan, dan baru dibulatkan saat diubah.
7. GitHub check "Workers Builds" untuk branch fitur tetap merah (build non-production). Pengaturan ini
   tidak diubah.

## Batas yang dijaga

AUTO mode tetap LOCKED. Tidak ada pesan ke grup WhatsApp operasional. Tidak ada migration ke Preview atau
Production. Data operasional Preview tidak diubah (hanya query read-only). Production tidak disentuh. Tidak
ada force push. `main` tidak diubah.
