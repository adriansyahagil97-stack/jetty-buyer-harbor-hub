# JETTYFLOW — Identifikasi Database Production (Read-Only)

Tanggal pemeriksaan: 21-12-2026 (WITA, BERAU)
Pemeriksa: Claude Code
Pemicu: pemilik hanya menemukan **satu** project di akun Supabase miliknya, yaitu Preview `zlwlfngsjnwqhcwslggn`.

> Tidak ada nilai API key, password, token, connection string, atau secret di dokumen ini.
> Project reference dan host ditulis terpotong (contoh `vmiouq…`, `c--b09….lovable.cloud`).
> Kunci yang dibandingkan hanya diuji "sama / tidak sama" tanpa dicetak.

---

## 1. Jawaban singkat

| Pertanyaan                                             | Jawaban                                                                                                                                                                                                                                                                                       | Tingkat kepastian                                               |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1. Dari mana database Production berasal?              | Dibuat oleh **Lovable** saat "Enable Lovable Cloud" pada 17-12-2026. Commit `f12a441` oleh `gpt-engineer-app[bot]` berjudul "Enabled backend and loaded JETTYFLOW". Schema-nya dari `drizzle/migrations/0000–0003`.                                                                           | VERIFIED (bukti repository)                                     |
| 2. Supabase terpisah, Lovable Cloud, atau lain?        | **Lovable Cloud.** Ini database Supabase/PostgreSQL yang dikelola Lovable di bawah akun Lovable, **bukan** di akun Supabase Anda. Karena itu project tersebut tidak muncul di dashboard Supabase Anda.                                                                                        | VERIFIED (sangat kuat, bukti tidak langsung)                    |
| 3. Dari mana aplikasi Production mendapat konfigurasi? | Dari `.env` yang di-commit oleh bot Lovable (nilai `VITE_*` yang ditanam saat build) dan variabel runtime yang diisi Lovable (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `LOVABLE_*`). Migration Production memakai `LOVABLE_DB_MIGRATION_URL` (`drizzle.config.ts`), yang dikelola Lovable. | VERIFIED (kode) / NOT VERIFIED (isi variabel Lovable)           |
| 4. Preview dan Production benar-benar berbeda?         | **Ya, berbeda.** Bundle Preview yang tayang memakai host `zlwlfngsjnwqhcwslggn.supabase.co` dan kunci publik yang **berbeda** dari kunci Production di `.env`. Ada satu sisa nilai Production yang ikut terbawa (lihat 4.3).                                                                  | VERIFIED untuk Preview; Production tidak dapat dilihat langsung |
| 5. Apakah ref Production `vmiouq…` masih valid?        | **Tidak dapat dipastikan.** Ref ini masih tercatat di `main` dan `dev`, dan tidak pernah diganti sejak 17-12. Tidak ada akses ke Lovable, DNS tidak dapat dipakai dari lingkungan ini, dan host Production diblokir jaringan.                                                                 | NOT VERIFIED / BLOCKED BY ACCESS                                |

---

## 2. Bukti — asal-usul Production (Lovable Cloud)

| No  | Bukti                                                                                                                                                                                                                                                                                                                             | Lokasi                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| B1  | `.env` hanya diubah oleh **satu** commit: `f12a441`, 17-12-2026, penulis `gpt-engineer-app[bot]` (bot Lovable), pesan "Enabled backend and loaded JETTYFLOW"                                                                                                                                                                      | `git log --all -- .env`                                                                                 |
| B2  | `SUPABASE_URL` / `VITE_SUPABASE_URL` menunjuk ke host `https://c--b09….lovable.cloud`. Host ini milik **domain Lovable**, bukan `*.supabase.co`, dan tidak mengandung project ref                                                                                                                                                 | `.env` baris 3 dan 6                                                                                    |
| B3  | `SUPABASE_PROJECT_ID` / `VITE_SUPABASE_PROJECT_ID` = `vmiouq…` (20 huruf, format ref Supabase)                                                                                                                                                                                                                                    | `.env` baris 1 dan 4                                                                                    |
| B4  | `supabase/config.toml` berisi `project_id = "vmiouq…"`                                                                                                                                                                                                                                                                            | `supabase/config.toml` (ter-track)                                                                      |
| B5  | Rencana Lovable: "Enable Lovable Cloud for this project", "Old backend: Tied to the previous project … Not copied; a fresh Lovable Cloud backend is created here"                                                                                                                                                                 | `.lovable/plan/jettyflow-bring-the-existing-project-in-then-phase-03a-buyer-2026-12-17.md` baris 24, 28 |
| B6  | Catatan migrasi Lovable: "this backend has 0 users; owner signs up first (becomes Administrator)"; "secrets: new backend values generated, old ones not copied"; "live save and access rules unverified until owner signs in"                                                                                                     | `.lovable/migrate-external-project/ledger.json`                                                         |
| B7  | Migration Production dijalankan Lovable lewat `LOVABLE_DB_MIGRATION_URL`                                                                                                                                                                                                                                                          | `drizzle.config.ts` baris 8                                                                             |
| B8  | Kode klien buatan Lovable: pesan "Connect Supabase in Lovable Cloud", `LOVABLE_CRON_SECRET`, dan penyimpanan login khusus editor Lovable (`lovable-preview-auth:*`)                                                                                                                                                               | `src/integrations/supabase/client.ts:60`, `cron-auth.ts:5-6`, `previewAuthStorage.ts:10`                |
| B9  | `AGENTS.md`: "Lovable manages them [secrets]", "Ask Lovable to change the schema"                                                                                                                                                                                                                                                 | `AGENTS.md` blok `LOVABLE:BEGIN … END`                                                                  |
| B10 | `README.md` menunjuk ke project editor Lovable `be7d320e-…`                                                                                                                                                                                                                                                                       | `README.md` baris 9 (`main`)                                                                            |
| B11 | Pemilik hanya melihat project Preview di akun Supabase-nya. Ini cocok dengan Lovable Cloud, yang project Supabase-nya berada di organisasi milik Lovable                                                                                                                                                                          | Keterangan pemilik                                                                                      |
| B12 | Seluruh riwayat Git (semua branch) hanya berisi **satu** ref backend (`vmiouq…`) dan **satu** host Lovable (`c--b09…`). Ref Preview `zlwlfngsjnwqhcwslggn` **tidak pernah** ada di repository, karena dipasang sebagai variabel build di Cloudflare. Backend lama dari proyek Lovable sebelumnya juga tidak pernah masuk Git (B5) | `git log --all -p` (pencarian pola, nilai disamarkan)                                                   |

