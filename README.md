# JETTYFLOW (Jetty Buyer Harbor Hub)

Aplikasi pencatatan operasional jetty: data master (perusahaan, jetty), aktivitas harian barge,
nomor berthing, dan Daily Activity Report. Semua waktu dalam WITA (Berau).

Aturan kerja lengkap ada di [`AGENTS.md`](AGENTS.md). Rencana tahapan ada di [`roadmap.md`](roadmap.md).

## Teknologi

- TanStack Start (React 19, SSR), Vite, Tailwind CSS, shadcn/ui
- Supabase (backend produksi di Lovable Cloud) untuk database, login dan aturan akses
- Build untuk Cloudflare Workers (nitro, preset `cloudflare-module`)
- Vitest untuk pengujian, Bun sebagai package manager
- `android/`: aplikasi Android JETTYFLOW Penerima (Kotlin, Tahap 0 uji). Lihat `docs/jettflow/android-penerima.md`

## Alur kerja

| Branch           | Fungsi                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------- |
| `main`           | Kode produksi. Tidak ada push langsung; hanya lewat pull request yang disetujui pemilik. |
| `dev`            | Kumpulan fitur yang sudah diuji. Dideploy otomatis ke Preview Cloudflare.                |
| `feature/<nama>` | Satu fitur. Setelah lulus pengujian digabung ke `dev`.                                   |

Setiap fitur: kerjakan di `feature/<nama>` → jalankan pemeriksaan → commit → push → gabung ke `dev` → push `dev`
→ cek hasilnya di link Preview.

## Perintah

```sh
bun install          # pasang dependensi
bun run dev          # jalankan lokal
bun run test         # unit test
npx tsc --noEmit     # cek TypeScript
npx eslint <file>    # lint file yang diubah
bun run build        # build Cloudflare Worker ke .output/
```

Pengujian database (PostgreSQL lokal sementara, tidak pernah ke produksi): lihat
[`docs/jettflow/db-tests/README.md`](docs/jettflow/db-tests/README.md).

## Database

- Riwayat migration yang sudah diterapkan: `drizzle/migrations/` (jangan diubah).
- Usulan perubahan yang belum diterapkan: `docs/jettflow/proposed-migrations/`. Diterapkan ke produksi
  hanya dengan persetujuan pemilik.
- `.env` berisi URL dan publishable key Supabase **produksi** (nilai publik, bukan rahasia).

## Preview di Cloudflare

Link Preview (bisa dibuka di HP):

- Branch `dev`: **https://jettyflow-preview.adriansyahagil97.workers.dev**
- Branch lain: `https://<nama-branch>-jettyflow-preview.adriansyahagil97.workers.dev`

Worker `jettyflow-preview` (lihat `wrangler.jsonc`) dibangun otomatis oleh Cloudflare Workers Builds
setiap ada push ke GitHub. Pengaturannya:

| Pengaturan                   | Nilai                                                    |
| ---------------------------- | -------------------------------------------------------- |
| Repository                   | `adriansyahagil97-stack/jetty-buyer-harbor-hub`          |
| Nama Worker                  | `jettyflow-preview` (harus sama dengan `wrangler.jsonc`) |
| Production branch            | `dev` (Settings → Build → Branch control)                |
| Build command                | `bun run build`                                          |
| Deploy command               | `npx wrangler deploy`                                    |
| Preview command              | `npx wrangler versions upload`                           |
| Preview builds (branch lain) | aktif                                                    |
| Build variables              | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`     |

Catatan (24-12-2026): **Deploy command** wajib `npx wrangler deploy`. Dengan `npx wrangler preview` build
`dev` gagal di langkah terakhir (`missing a previews block`) dan link Preview tidak berubah. **Preview command**
wajib `npx wrangler versions upload`, bukan `deploy`: branch lain hanya mengunggah versi uji dan tidak
menimpa Preview `dev`. **Retry build** di Cloudflare memakai pengaturan saat build itu pertama dibuat; setelah
pengaturan diubah, perlu push baru ke `dev`.

Kedua build variable berisi URL dan publishable key project Supabase **khusus Preview**
(`zlwlfngsjnwqhcwslggn`). Nilai ini menggantikan `.env` saat build; tanpa keduanya, Preview akan
terhubung ke database **produksi**. Tidak ada variabel runtime yang dibutuhkan. Aplikasi memakai
Supabase dari browser, dan alamat penerima HP (`/api/device/*`) memakai URL dan publishable key build
yang sama. Kunci rahasia tidak pernah dipakai.

Database Preview (`zlwlfngsjnwqhcwslggn`, terpisah dari produksi):

- Migration `0000`–`0003` dan usulan `0004` sudah diterapkan (19-12-2026). `0004b` tidak dipakai karena
  belum ada data perusahaan.
- Auth → URL Configuration: Site URL = link Preview `dev`, Redirect URLs = link Preview `dev` dan
  `https://*-jettyflow-preview.adriansyahagil97.workers.dev/**`.
- Administrator pertama = email pemilik (aturan dari migration `0002`).
- Usulan `0005` (penerimaan pesan) diterapkan 19-12-2026. Pembaca AI mati (`app_settings.ai_reader`).
  Data uji `[UJI]` / `UJI BG 02` dari uji ujung-ke-ujung ada di sini. Lihat `docs/jettflow/message-intake.md`.
- Usulan `0006` (keputusan Review Queue) diterapkan 19-12-2026.
- Usulan `0007` (HP penerima, Tahap 0 uji) diterapkan 19-12-2026. Halaman **Perangkat Penerima** hanya
  menerima grup `[UJI]`. Lihat `docs/jettflow/android-penerima.md`.

## Riwayat

Proyek ini awalnya dibuat dengan Lovable (template TanStack Start). Pengembangan sekarang dilakukan dengan
Claude Code dan GitHub.
