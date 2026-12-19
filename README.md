# JETTYFLOW (Jetty Buyer Harbor Hub)

Aplikasi pencatatan operasional jetty: data master (perusahaan, jetty), aktivitas harian barge,
nomor berthing, dan Daily Activity Report. Semua waktu dalam WITA (Berau).

Aturan kerja lengkap ada di [`AGENTS.md`](AGENTS.md). Rencana tahapan ada di [`roadmap.md`](roadmap.md).

## Teknologi

- TanStack Start (React 19, SSR), Vite, Tailwind CSS, shadcn/ui
- Supabase (backend produksi di Lovable Cloud) untuk database, login dan aturan akses
- Build untuk Cloudflare Workers (nitro, preset `cloudflare-module`)
- Vitest untuk pengujian, Bun sebagai package manager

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

Worker preview bernama `jettyflow-preview` (lihat `wrangler.jsonc`). Pengaturan di Cloudflare
(Workers & Pages → Create → Import a repository):

| Pengaturan                                   | Nilai                                                    |
| -------------------------------------------- | -------------------------------------------------------- |
| Repository                                   | `adriansyahagil97-stack/jetty-buyer-harbor-hub`          |
| Nama Worker                                  | `jettyflow-preview` (harus sama dengan `wrangler.jsonc`) |
| Production branch (untuk Worker preview ini) | `dev`                                                    |
| Build command                                | `bun run build`                                          |
| Deploy command                               | `npx wrangler deploy`                                    |
| Non-production branch deploy command         | `npx wrangler versions upload`                           |
| Builds for non-production branches           | aktif                                                    |

Variabel Supabase:

| Nama                            | Di mana             | Keterangan                  |
| ------------------------------- | ------------------- | --------------------------- |
| `VITE_SUPABASE_URL`             | Build variables     | dibaca saat build           |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Build variables     | dibaca saat build           |
| `VITE_SUPABASE_PROJECT_ID`      | Build variables     | dibaca saat build           |
| `SUPABASE_URL`                  | Variables (runtime) | dibaca server saat berjalan |
| `SUPABASE_PUBLISHABLE_KEY`      | Variables (runtime) | dibaca server saat berjalan |

**Penting:** tanpa variabel di atas, build memakai `.env` sehingga Preview terhubung ke database
**produksi**. Isi variabel dengan project Supabase khusus Preview agar data produksi tidak berubah.
Tanpa migration 0004, halaman Aktivitas tidak bisa memuat data.

Link Preview:

- Branch `dev`: `https://jettyflow-preview.<subdomain-akun>.workers.dev`
- Branch lain: `https://<nama-branch>-jettyflow-preview.<subdomain-akun>.workers.dev`

## Riwayat

Proyek ini awalnya dibuat dengan Lovable (template TanStack Start). Pengembangan sekarang dilakukan dengan
Claude Code dan GitHub.