**Kesimpulan bagian 2:**

- Production = backend **Lovable Cloud** yang dibuat 17-12-2026.
- Ref Supabase-nya `vmiouq…`, diakses melalui host Lovable `c--b09….lovable.cloud`.
- Project ini dimiliki dan dikelola oleh Lovable, sehingga hanya dapat dilihat melalui **editor Lovable**, bukan dashboard Supabase Anda.

---

## 3. Bukti — dari mana aplikasi Production mendapatkan konfigurasi

```mermaid
flowchart LR
  subgraph Lovable["Lovable (akses pemilik lewat editor Lovable)"]
    LC[(Lovable Cloud DB<br/>ref vmiouq…)]
    LV[Variabel & secret Lovable<br/>SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,<br/>LOVABLE_DB_MIGRATION_URL, LOVABLE_CRON_SECRET]
    LH[Hosting aplikasi Lovable<br/>dibangun dari branch main]
  end
  ENV[".env di Git (main/dev)<br/>ditulis bot Lovable"]
  ENV -->|VITE_* saat build| LH
  LV -->|runtime / migration| LH
  LH --> LC

  subgraph CF["Cloudflare (akun pemilik)"]
    CB[Variabel build Cloudflare<br/>VITE_SUPABASE_URL + KEY Preview]
    W[Worker jettyflow-preview<br/>dibangun dari branch dev]
  end
  PDB[(Supabase Preview<br/>zlwlfngsjnwqhcwslggn<br/>akun Supabase pemilik)]
  CB -->|menimpa .env| W
  ENV -.->|nilai yang TIDAK di-set Cloudflare<br/>tetap diambil dari .env| W
  W --> PDB
```

| Jalur                   | Sumber konfigurasi                                                                                                                               | Status                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Production (`main`)     | `.env` (ter-commit) untuk `VITE_*` di browser; variabel runtime Lovable untuk server (`process.env`); `LOVABLE_DB_MIGRATION_URL` untuk migration | Kode VERIFIED. Isi variabel di Lovable dan alamat situs Production NOT VERIFIED (tidak ada akses) |
| Preview (`dev`)         | Variabel build Cloudflare menimpa `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`; variabel lain tetap dari `.env`                       | VERIFIED dari bundle yang tayang                                                                  |
| Alamat situs Production | Tidak ada URL `*.lovable.app` atau domain Production di repository                                                                               | NOT VERIFIED (apakah Production pernah di-publish tidak diketahui)                                |

`.env` di `main` dan `dev` **identik** (sidik SHA-256 sama, `72078cb3bad1…`).

---

## 4. Bukti — Preview dan Production memakai database berbeda

### 4.1 Pemeriksaan bundle Preview yang sedang tayang (21-12, 19 file JS)

| Pemeriksaan                                                      | Hasil                                       |
| ---------------------------------------------------------------- | ------------------------------------------- |
| Host Supabase di bundle                                          | hanya `zlwlfngsjnwqhcwslggn.supabase.co`    |
| Host `lovable.cloud` di bundle                                   | **0**                                       |
| Kunci publik di bundle sama dengan kunci di `.env` (Production)? | **Tidak sama** (dibandingkan tanpa dicetak) |
| `VITE_SUPABASE_PROJECT_ID` di bundle                             | `vmiouq…` (**nilai Production**, lihat 4.3) |

