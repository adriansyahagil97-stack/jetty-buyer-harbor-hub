# Tahap 3: Audit keamanan menyeluruh + penutupan F-1 (migration 0008)

**Tanggal:** 20-12-2026 (WITA).

**Branch:** `feature/f1-security-tahap3` dari `dev` (`c99d570`).

**Commit:**

- `133bda2`: putaran pertama (0008, perbaikan T3-01 s.d. T3-06);
- `a17eac1`: putaran akhir (regresi tes, celah trik teks dan metadata);
- commit laporan ini.

**Belum digabung ke `dev`.** Migration 0008 **hanya diuji di PostgreSQL lokal sementara**. Preview dan
Production tidak diubah. Di Preview hanya dibaca daftar hak akses, tanpa menulis apa pun.

## 1. Status

**BELUM LULUS PENUH.** Alasannya:

1. **F-1 baru tertutup di kode.** F-1 baru benar-benar tertutup setelah 0008 dijalankan di database
   Preview. Langkah itu menunggu persetujuan pemilik.
2. **Uji HP fisik belum dilakukan.** Mode otomatis HP tetap dikunci.
3. **Pengaturan Supabase Auth belum diperiksa.** Pengaturannya tidak bisa saya baca (bagian 6).

Tidak ada temuan Critical atau High yang terbuka. Jumlah tes yang lulus **bukan** dasar penilaian. Setiap
temuan di bawah diuji dengan serangan nyata di database lokal.

## 2. Regresi tes: penyebab dan penyelesaian

| Tes                                              | Sebelum               | Penyebab                                                                                                                                                                                                                                | Penyelesaian                                                                                                                                                                                                                                                                                                              | Sesudah                              |
| ------------------------------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `dbtest_intake.sql`                              | 32/59 dengan 0008     | Bacaan buatan tangan yang tidak pernah dihasilkan pembaca asli: tanggal `2026-12-19` selalu diisi walau tidak tertulis di pesan (`TANGGAL_TIDAK_TERTULIS`), dan waktu kirim 12:00 lebih awal dari jam kejadian (`WAKTU_SESUDAH_PESAN`). | Bacaan dibuat seperti hasil pembaca: tanpa tanggal bila tidak tertulis, dan dikirim sesudah kejadian. Dua kasus ARV kini menyebut jetty, supaya yang diuji memang pemeriksaan perusahaan. Satu kasus menerima `WAKTU_SESUDAH_PESAN` sebagai alasan yang lebih awal untuk hasil yang sama (Review, tanggal tidak ditebak). | **59/59** di 0007 dan 0008           |
| `dbtest_device.sql`                              | berhenti di langkah 1 | Membuat HP dengan mode AUTO, padahal 0008 mengunci AUTO (`AUTO_MODE_LOCKED`).                                                                                                                                                           | Tes mengenali 0008 dan menguji perilaku barunya: HP baru REVIEW_ONLY, AUTO ditolak selama terkunci, buka kunci tercatat di audit log, ARV dari HP disetujui reviewer, kunci ulang menghentikan HP AUTO. Jalur otomatis hanya dibuka di database uji.                                                                      | **49/49** di 0007, **55/55** di 0008 |
| `stage2_e2e.ts` (HTTP → Worker → PostgREST → DB) | gagal di persiapan    | Sama: membuat HP AUTO.                                                                                                                                                                                                                  | Admin membuka kunci **lewat API** di database uji. Pemalsuan F-1 lewat RPC langsung kini tercatat "ditolak" (di 0007: "aktivitas DIBUAT").                                                                                                                                                                                | **128/128**                          |

Keamanan 0008 **tidak** dilemahkan. Tidak ada aturan penjaga yang diubah supaya tes lulus.

## 3. Audit mendalam migration 0008

### 3a. Yang ditinjau

