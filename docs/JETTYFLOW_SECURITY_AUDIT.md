# JETTYFLOW — Security Audit (Phase 1)

Tanggal: 20-12-2026. Baseline: `dev @ c99d570`, ditambah branch keamanan `feature/f1-security-tahap3 @ e6278df` yang belum digabung.

Dokumen ini menggabungkan hasil Tahap 3 (`docs/jettflow/tahap-3-security-audit.md` di branch `feature/f1-security-tahap3`, berisi bukti uji lengkap) dengan pemeriksaan baru putaran ini. **Tidak ada sistem yang aman mutlak**; yang dicatat di sini adalah risiko yang ditemukan, buktinya, dan statusnya.

Label status: **VERIFIED** (diperbaiki dan dibuktikan dengan tes), **IMPLEMENTED** (diperbaiki, belum aktif di Preview), **OPEN** (belum diperbaiki), **ACCEPTED** (risiko diterima), **APPROVAL REQUIRED**.

## 1. Cakupan dan cara pemeriksaan

| Area                 | Cara memeriksa                                                                                                                                          | Belum bisa diperiksa                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Secret               | Pindai file terlacak + **seluruh riwayat git semua branch** (service_role, sb_secret, private key, token GitHub/AWS/Slack/Anthropic, password keystore) | Log Cloudflare, dashboard Supabase                    |
| Frontend             | Cari `dangerouslySetInnerHTML`/`innerHTML`/`eval`; cek source map dan header di Preview langsung                                                        | —                                                     |
| Autentikasi          | Kode login, reset password, penyimpanan sesi                                                                                                            | **Pengaturan Supabase Auth** (izin akses tidak cukup) |
| Otorisasi + database | RLS, policy, GRANT, fungsi SECURITY DEFINER di Preview (baca-saja) + uji perilaku nyata per peran di database sementara                                 | Production                                            |
| API Worker           | Kode `/api/device/*`, uji metode HTTP di Preview, uji E2E lokal                                                                                         | —                                                     |
| Android              | Tinjau kode, manifest, izin, protokol tanda tangan                                                                                                      | **HP fisik**                                          |
| Alat pengembangan    | `bun audit`, CLAUDE/AGENTS, hooks, skrip                                                                                                                | —                                                     |

## 2. Hasil pemeriksaan baru putaran ini (bukti)

- **Secret di riwayat git: tidak ditemukan.** Pola yang cocok hanya pernyataan `grant ... to service_role` di SQL dan nama properti `storePassword` di skrip build Android (nilainya dibaca dari file lokal yang tidak di-commit). `.env` yang terlacak hanya berisi 6 variabel: URL, ID proyek, dan **kunci publik** (publishable), yang memang dirancang untuk dibaca browser.
- **Source map tidak tersaji** di Preview: 3 aset JS dicoba, semua `.map` → 404, tidak ada `sourceMappingURL`.
- **API perangkat hanya menerima POST**: GET ke `/api/device/push|pair|config` → 405.
- **RLS aktif di 30 dari 30 tabel** `public` di Preview. `anon` tidak punya SELECT di tabel mana pun. Fungsi yang bisa dipanggil `anon` hanya 3 fungsi perangkat (yang memeriksa tanda tangan HMAC sendiri), `norm_name` (fungsi teks murni), dan `rls_auto_enable` (event trigger — tidak bisa dipanggil langsung).
- **Peran Admin terlindungi**: trigger `protect_last_admin` mencegah Admin terakhir dihapus; `audit_user_roles` mencatat setiap perubahan peran. Hanya Admin yang bisa menambah/menghapus peran (policy diperiksa).
- **Sesi login** disimpan di `localStorage` browser (bawaan Supabase). Risiko pencurian token hanya ada jika ada XSS; tidak ditemukan titik XSS di kode aplikasi (satu-satunya `dangerouslySetInnerHTML` adalah komponen grafik shadcn yang hanya menyisipkan warna dari konfigurasi kode).
- **Preview saat ini (`dev`) belum punya header keamanan** (CSP, X-Frame-Options, HSTS, dll.). Header sudah ada di branch keamanan, belum digabung.
- **HTTP tidak dialihkan ke HTTPS**: `http://jettyflow-preview…/` menjawab 307 ke `http://…/dashboard`.
- **Pemisahan data antar-perusahaan**: aplikasi ini satu organisasi. Peran tidak dibatasi per perusahaan; semua peran yang berhak melihat data melihat BBA dan BC. Ini desain, bukan celah — dicatat agar tidak diasumsikan sebaliknya.