### 4.2 Bukti pendukung

- Project Preview ada di akun Supabase pemilik. Production ada di Lovable. Keduanya berbeda pemilik **dan** berbeda ref.
- Semua pekerjaan Preview (migration 0004–0008, data `[UJI]`, 1 Admin) tercatat di Preview `zlwlfngsjnwqhcwslggn`.
- Kredensial Management API sesi ini ditolak membaca daftar project (403 `projects_read`). Tidak ada percobaan menyentuh Production.

### 4.3 Temuan: nilai Production ikut terbawa ke build Preview (Low; memperkuat SH-03)

- Cloudflare hanya mengisi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`.
- `VITE_SUPABASE_PROJECT_ID` tidak diisi, sehingga Vite mengambilnya dari `.env`: **ref Production** ikut tertanam di bundle Preview (file `account-*.js`).
- Dampak saat ini: **tidak ada**. Variabel ini tidak dipakai oleh kode aplikasi (`grep` di `src/` = 0 pemakaian), dan ref project bukan secret.
- Arti pentingnya: ini **bukti langsung** dari mekanisme SH-03. Setiap nilai yang tidak di-set di Cloudflare otomatis diambil dari `.env` yang menunjuk Production. Jika variabel URL dan KEY di Cloudflare hilang, Preview akan tersambung ke Production tanpa peringatan.

---

## 5. Apakah ref Production `vmiouq…` masih valid?

| Cara pemeriksaan                   | Hasil                                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Riwayat Git                        | Ref tidak pernah berubah sejak `f12a441` (17-12). Masih tercatat di `main` (`119b0e6`) dan `dev` (`ac66fb6`) |
| Dashboard Supabase pemilik         | Tidak muncul. Ini **wajar** untuk Lovable Cloud dan **bukan** tanda ref tidak valid                          |
| DNS                                | Tidak dapat dipakai: lingkungan ini tidak menjawab DNS untuk host mana pun, termasuk host Preview            |
| Permintaan HTTP ke host Production | Tidak dilakukan: diblokir jaringan dan dilarang menyentuh Production                                         |
| Management API                     | 403 `projects_read`                                                                                          |

**Status: NOT VERIFIED.** Kemungkinan besar ref ini masih ref backend Lovable Cloud yang aktif, karena tidak ada commit Lovable yang menggantinya. Ini belum terbukti. Lovable bisa saja sudah menghapus atau mengganti backend tanpa commit, misalnya bila Lovable Cloud dimatikan.

---

## 6. Dampak terhadap laporan sebelumnya

- **SA-05 / SH-03:** tetap berlaku. Sekarang ada bukti langsung (4.3).
- **SH-01 (Admin pertama):** menurut catatan Lovable (B6), backend Production dibuat **dengan 0 pengguna**, dan Admin pertama adalah orang pertama yang mendaftar dengan alamat email pemilik yang ditetapkan dan mengonfirmasinya. Apakah pemilik pernah mendaftar di Production, dan apakah "Confirm email" aktif di Lovable Cloud, **tidak diketahui**. Pemeriksaannya harus dilakukan di **editor Lovable**, bukan di dashboard Supabase.
- **SH-04:** jalur migration Production = `drizzle/migrations/` melalui Lovable (`LOVABLE_DB_MIGRATION_URL`). Migration 0004–0008 belum pernah masuk jalur itu.

---

## 7. Yang perlu diperiksa pemilik (di editor Lovable, bukan dashboard Supabase)

Buka project Lovable JETTYFLOW (tautan editor ada di `README.md` cabang `main`), lalu bagian **Cloud**. Catat **tanpa menyalin kunci apa pun**:

1. Apakah Lovable Cloud masih aktif untuk project ini.
2. Daftar pengguna: apakah akun Anda ada, dan apakah ada akun lain yang tidak Anda kenal.
3. Tabel `user_roles`: siapa yang memiliki role `admin`.
4. Pengaturan Auth: pendaftaran publik dan "Confirm email".
5. Apakah aplikasi Production pernah di-**Publish**, dan apa alamatnya.

Nama menu bisa berbeda tergantung versi Lovable. Bila menunya tidak ditemukan, cukup laporkan apa yang terlihat.

---

## 8. Konfirmasi

- Tidak ada file proyek yang diubah. Satu-satunya file baru adalah dokumen ini (belum di-track).
- Tidak ada perubahan database, environment variable, atau konfigurasi Supabase, Cloudflare, maupun Lovable.
- Tidak ada migration, deploy, commit, push, atau merge.
- Production tidak dihubungi. Preview hanya dibaca: halaman dan file JS publik.
- Tidak ada nilai secret yang dicetak.