- **SQL lengkap:**
  - 16 fungsi baru;
  - 1 trigger baru;
  - pembungkus `_apply_extraction_item`;
  - fungsi 0005 yang diganti nama (`_apply_extraction_item_unguarded`).
- **SECURITY DEFINER:**
  - semua fungsi DEFINER memakai `search_path = public`;
  - fungsi pembantu kini juga punya `search_path` tetap.
- **Pemanggil fungsi apply:**
  - hanya `apply_message_extraction` yang memanggil `_apply_extraction_item`;
  - `ingest_device_push` lewat jalur yang sama;
  - tidak ada fungsi lain yang memanggil versi tanpa penjaga (dicek dari isi semua fungsi di database).
- **GRANT/REVOKE:** penjaga, fungsi pembantu, pembungkus, dan versi tanpa penjaga tidak bisa dipanggil
  `anon` maupun `authenticated`.
- **RLS:** 30/30 tabel memakai RLS (lokal, dan Preview dicek baca-saja). `app_settings` hanya bisa diubah
  admin, tidak bisa ditambah, dan tidak bisa dihapus.
- **Keputusan manusia** (`resolve_review_task`) tidak melewati penjaga, karena itu keputusan orang
  berwenang yang tercatat di audit log. Tugas Review yang dibuat sebelum 0008 tetap bisa diputuskan
  sesudah 0008 (diuji).

### 3b. Celah yang ditemukan di putaran akhir (dan sudah ditutup)

| ID    | Risiko     | Celah (dibuktikan dengan uji)                                                                                                                                                                                                                                                                                                                                                                         | Penutupan                                                                                                                                                                                                                                                                                                                                                                | Uji                                                                     |
| ----- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| T3-12 | **High**   | Pesan "ETA 18:00 Arrival at Jetty" **tercatat sebagai kedatangan sungguhan** bila kata ETA disamarkan dengan karakter tanpa lebar (E​TA), huruf Kiril (ЕТА), huruf lebar (ＥＴＡ), atau ditulis "E.T.A".                                                                                                                                                                                              | Penjaga membaca salinan kerja yang dinormalkan: karakter tak terlihat dibuang dan huruf lebar dilipat (NFKC). Huruf mirip dari aksara Yunani, Kiril, Armenia, dan Cherokee, serta karakter pembalik arah, membuat bacaan masuk Review (`TEKS_TIDAK_WAJAR`). "E.T.A" / "E. T. B." dikenali sebagai rencana, di database dan di pembaca aplikasi. Pesan asli tidak diubah. | `dbtest_guard_deep` D6 (emoji dan huruf beraksen tetap tercatat normal) |
| T3-10 | **Medium** | Operator bisa INSERT langsung ke `incoming_messages` dengan kanal, perangkat, waktu kirim, atau kunci duplikat (`content_hash`) bebas. Contohnya menanam kunci pesan yang belum datang, sehingga pesan asli dibuang sebagai "duplikat". Operator juga bisa menambah catatan bacaan palsu (`ai_extractions`) dan tautan bukti palsu (`activity_message_links`), serta mengubah status pesan sesukanya. | Hak INSERT di ketiga tabel dicabut, karena aplikasi selalu memakai fungsi database. Trigger `protect_message_status` hanya mengizinkan orang menandai pesan yang **belum terbaca** sebagai FAILED (dipakai aplikasi saat pembaca gagal). Status lain hanya lewat fungsi.                                                                                                 | D5 (9 pemeriksaan)                                                      |

### 3c. Hal yang diuji dan terbukti aman

