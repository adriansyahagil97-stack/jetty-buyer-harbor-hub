# JETTYFLOW — Preview Deployment Root Cause Investigation

| Item    | Isi                                                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Tanggal | 24-12-2026 (WITA)                                                                                                                    |
| Sifat   | Investigasi. Tidak ada perubahan kode aplikasi, database, pengaturan Cloudflare, atau deploy                                         |
| Akses   | GitHub (API, repository): ya. Dashboard/API Cloudflare: **tidak** (tidak ada kredensial; host Cloudflare diblokir jaringan sesi ini) |

## 1. Fakta

**Commit**

|                        | Commit                                                                  |
| ---------------------- | ----------------------------------------------------------------------- |
| `dev` terbaru          | `965be57` (24-12-2026 00:51 UTC)                                        |
| `main`                 | `119b0e6` (tidak berubah)                                               |
| Yang tayang di Preview | kode `87d2782` (22-12-2026), di-deploy oleh build Cloudflare `7ebc613c` |

Bukti kode yang tayang: semua 82 file JS diambil dari `https://jettyflow-preview.adriansyahagil97.workers.dev`.

- Ada `processing_outcome`, yang ditambahkan oleh a3d42d5/87d2782.
- Ada teks lama "Dihitung otomatis dari A/S".
- Tidak ada teks dari `9ba34fa` ("Dicatat sebagai", `AS_KOREKSI_KONFLIK`, `HCI_IDS_SEBELUM_AS`, "dilaporkan").

**GitHub checks**, `filter=all` (GitHub hanya menampilkan run terakhir per nama):

| Commit            | Push ke          | Run Cloudflare                                                 |
| ----------------- | ---------------- | -------------------------------------------------------------- |
| `ac66fb6` (20-12) | dev              | `fde7ffe0` **success** → `d1cb662c` failure                    |
| `87d2782` (22-12) | dev              | `7ebc613c` **success** (deploy) → `06cae002` failure           |
| `9ba34fa` (24-12) | feature lalu dev | `d6c2ba79` failure, `dc3d6bd8` failure — **tidak ada success** |
| `6d2fa21` (24-12) | dev saja         | `f749e14a` failure — **satu run saja**                         |
| `965be57` (24-12) | dev lalu feature | `19db22a8` failure, `b01f1535` failure — **tidak ada success** |

- Sampai 22-12, setiap push ke `dev` menghasilkan dua build: build production yang berhasil dan men-deploy, lalu build non-production yang gagal (16 dari 16 push).
- Sejak 24-12, push ke `dev` hanya menghasilkan **satu** build, dan build itu gagal sekitar 30 detik. Pola ini sama dengan build branch lain (`feature/*`), yang selalu gagal.
- Check run tidak memuat teks error maupun anotasi (`output.text = null`, 0 anotasi). Pesan error hanya ada di log Cloudflare.

**Kode dan konfigurasi build**

- `87d2782` → `965be57`: tidak ada perubahan pada `package.json`, `bun.lock`, `bunfig.toml`, `vite.config.ts`, `wrangler.jsonc`. Yang berubah hanya `src/`, `docs/` dan `android/`.
- Clone bersih `dev` @ `965be57` di sesi ini:
  - `bun install --frozen-lockfile` berhasil (Bun 1.4.4), dan `bun run build` berhasil.
  - `.output/server/wrangler.json`: name `jettyflow-preview`, `workers_dev` dan `preview_urls` aktif, compatibility date = tanggal build. Nilainya sama seperti build-build yang dulu berhasil.
  - `npx wrangler deploy --dry-run` (perintah production) dan `npx wrangler versions upload --dry-run` (perintah non-production bawaan) sama-sama berhasil (wrangler 4.177.0).

**Kecocokan aplikasi lama dengan database Preview (0013)**

- Snapshot sebelum/sesudah 0013 di Preview:
  - tidak ada fungsi yang dihapus atau berubah parameter;
  - ada 7 fungsi internal baru dan 1 kolom baru (`activity_events.source_occurred_at`);
  - tidak ada kolom yang dihapus.
- Aplikasi `87d2782` memanggil RPC dengan parameter yang sama dan tidak membaca kolom baru, jadi **kompatibel**.
- Bedanya hanya tampilan: formulir lama belum menampilkan waktu yang dibulatkan, dan penolakan kronologi muncul sebagai pesan umum.

## 2. Kesimpulan

| Pernyataan                                                                                                                                                                                                                                                                                                                | Kepastian                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Kode terbaru belum tayang karena **tidak ada build production yang berhasil** untuk commit `dev` sejak 22-12                                                                                                                                                                                                              | **Pasti** (data check run + isi Preview)                                                                                   |
| Penyebabnya bukan kode, dependensi, atau konfigurasi build di repository                                                                                                                                                                                                                                                  | **Tinggi**: tidak ada file build yang berubah; install, build dan dry-run kedua perintah deploy berhasil dari clone bersih |
| Pengaturan Cloudflare berubah antara 22-12 08:47 dan 24-12 00:36 UTC: `dev` tidak lagi mendapat build production. Build `dev` sekarang berperilaku seperti build non-production (satu run, gagal ~30 detik, sama seperti `feature/*`). Kemungkinan terkuat: _Production branch_ Worker kini bukan `dev` (misalnya `main`) | **Sedang–tinggi**: cocok dengan semua data, tetapi pengaturannya tidak dapat dilihat                                       |
| Kemungkinan lain: `dev` dikeluarkan dari build non-production, dan build production sendiri kini gagal di sisi Cloudflare (izin token, kuota, perubahan perintah)                                                                                                                                                         | **Rendah–sedang**: durasi dan polanya identik dengan build non-production                                                  |
| Pesan error sebenarnya                                                                                                                                                                                                                                                                                                    | **Belum terverifikasi**: hanya ada di log Cloudflare                                                                       |

Catatan: pesan tugas ini menyebut "Production branch: `main`". Bila pengaturan Cloudflare juga memakai `main`, push ke `dev` tidak pernah lagi mengganti link utama. Link utama baru berubah saat `main` di-push, padahal `main` adalah kode produksi dan tidak boleh di-push tanpa persetujuan.

## 3. Yang perlu dilihat pemilik di Cloudflare (bisa dari HP)

Workers & Pages → `jettyflow-preview`:

1. **Settings → Build → Branch control**: nilai _Production branch_, status _Builds for non-production branches_, dan daftar branch yang diikutkan atau dikecualikan.
2. **Settings → Build**: _Build command_, _Deploy command_, _Non-production branch deploy command_.
3. **Deployments → Builds**: buka build `19db22a8` (push `dev` 965be57) dan kirim baris log terakhirnya, yang berwarna merah.

## 4. Pilihan perbaikan (perlu persetujuan; tidak dijalankan)

- **A. Production branch kembali `dev`.** Ini sesuai alur kerja yang disepakati (README, AGENTS.md: Preview dibangun dari `dev`). Sesudah itu, lakukan _Retry build_ untuk `965be57` atau push `dev` berikutnya, lalu saya verifikasi isi Preview. Tidak ada perubahan kode.
- **B. Bila production build memang gagal:** perbaiki sesuai pesan error di log (misalnya izin API token build).
- **C. Jangan** men-deploy dengan push ke `main` hanya untuk memperbarui Preview.