## 3. Daftar temuan

| ID     | Tingkat        | Objek                                                           | Ringkasan                                                                                                                          | Status                                           |
| ------ | -------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| F-1    | Medium         | `apply_message_extraction` / `_apply_extraction_item`           | Operator yang login bisa mengirim "bacaan" palsu langsung ke RPC (mis. ARV yang tidak ada di pesan) dan membuat event              | IMPLEMENTED (0008, menunggu persetujuan Preview) |
| T3-12  | High           | Penjaga 0008                                                    | Kata ETA disamarkan (karakter tak terlihat, huruf Kiril, huruf lebar, "E.T.A") lolos sebagai kedatangan                            | IMPLEMENTED (0008)                               |
| T3-10  | Medium         | `incoming_messages`, `ai_extractions`, `activity_message_links` | Operator bisa INSERT langsung dengan metadata palsu, menanam kunci duplikat                                                        | IMPLEMENTED (0008)                               |
| T3-01  | Medium         | `/share`                                                        | Teks dari link diproses tanpa ketukan pengguna                                                                                     | IMPLEMENTED (branch keamanan)                    |
| T3-02  | Low            | `src/server.ts`                                                 | Header keamanan browser tidak ada                                                                                                  | IMPLEMENTED (branch keamanan)                    |
| T3-04  | Low            | Filter riwayat perubahan                                        | ID dari address bar masuk filter tanpa cek format                                                                                  | IMPLEMENTED (branch keamanan)                    |
| T3-05  | Low            | GRANT bawaan                                                    | TRUNCATE/TRIGGER/REFERENCES untuk anon/authenticated                                                                               | IMPLEMENTED (0008)                               |
| T3-06  | High (dev)     | `bun.lock`                                                      | `ws`, `semver`, `minimatch` rentan                                                                                                 | IMPLEMENTED (branch keamanan)                    |
| P-01   | Low            | Worker (semua rute)                                             | HTTP tidak dialihkan ke HTTPS; tanpa HSTS sesi bisa dibuka lewat HTTP polos di jaringan yang disadap                               | IMPLEMENTED (branch keamanan, commit `9499107`)  |
| F-4    | Low            | `ingest_device_pair`                                            | Orang luar bisa memicu kunci pemasangan global (30 kode salah/10 menit) sehingga pemasangan HP baru tertunda. Tidak ada data bocor | OPEN — ACCEPTED sementara                        |
| T3-06b | Moderate (dev) | `drizzle-kit` → `esbuild 0.18.20`                               | Celah hanya di server dev esbuild yang tidak pernah dijalankan                                                                     | APPROVAL REQUIRED (hapus paket)                  |
| T3-11  | Low            | CSP                                                             | CSP penuh untuk script/style belum ada (perlu memetakan skrip inline SSR)                                                          | OPEN                                             |
| P-02   | Info           | `ingest-server.ts` `readBody`                                   | Bila `content-length` tidak dikirim, badan dibaca penuh dulu baru diukur (dibatasi platform Cloudflare)                            | ACCEPTED                                         |
| P-03   | Info           | `src/lib/lovable-error-reporting.ts`, `previewAuthStorage.ts`   | Sisa kode Lovable. Hanya aktif di domain Lovable; di workers.dev tidak melakukan apa pun                                           | ACCEPTED (file bawaan, jangan diedit)            |
| T3-09  | Info           | Android `BootReceiver`                                          | Receiver diekspor; hanya bereaksi pada siaran khusus sistem                                                                        | OPEN (tes saat uji HP fisik)                     |
| T3-13  | Info           | Halaman Pesan Masuk                                             | Waktu kirim yang diketik operator menentukan tanggal bila pesan tanpa tanggal                                                      | ACCEPTED                                         |
| F-5    | Info           | Aturan event                                                    | Event masih diterima setelah CSOF                                                                                                  | APPROVAL REQUIRED (keputusan spesifikasi)        |
| F-6    | Info           | `.env`                                                          | ID proyek Production terlihat (hanya kunci publik)                                                                                 | ACCEPTED                                         |
| P-04   | Low            | Proses kerja                                                    | Tidak ada CI: tes tidak dipaksa jalan sebelum gabung                                                                               | APPROVAL REQUIRED (GitHub Actions)               |
| P-05   | —              | Supabase Auth                                                   | 11 pengaturan login belum bisa diperiksa (lihat bagian 5)                                                                          | Requires external access                         |

Detail F-1, T3-12, T3-10 (skenario serangan, bukti, dan tes): `docs/jettflow/tahap-3-security-audit.md` bagian 3, di branch `feature/f1-security-tahap3`.