| Skenario                                                                                                                                                            | Hasil                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Satu pesan berisi 5 kejadian (stop valid, continue "ETA", jam palsu, jenis salah, continue valid)                                                                   | Tiap kejadian diperiksa sendiri: 2 tercatat, 3 masuk Review. Hanya 1 stop dan 1 continue yang tersimpan. |
| Alias jenis ("Completed Loading", "comp "), jam "14.00" / "14:00:00", tanggal "19-12-2026" / ISO dengan jam, keyakinan "HIGH", item bukan objek, lebih dari 50 item | Semua Review atau ditolak. Tidak ada yang tercatat.                                                      |
| Pesan ganda; pesan yang sama diterapkan 2×; kejadian yang sama di pesan lain                                                                                        | Disimpan sekali. Penerapan kedua mengembalikan hasil pertama. Kejadian kembar ditandai DUPLICATE.        |
| Mencoba ulang pesan yang sudah ditolak penjaga dengan bacaan lain                                                                                                   | Ditolak (`already_processed`). Bacaan palsu tidak bisa diganti.                                          |
| Pemalsuan metadata: INSERT langsung, menanam kunci, mengubah hasil, mengubah waktu kirim, mengubah status, browser mengaku HP, anon memanggil fungsi                | Semua ditolak.                                                                                           |
| 20 serangan F-1 + 51 bacaan ragu dipalsukan menjadi "yakin" + 80 bacaan yakin asli (`guard_corpus.ts`)                                                              | 0 lolos, 0 salah blokir (`LULUS\|151\|0`).                                                               |

### 3d. Data historis dan rollback

- **Data lama tidak berubah.** Hash tabel activities, events, messages, reviews, sequences, dan devices
  **sama persis** sebelum 0008, sesudah apply 2×, sesudah rollback 2×, dan sesudah apply lagi.
- **Tugas Review lama** (20 tugas terbuka dibuat sebelum 0008) tetap bisa diputuskan sesudah 0008.
- **Rollback (`0008_reading_guard_down.sql`):**
  - 0 fungsi 0008 tersisa, 0 trigger tersisa, dan baris pengaturan dihapus;
  - skema sama dengan sebelum 0008;
  - dengan hak tabel disamakan seperti Preview, hak akses sesudah rollback **0 selisih** dari sebelum 0008.
- **Penting:** rollback juga membuka kembali F-1 dan mengembalikan default HP ke AUTO, persis seperti 0007.

## 4. Audit mode REVIEW_ONLY (Android)

| Pemeriksaan                                                                                                                              | Hasil                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| HP baru                                                                                                                                  | REVIEW_ONLY otomatis.                                                                                                                  |
| 5 pesan HP yang jelas (ARV, Stop, Continue, Final Draft, CSOF)                                                                           | Kelimanya NEEDS_REVIEW. **0 aktivitas, 0 event, 0 nomor sandar** terpakai. Tiap bacaan punya tugas Review dengan alasan mode bayangan. |
| Bacaan untuk item yang tidak dikirim HP                                                                                                  | Diabaikan.                                                                                                                             |
| Operator menerapkan bacaan lain ke pesan HP sesudahnya                                                                                   | Ditolak (`already_processed`).                                                                                                         |
| HP yang diubah ke AUTO lewat jalur belakang (seperti HP lama 0007)                                                                       | Tetap tertahan (`MODE_BAYANGAN_WAJIB`), tidak ada yang tercatat.                                                                       |
| Mengubah mode atau membuka kunci: operator, koordinator, anon, UPDATE langsung tabel perangkat, menambah atau menghapus baris pengaturan | Semua ditolak. Kunci tetap tertutup.                                                                                                   |
| Admin                                                                                                                                    | Satu-satunya yang bisa membuka kunci, dan tercatat di audit log dengan nama admin.                                                     |
| ARV dari HP                                                                                                                              | Selalu masuk Review, bahkan bila kunci dibuka.                                                                                         |

**Mode otomatis tidak dibuka di mana pun selain di database uji sementara.** Pembukaan di Preview atau
Production perlu uji HP fisik selesai dan persetujuan pemilik.

## 5. Temuan lain

### Sudah ditutup (di branch ini)

