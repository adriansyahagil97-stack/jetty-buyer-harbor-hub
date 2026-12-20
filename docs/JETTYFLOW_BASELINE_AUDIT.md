# JETTYFLOW — Baseline Audit (Phase 0)

Tanggal pemeriksaan: 20-12-2026. Semua angka di bawah diperiksa langsung, bukan disalin dari laporan lama.

## 1. Repository dan branch

| Hal                        | Hasil pemeriksaan                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| Repository                 | `adriansyahagil97-stack/jetty-buyer-harbor-hub` (privat), bisa dibaca dan di-push dari sesi ini       |
| `main` (sumber Production) | `119b0e6` — tidak berubah sejak awal proyek Claude Code                                               |
| `dev` (sumber Preview)     | `c99d570` — Tahap 2 (uji end-to-end). `dev` 32 commit di depan `main`, `main` 0 commit di depan `dev` |
| Pekerjaan keamanan terbuka | `feature/f1-security-tahap3` = `e6278df` (133bda2 → a17eac1 → e6278df), **belum digabung ke `dev`**   |
| Working tree               | Bersih, tidak ada perubahan yang belum disimpan                                                       |
| Branch lain                | 13 branch fitur lama, semuanya sudah tergabung ke `dev`; tidak ada yang dihapus                       |
| Baseline misi ini          | **`dev` @ `c99d570`**                                                                                 |

## 2. Teknologi

- Aplikasi web: TanStack Start (React 19) + Vite + Tailwind v4 + komponen shadcn/ui, bahasa tampilan Indonesia.
- Server: Cloudflare Worker `jettyflow-preview` (nitro `cloudflare-module`), dibangun otomatis oleh Cloudflare Workers Builds dari branch `dev`.
- Database: Supabase Postgres. Aplikasi hanya memakai kunci publik (publishable) + login pengguna; semua aturan ada di RLS dan fungsi database.
- Android: aplikasi "JETTYFLOW Penerima" (Kotlin) di folder `android/`, **dibekukan** sampai uji HP fisik.
- Tes: Vitest (aplikasi), skrip SQL `docs/jettflow/db-tests/*` (database sementara PostgreSQL 16), uji E2E lokal (Worker + PostgREST).
- CI: **tidak ada** GitHub Actions. Tes hanya dijalankan oleh developer sebelum push.

## 3. Database dan status migration (Preview, diperiksa baca-saja)

| Migration | Isi                            | Preview                         | Production      |
| --------- | ------------------------------ | ------------------------------- | --------------- |
| 0000–0003 | Fondasi, peran, keamanan dasar | Ada                             | Tidak diperiksa |
| 0004      | Modul Daily Activity           | Ada (`activities`)              | Tidak diperiksa |
| 0005      | Pesan masuk + pembaca          | Ada (`incoming_messages`)       | Tidak diperiksa |
| 0006      | Keputusan Review               | Ada (`resolve_review_task`)     | Tidak diperiksa |
| 0007      | Penerima Android               | Ada (`ingest_devices`)          | Tidak diperiksa |
| 0008      | Penjaga bacaan (F-1)           | **Tidak ada** (belum disetujui) | Tidak ada       |

Isi data Preview saat diperiksa: 3 aktivitas, 16 event, 8 pesan masuk, 2 Review terbuka, 1 perangkat (status REVOKED, mode AUTO lama — tidak bisa mengirim karena dicabut).

Production (`vmiouqpxtkzzdpwumdmb`) **tidak disentuh dan tidak dibaca** sama sekali.

## 4. Halaman yang ada sekarang

| Rute                                                | Fungsi                                                 |
| --------------------------------------------------- | ------------------------------------------------------ |
| `/auth`, `/reset-password`                          | Masuk, lupa kata sandi                                 |
| `/dashboard`                                        | Sambutan + data akun (belum ada angka operasional)     |
| `/activities`, `/activities/new`, `/activities/$id` | Daftar, buat, detail aktivitas + laporan per aktivitas |
| `/intake`                                           | Pesan Masuk (tempel pesan)                             |
| `/review`                                           | Review Queue (Setujui / Ubah / Tolak)                  |
| `/master/buyers`, `/master/jetties`                 | Data master Perusahaan dan Jetty                       |
| `/devices`                                          | Perangkat Penerima (Admin)                             |
| `/share`                                            | Tujuan "Bagikan" Android (PWA)                         |
| `/api/device/*`                                     | API perangkat (pair, config, push), hanya POST         |

Menu yang belum punya halaman: Rencana Kedatangan, Pengguna, Audit Log, Pengaturan (ditandai "Segera").

## 5. Risiko dan potensi bentrok

1. **Branch keamanan belum digabung.** Ia mengubah `src/server.ts`, `src/components/device/devices-page.tsx`, `src/components/intake/intake-page.tsx`, `src/lib/intake/*`, `src/lib/activity-api.ts`, dan beberapa tes. Pekerjaan tampilan harus menghindari file-file itu sebisa mungkin, atau bentrok saat digabung.
2. **Migration 0008 hanya teruji lokal.** Preview masih tanpa penjaga F-1: operator yang login masih bisa memalsukan bacaan lewat RPC langsung sampai 0008 dijalankan.
3. **Tidak ada CI.** Tes tidak dipaksa jalan oleh GitHub; disiplin manual.
4. **Kredensial Management API** (untuk membaca Preview) berakhir sekitar 26-12-2026.
5. **Tujuh keputusan spesifikasi** dan F-5 (event setelah CSOF) masih menunggu pemilik.

## 6. Strategi branch

```
main (Production, tidak disentuh)
└── dev (Preview)  ← baseline c99d570
    ├── feature/f1-security-tahap3   keamanan + 0008 (menunggu tinjauan)
    ├── feature/improvement-program  dokumen misi ini (tanpa kode)
    └── feature/ui-foundation        fondasi tampilan baru
```

- Satu branch per aliran kerja, semuanya dari `dev @ c99d570`, dikerjakan bergantian di satu working tree (tidak ada dua pekerjaan bersamaan di folder yang sama).
- Tidak ada yang digabung ke `dev` tanpa persetujuan pemilik. `main` tidak disentuh.
- Urutan gabung yang disarankan: keamanan → tampilan → dokumen, dengan tes ulang lengkap setelah tiap gabungan.