### P-01 — HTTP tanpa pengalihan ke HTTPS

- **Bukti:** `curl http://jettyflow-preview.adriansyahagil97.workers.dev/` → `307` ke `http://…/dashboard` (tetap HTTP).
- **Skenario:** pengguna mengetik alamat tanpa `https://` di Wi-Fi umum; penyadap bisa membaca atau mengubah halaman. Token login tidak ikut terkirim otomatis (disimpan di `localStorage`, bukan cookie), sehingga dampaknya terbatas pada halaman yang dimanipulasi.
- **Perbaikan:** Worker mengalihkan setiap permintaan `http:` ke `https:` (308) dan memasang HSTS. Dikerjakan di branch keamanan.
- **Verifikasi:** tes unit `security-headers.test.ts`; setelah digabung, `curl` ulang ke Preview.

### F-4 — Penilaian risiko sebenarnya

Kode pemasangan 10 karakter (32^10 kemungkinan), berlaku 10 menit, dan kunci global setelah 30 percobaan salah. Menebak kode tidak realistis. Yang bisa dilakukan penyerang hanyalah **menunda pemasangan HP baru** selama 10 menit berulang-ulang. HP yang sudah terpasang tidak terpengaruh. Rate limit Cloudflare bisa ditambahkan, tetapi itu mengubah pengaturan akun Cloudflare (perlu persetujuan).

## 4. Otorisasi per peran (diuji perilaku nyata, bukan hanya membaca policy)

Diuji di database sementara (0000–0008) dengan pengguna uji per peran — `dbtest.sql` 80/80, `dbtest_review` 23/23, `dbtest_guard_deep` 49/49:

| Aksi                                         | Admin | Koordinator | Pembuat Aktivitas | Staf | Tanpa login |
| -------------------------------------------- | :---: | :---------: | :---------------: | :--: | :---------: |
| Melihat aktivitas                            |  ✅   |     ✅      |        ✅         |  ✅  |     ❌      |
| Membuat/mengubah aktivitas dan event         |  ✅   |     ✅      |        ✅         |  ❌  |     ❌      |
| Memutuskan Review                            |  ✅   |     ✅      |        ❌         |  ❌  |     ❌      |
| Membaca audit log                            |  ✅   |     ✅      |        ❌         |  ❌  |     ❌      |
| Data master, peran, perangkat, mode HP       |  ✅   |     ❌      |        ❌         |  ❌  |     ❌      |
| Menulis langsung ke tabel bukti pesan (0008) |  ❌   |     ❌      |        ❌         |  ❌  |     ❌      |

Menu di aplikasi (`src/lib/permissions.ts`) hanya menyembunyikan tombol; **database tetap penentu** dan sudah diuji menolak peran yang tidak berhak walau tombolnya dipanggil langsung.

## 5. Supabase Authentication — daftar periksa (BELUM DIPERIKSA)

Saya tidak punya izin membaca pengaturan Auth (`auth_config_read`). Tidak ada hasil yang dikarang; pemilik perlu membuka **Supabase → Authentication** di proyek Preview (lalu Production):

1. Pendaftaran publik (Allow new users to sign up) — sebaiknya **mati** (hanya undangan).
2. Konfirmasi email — **wajib**.
3. Panjang minimal kata sandi ≥ 8 dan syarat karakter.
4. Perlindungan kata sandi bocor (HaveIBeenPwned) — nyala bila tersedia di paket.
5. Site URL = alamat Preview yang benar.
6. Redirect URLs — hanya alamat JETTYFLOW, tanpa wildcard luas.
7. Masa berlaku JWT (bawaan 3600 detik) dan refresh token rotation — nyala.
8. Rate limit email/OTP — bawaan atau lebih ketat.
9. Penyedia login lain (Google, dll.) — mati bila tidak dipakai.
10. MFA — pertimbangkan untuk akun Admin.
11. Template email reset password — tautan menuju `/reset-password` JETTYFLOW.

## 6. Alat pengembangan (CLAUDE.md, skills, MCP, hooks, skrip)

- Tidak ada `.claude/settings.json`, hooks, atau skill proyek di repository. `AGENTS.md` berisi aturan kerja (tanpa secret).
- Skrip `package.json` hanya dev/build/lint/test/format — tidak ada skrip `postinstall` yang menjalankan kode pihak ketiga.
- Kredensial Management API (baca-saja Preview) disimpan di pengaturan lingkungan sesi, **tidak di repository**; berakhir sekitar 26-12-2026.