| ID         | Risiko                | Ringkasan                                                                              |
| ---------- | --------------------- | -------------------------------------------------------------------------------------- |
| F-1 (kode) | Medium                | Penjaga database 0008 (aktif setelah 0008 dijalankan).                                 |
| T3-12      | High                  | Trik teks menyembunyikan kata rencana (bagian 3b).                                     |
| T3-10      | Medium                | Pemalsuan sumber atau metadata pesan oleh operator (bagian 3b).                        |
| T3-01      | Medium                | `/share` memproses teks dari link tanpa ketukan, sekarang perlu satu ketukan.          |
| T3-02      | Low                   | Header keamanan browser (anti-clickjacking, nosniff, HSTS, dll.).                      |
| P-01       | Low                   | HTTP kini dialihkan ke HTTPS (308) oleh Worker; tes `security-headers.test.ts`.        |
| T3-04      | Low                   | ID dari address bar dimasukkan ke filter, kini hanya UUID.                             |
| T3-05      | Low                   | Hak tabel bawaan TRUNCATE/TRIGGER/REFERENCES dicabut; `search_path` pembantu dipasang. |
| T3-06      | High (dependensi dev) | `ws`, `semver`, `minimatch` diperbarui di `bun.lock`.                                  |

### Belum ditutup

| ID          | Risiko                | Kondisi sebenarnya                                                                                                                                                                                                                                                       | Rekomendasi                                                                                                                                           |
| ----------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-4         | Low                   | Detail di bawah tabel.                                                                                                                                                                                                                                                   | Tidak perlu perubahan sekarang. Bila pemasangan HP terganggu: tunggu 10 menit atau buat kode baru. Rate limit Cloudflare opsional, butuh persetujuan. |
| T3-06b      | Moderate (dev)        | `esbuild 0.18.20` lewat `drizzle-kit`. Celahnya hanya di server pengembangan esbuild (`serve`), yang tidak pernah dijalankan. `drizzle-kit` tidak dipakai di alur kerja sekarang: migration ditulis tangan dan `drizzle/migrations` hanya riwayat.                       | Pilihan: (a) terima risikonya; (b) hapus `drizzle-kit` dari devDependencies (perlu persetujuan, mengubah daftar paket).                               |
| T3-09       | Info (turun dari Low) | `BootReceiver` Android diekspor. Kodenya hanya bereaksi pada `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED`, dua siaran yang hanya boleh dikirim sistem Android. Akibat terburuk: penjadwalan ulang sinkronisasi dan laporan "aplikasi dimulai ulang" palsu, tanpa data bocor. | Tidak diubah sekarang (Android dibekukan). Saat uji HP fisik: tambah tes bahwa intent dari aplikasi lain diabaikan.                                   |
| T3-11       | Low                   | CSP penuh (script/style) belum dipasang.                                                                                                                                                                                                                                 | Petakan skrip inline SSR dulu, di tahap berikutnya.                                                                                                   |
| T3-13       | Info                  | Waktu kirim yang diketik operator di halaman Pesan Masuk menentukan tanggal kejadian bila pesan tidak menulis tanggal. Waktu kirim di masa depan ditolak. Siapa yang mengirim selalu tercatat.                                                                           | Diterima: operator memang bertanggung jawab atas waktu kirim yang ia isi.                                                                             |
| F-5         | Info                  | Event masih diterima setelah CSOF.                                                                                                                                                                                                                                       | Keputusan spesifikasi pemilik.                                                                                                                        |
| F-6         | Info                  | ID proyek Production ada di `.env` (hanya kunci publik).                                                                                                                                                                                                                 | Diterima.                                                                                                                                             |
| Data BBA/BC | Info                  | Peran berlaku global.                                                                                                                                                                                                                                                    | Keputusan pemilik bila perlu dipisah.                                                                                                                 |

**Rincian F-4 (rate limit):**

- Permintaan HP tanpa tanda tangan sah ditolak sebelum apa pun disimpan. Nonce baru dicatat sesudah
  tanda tangan cocok, jadi tabel tidak bisa digelembungkan.
- Kode pasangan: 32¹⁰ kemungkinan, berlaku 10 menit, dan dikunci setelah 30 salah dalam 10 menit.
  Menebaknya mustahil.
- Risiko nyata yang tersisa: orang luar bisa **terus memicu kunci pemasangan** (sekitar 30 permintaan
  per 10 menit), sehingga HP baru tidak bisa dipasangkan sementara.
- Rate limit di Worker tidak menutup ini, karena API Supabase bisa dipanggil langsung dengan kunci publik.

## 6. Daftar periksa Supabase Authentication (BELUM DIPERIKSA)

Kredensial yang saya pakai tidak punya izin `auth_config_read`. **Saya tidak mengetahui nilai-nilai ini
dan tidak mengarangnya.** Pemilik memeriksanya di dashboard Supabase **Preview** (`zlwlfngsjnwqhcwslggn`).
Untuk Production, pemeriksaan dilakukan terpisah dan hanya dengan izin.

| #   | Menu (dashboard Supabase)                                           | Yang dicek              | Yang disarankan                                                                                                                            | Status          |
| --- | ------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------- |
| 1   | Authentication → Sign In / Providers → "Allow new users to sign up" | Pendaftaran terbuka?    | Matikan bila semua akun dibuat oleh admin. Bila tetap terbuka: akun baru tanpa peran tidak bisa membaca data apa pun (sudah diuji di RLS). | belum diperiksa |
| 2   | Providers → Email → "Confirm email"                                 | Konfirmasi email aktif? | Aktif. Admin pertama hanya untuk email yang ditetapkan **dan sudah dikonfirmasi**.                                                         | belum diperiksa |
| 3   | Providers → Email → panjang dan jenis karakter password             | Minimal berapa?         | ≥ 8 (lebih baik 10), campuran huruf dan angka.                                                                                             | belum diperiksa |
| 4   | "Prevent use of leaked passwords"                                   | Aktif?                  | Aktifkan bila tersedia di paket yang dipakai. Fitur ini mungkin hanya ada di paket berbayar; jangan berlangganan tanpa keputusan pemilik.  | belum diperiksa |
| 5   | URL Configuration → Site URL dan Redirect URLs                      | Isinya?                 | Hanya `https://jettyflow-preview.adriansyahagil97.workers.dev` (tanpa wildcard `*`).                                                       | belum diperiksa |
| 6   | Sessions / JWT expiry                                               | Berapa detik?           | ≤ 3600; rotasi refresh token aktif.                                                                                                        | belum diperiksa |
| 7   | Rate Limits                                                         | Angka bawaan diubah?    | Tetap bawaan atau lebih ketat.                                                                                                             | belum diperiksa |
| 8   | Anonymous sign-ins                                                  | Aktif?                  | Mati.                                                                                                                                      | belum diperiksa |
| 9   | Provider lain (Phone, Google, dll.)                                 | Aktif?                  | Mati bila tidak dipakai.                                                                                                                   | belum diperiksa |
| 10  | Multi-Factor (TOTP)                                                 | Tersedia untuk admin?   | Disarankan untuk akun admin.                                                                                                               | belum diperiksa |
| 11  | CAPTCHA (Turnstile/hCaptcha) pada daftar dan masuk                  | Aktif?                  | Opsional, bila pendaftaran tetap terbuka.                                                                                                  | belum diperiksa |

## 7. Daftar tes dan hasil (putaran akhir)

Semua dijalankan di PostgreSQL 16 lokal sementara, setiap suite di database baru.

| Tes                                                | 0000–0007         | 0000–0008                                                                                                                                                                      | Sesudah rollback |
| -------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| `dbtest.sql` (Daily Activity)                      | 80/80             | 80/80                                                                                                                                                                          | 80/80            |
| `dbtest_intake.sql`                                | 59/59             | 59/59                                                                                                                                                                          | 59/59            |
| `dbtest_review.sql`                                | 23/23             | 23/23                                                                                                                                                                          | 23/23            |
| `dbtest_device.sql`                                | 49/49             | 55/55                                                                                                                                                                          | 49/49            |
| `dbtest_guard.sql`                                 | –                 | 37/37                                                                                                                                                                          | –                |
| `dbtest_guard_deep.sql` (baru)                     | –                 | 49/49 (sebelum perbaikan: 35/49. Dari 14 yang gagal: 5 karena trik teks, yaitu 4 kebocoran ditambah 1 ringkasannya; 6 karena celah metadata; 3 karena kesalahan data uji saya) | –                |
| `guard_corpus.ts`                                  | –                 | LULUS 151/0                                                                                                                                                                    | –                |
| `parser_pipeline.ts` (pembaca asli → DB → laporan) | –                 | 71/71                                                                                                                                                                          | –                |
| `stage2_e2e.ts` (HTTP → Worker → PostgREST)        | 126/126 (Tahap 2) | 128/128                                                                                                                                                                        | –                |
| Vitest (aplikasi)                                  | –                 | 321/321                                                                                                                                                                        | –                |
| `tsc --noEmit`, ESLint, Prettier, build Worker     | –                 | bersih, berhasil                                                                                                                                                               | –                |

## 8. File yang berubah

**Putaran akhir (`a17eac1`):**

- `docs/jettflow/proposed-migrations/0008_reading_guard.sql`:
  - normalisasi teks;
  - `TEKS_TIDAK_WAJAR`;
  - kata rencana E.T.A;
  - bagian 8 (jejak bukti, trigger status).
- `docs/jettflow/proposed-migrations/0008_reading_guard_down.sql`: pembatalan bagian 8 dan fungsi baru.
- `docs/jettflow/db-tests/dbtest_guard_deep.sql`: baru, 49 pemeriksaan.
- Tes yang diperbarui: `dbtest_intake.sql`, `dbtest_device.sql`, `stage2_e2e.ts`, `guard_corpus.ts`,
  `README.md`.
- Kode aplikasi:
  - `src/lib/intake/rules-reader.ts` (E.T.A);
  - `src/lib/intake/types.ts` (label `TEKS_TIDAK_WAJAR`);
  - `src/test/fixtures/reader-cases.ts` dan `src/test/intake-parser-regression.test.ts` (2 kasus baru).

**Putaran pertama (`133bda2`):** lihat pesan commit. Isinya 0008, header keamanan, `/share`, filter
riwayat, dependensi, dan form perangkat.

## 9. Yang memerlukan keputusan pemilik

1. **Menjalankan 0008 di database Preview.** Rencananya:
   - snapshot baca-saja sebelum dan sesudah;
   - apply 2×;
   - uji serangan F-1 dan trik teks lewat Preview;
   - rollback tersedia.
2. **Menggabungkan `feature/f1-security-tahap3` ke `dev`.** Link Preview ikut diperbarui. Perubahan yang
   terlihat: tombol "Proses pesan ini" pada pesan dari Bagikan, dan form HP default mode bayangan.
3. **Pemeriksaan Supabase Auth** (bagian 6) oleh pemilik.
4. **Opsional:**
   - hapus `drizzle-kit` (T3-06b);
   - rate limit Cloudflare (F-4);
   - CI GitHub Actions (kuota gratis GitHub).
5. **Membuka mode otomatis HP:** hanya setelah uji HP fisik selesai dan ada izin tertulis perusahaan.

## 10. Keamanan pekerjaan

- `main` dan Production tidak disentuh.
- 0008 tidak dijalankan di Preview maupun Production.
- Data Preview tidak diubah; hanya query metadata baca-saja.
- AI dan layanan berbayar tetap mati.
- Tidak ada rahasia yang dicetak.
- Branch belum digabung ke `dev`.
