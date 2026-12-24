# JETTYFLOW — WhatsApp Phase 3A: penguatan identitas grup (T1) dan APK uji lokal

Tanggal: 23-12-2026 (WITA). Branch lokal: `feature/whatsapp-intake-phase1` (dari `dev` @ `87d2782`). **Belum ada commit,
push, merge, atau deploy.** Migration **tidak** diterapkan ke Preview maupun Production, hanya ke database uji lokal yang
dibuang setelah tes. **Belum diuji di HP fisik.**

> Laporan acuan yang disebut di tugas, `docs/WHATSAPP_MAIN_PHONE_COMPATIBILITY.md`, tidak ada. Laporan Phase 2 yang
> berisi T1 ada di `docs/jettflow/whatsapp-phase2-main-phone-audit.md`.

## 1. Perbaikan T1

**Masalah:** setelah ID grup terkunci, notifikasi tanpa ID chat masih diterima hanya berdasarkan nama grup, baik di HP
maupun di server (`0007`: `g.group_key is null or v_key is null or g.group_key = v_key`). Tes database membuktikannya pada
skema 0000–0010: pesan tanpa ID untuk grup yang diizinkan tersimpan. Bahkan pesan berID pribadi `…@c.us` bisa tersimpan
di grup yang ID-nya belum terkunci (bagian 4, "sebelum 0011").

**Aturan baru (HP dan server sama):**

| Kondisi pesan                                                                                        | HP (`NotificationFilter`)                                 | Server (`ingest_device_push`, 0011)         |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------- |
| ID grup `angka@g.us` sah, nama terdaftar, ID cocok atau belum terkunci                               | dikirim                                                   | disimpan; ID pertama dikunci                |
| **Tanpa ID** (atau ID bukan bentuk WhatsApp)                                                         | tidak dikirim, dilaporkan `GROUP_ID_MISSING` (tanpa isi)  | `REJECTED_GROUP_ID_MISSING`, tidak disimpan |
| ID orang (`@s.whatsapp.net`, `@lid`, `@c.us`)                                                        | tidak dikirim (chat pribadi)                              | `REJECTED_NOT_GROUP`                        |
| ID siaran, Status, saluran (`@broadcast`, `status@broadcast`, `@newsletter`), tiruan (`…@g.us.evil`) | tidak dikirim                                             | `REJECTED_NOT_GROUP`                        |
| Nama sama, ID lain                                                                                   | tidak dikirim                                             | `REJECTED_GROUP`                            |
| Grup belum terdaftar                                                                                 | tidak dikirim, judul tidak disimpan                       | `REJECTED_GROUP`, judul tidak disimpan      |
| **Grup berganti nama** (ID terkunci, nama baru), atau ID grup A dipakai dengan nama grup B           | ditahan, dilaporkan `GROUP_RENAMED` dengan nama terdaftar | `REJECTED_GROUP_RENAMED`, tidak disimpan    |

- ID yang hilang **tidak pernah ditebak**, dan nama grup tidak pernah menggantikan ID. Isi pesan yang ditolak tidak
  dibaca di HP dan tidak disimpan di server.
- Untuk grup yang berganti nama, Admin menghapus grup lama di halaman Perangkat lalu mendaftarkan nama barunya. ID
  dikunci lagi pada pesan pertama.
- Penguncian ID pertama hanya terjadi bila grup belum terkunci (`… and group_key is null`). Dua grup yang mengirim
  bersamaan tidak bisa sama-sama mengunci.
- Phase 2 (sudah ada, tetap): salinan WA Business di profil Android lain diabaikan; WhatsApp Messenger tidak dibaca.

**Mengapa ID wajib juga untuk grup yang belum terkunci:** tanpa ID, grup tidak dapat diverifikasi, dan tujuan Phase 3A
adalah "pesan dari grup yang tidak dapat diverifikasi tidak diteruskan". Grup baru dikunci oleh pesan pertama yang
membawa ID sah.

## 2. File yang berubah

**Phase 3A:**

| File                                                                     | Perubahan                                                                               |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `android/.../NotificationFilter.kt`                                      | ID grup wajib; deteksi ganti nama; alasan `GROUP_ID_MISSING`, `GROUP_RENAMED`           |
| `android/.../ListenerService.kt`                                         | Penghitung baru; laporan celah tanpa isi, paling sering tiap 10 menit                   |
| `android/.../Prefs.kt`                                                   | Waktu laporan terakhir per alasan                                                       |
| `android/.../Sync.kt`                                                    | 3 penghitung baru di status; `REJECTED_GROUP_RENAMED` memicu ambil ulang daftar grup    |
| `android/.../MainActivity.kt`                                            | Layar menampilkan "tanpa ID grup" dan "grup berganti nama"                              |
| `android/app/build.gradle.kts`                                           | Versi `0.2.0-uji` (versionCode 2)                                                       |
| `android/.../NotificationFilterTest.kt`                                  | 8 tes T1 baru. Data uji bawaan sekarang membawa ID grup, sesuai aturan baru             |
| `docs/jettflow/proposed-migrations/0011_group_identity.sql` (baru)       | Migration                                                                               |
| `docs/jettflow/proposed-migrations/0011_group_identity_down.sql` (baru)  | Rollback                                                                                |
| `docs/jettflow/db-tests/dbtest_group_identity.sql` (baru)                | 14 tes database                                                                         |
| `docs/jettflow/db-tests/dbtest_device.sql`                               | Data uji: setiap pesan membawa ID grup per judul (ekspektasi tes tidak diubah)          |
| `docs/jettflow/db-tests/stage2_e2e.ts`                                   | Data uji membawa ID grup; tes T1 baru lewat Worker (berjalan hanya bila 0011 terpasang) |
| `src/lib/device/device-api.ts`, `src/components/device/devices-page.tsx` | Label untuk dua alasan celah baru dan penghitung penolakan baru di halaman Perangkat    |
| `src/test/devices-page.test.tsx`                                         | Tes label                                                                               |

**Dari Phase 1–2 (belum di-commit, masih di folder kerja):** label "Bukan laporan operasional"
(`src/lib/intake/display.ts`, `intake-page.tsx` beserta tesnya), pengaman profil lain dan ID non-grup di Android, dan
`docs/jettflow/whatsapp-automation-phase1.md` serta `whatsapp-phase2-main-phone-audit.md`.

## 3. Migration dan rollback

**Migration dibutuhkan**, karena server menerima pesan tanpa ID. Memperbaiki hanya di HP tidak cukup: server harus menolak
sendiri, karena setiap pengirim bertanda tangan sah bisa mengirim tanpa ID.

- `0011_group_identity.sql`: hanya `create or replace function public.ingest_device_push(...)`. Tidak ada perubahan
  tabel, data, kebijakan RLS, atau grant. Grant fungsi tetap sama (diperiksa: anon, authenticated, postgres,
  service_role = EXECUTE, sebelum dan sesudah). Aman dijalankan berulang (diuji 2 kali).
- Bentuk catatan penolakan lama tetap: penghitung baru `group_id_missing` dan `renamed` hanya ditulis bila tidak nol.
- `0011_group_identity_down.sql`: mengembalikan fungsi 0007 **persis**. Hash fungsi setelah rollback
  `1b32f01b9623a51d92494cf062f37367` sama dengan database 0000–0010 lokal, **dan sama dengan fungsi yang sekarang ada di
  Preview** (dibaca dengan transaksi read-only; tidak ada yang diubah). Rollback diuji 2 kali, lalu 0011 dipasang lagi
  dengan hash `868b13786c2ef1e4000c8b1a283551b0`.
- **Kompatibilitas:** APK baru tetap bekerja dengan server Preview yang belum memakai 0011, karena APK hanya mengirim
  pesan ber-ID dan server lama menerimanya. Dua alasan celah baru tercatat sebagai "Lainnya" di server lama.

## 4. Bukti pengujian (23-12-2026, PostgreSQL 17 lokal)

| Pengujian                                                              | Hasil                                                                            |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Android unit test (`testDebugUnitTest`)                                | **34/34** (NotificationFilterTest 25, ProtocolTest 3, PushItemsTest 6)           |
| Android lint release                                                   | **No issues found**                                                              |
| `dbtest_group_identity.sql` pada 0000–**0011**                         | **14/14**                                                                        |
| `dbtest_group_identity.sql` pada 0000–0010 (sebelum perbaikan)         | 6/14. Gagal tepat di kasus T1: tanpa ID tersimpan, ID pribadi/siaran, ganti nama |
| `dbtest_device.sql` pada 0000–0011                                     | **55/55** (tidak ada regresi)                                                    |
| `dbtest_device.sql` pada 0000–0010                                     | **55/55**                                                                        |
| Rollback 0011 → hash fungsi sama dengan 0010 dan Preview; pasang ulang | lulus                                                                            |
| E2E Worker lokal `stage2_e2e.ts` pada 0000–0011                        | **141/141** (termasuk tes T1 baru lewat Worker)                                  |
| E2E Worker lokal pada 0000–0010                                        | **140/140**                                                                      |
| Vitest                                                                 | **354/354** (25 file)                                                            |
| TypeScript, ESLint, Prettier, `bun run build`                          | bersih / berhasil                                                                |

Pemetaan 8 tes wajib:

| #   | Kasus                    | Android                                                 | Database               |
| --- | ------------------------ | ------------------------------------------------------- | ---------------------- |
| 1   | ID valid dan cocok       | `t1ValidPinnedIdIsCaptured`                             | 1, 1b                  |
| 2   | ID tidak tersedia        | `t2MissingIdIsNotSentAndNotGuessedEvenForAnAllowedName` | 2 (terkunci dan belum) |
| 3   | ID berbeda               | `t3DifferentIdForAPinnedGroupIsRefused`                 | 3                      |
| 4   | Nama sama, ID berbeda    | `t4SameNameDifferentIdIsRefusedOnceTheIdIsPinned`       | 4                      |
| 5   | ID pribadi               | `t5PersonIdsAreNeverGroupIds`                           | 5                      |
| 6   | ID siaran/Status/saluran | `t6BroadcastStatusAndChannelIdsAreNeverGroupIds`        | 6                      |
| 7   | Grup belum terdaftar     | `t7GroupNotRegisteredIsRefusedEvenWithAValidId`         | 7                      |
| 8   | Grup berganti nama       | `t8RenamedGroupIsHeldUntilRegisteredAgain`              | 8, 8b, 8c              |

## 5. Lokasi APK

`/tmp/claude-0/s/241717331604/scratchpad/apk/JETTYFLOW-Penerima-UJI-0.2.0.apk` (2.141.772 byte). Salinan build:
`android/app/build/outputs/apk/release/app-release.apk` (tidak di-commit). APK lama `0.1.0-uji` tetap disimpan.

## 6. Hash dan tanda tangan

| Hal                      | Nilai                                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| SHA-256 APK              | `a644eedc65b4ca94a5a1ba27035d805b535b4882f5221b1cc5f9e4def3f7bc99`                                                                                    |
| Build type               | `release`, tidak debuggable, minify mati                                                                                                              |
| Tanda tangan             | APK Signature Scheme v2, 1 penanda tangan, `CN=JETTYFLOW Penerima UJI` (kunci uji lokal Tahap 0)                                                      |
| SHA-256 sertifikat       | `3179624a346d5a68e78c09e9dd2666ae2a97ef50dd2a180c4924e3d453e898ea` (sama dengan `0.1.0-uji`)                                                          |
| Paket / versi            | `id.jettyflow.penerima`, `0.2.0-uji` (versionCode 2), minSdk 28, targetSdk 35                                                                         |
| Izin                     | `INTERNET`, `ACCESS_NETWORK_STATE`, `RECEIVE_BOOT_COMPLETED` saja                                                                                     |
| Manifest                 | `allowBackup=false`, `usesCleartextTraffic=false`, `<queries>` hanya `com.whatsapp.w4b`                                                               |
| Alamat di dalam kode     | hanya `https://jettyflow-preview.adriansyahagil97.workers.dev` (Preview)                                                                              |
| Pemeriksaan isi kode APK | 0 kemunculan `supabase`, `lovable`, `sb_publishable`, `eyJ`, `service_role`, `android/util/Log`. Satu-satunya nama paket WhatsApp: `com.whatsapp.w4b` |

Karena kuncinya sama, APK ini bisa dipasang **sebagai pembaruan** di atas `0.1.0-uji` tanpa menghapus aplikasi lama.

Tidak ada secret di APK. Kunci perangkat dibuat server saat pemasangan dan disimpan di Android Keystore. Sesuai
syarat, tetap REVIEW_ONLY (bawaan server 0008; AUTO terkunci) dan memakai HMAC dan autentikasi perangkat yang sama.

## 7. Cara memasang secara manual di HP cadangan

1. Pindahkan file APK ke HP cadangan (kabel USB, Google Drive pribadi Anda, dan sebagainya). Cocokkan SHA-256 bila
   memungkinkan.
2. Buka file APK. Android meminta izin **"Pasang aplikasi tidak dikenal"** untuk aplikasi yang membukanya. Izinkan,
   lalu tekan **Pasang**. Play Protect mungkin memperingatkan aplikasi yang tidak dikenal: pilih _Tetap pasang_
   (hanya untuk APK ini).
3. Ikuti langkah 1, 3–8 di `docs/jettflow/whatsapp-automation-phase1.md` bagian 8:
   - daftarkan HP di halaman Perangkat;
   - masukkan kode;
   - Android 13+: **Izinkan setelan terbatas**;
   - **Akses notifikasi**;
   - penghemat baterai;
   - uji U1–U10 dan M1–M8.
4. Tambahan Phase 3A di layar aplikasi:
   - pastikan grup uji menjadi **"ID terkunci"** setelah pesan pertama;
   - penghitung **"tanpa ID grup"** harus tetap 0 (bila naik, WA Business tidak menyertakan ID dan penerima tidak
     dapat dipakai, lihat bagian 9).

## 8. Konfigurasi yang masih dibutuhkan

- **Di Preview (dibaca read-only):**
  - belum ada perangkat aktif (0) dan belum ada grup terdaftar (0);
  - Admin harus mendaftarkan HP di halaman **Perangkat Penerima** (kode 10 menit) dan menambahkan grup `[UJI] …`.
  - Ini dilakukan saat HP cadangan siap. Tidak ada credential yang perlu dibuat atau dimasukkan ke APK.
- **Migration 0011 di Preview:** belum diterapkan. Butuh persetujuan terpisah. Tanpa 0011, server Preview masih menerima
  pesan tanpa ID dari pengirim bertanda tangan sah (HP versi baru sendiri tidak mengirimnya).
- **HP cadangan** dengan WhatsApp Business nomor uji: belum ada (HP cadangan belum dipasangi WhatsApp).

## 9. Keterbatasan yang belum terselesaikan

- **Belum terbukti di HP fisik** bahwa WhatsApp Business menaruh ID grup (`…@g.us`) di notifikasi (`shortcutId`). Bentuk
  ini berasal dari pengamatan, bukan dokumentasi resmi WhatsApp.
  - Bila tidak ada, semua pesan grup akan **ditahan** (aman, tetapi tidak berguna) dan terlihat sebagai "tanpa ID grup".
  - Ini harus dibuktikan pertama kali (uji M3).
- Grup yang berganti nama berhenti diterima sampai Admin mendaftarkan nama barunya. Ini disengaja.
- Keterbatasan Phase 1–2 tetap berlaku:
  - pesan yang dikirim dari HP penerima sendiri tidak tertangkap;
  - pesan saat chat terbuka atau WhatsApp Web aktif umumnya tidak tertangkap;
  - grup yang dibisukan atau pratinjau yang dimatikan;
  - pesan terpotong masuk Review;
  - media tanpa teks.
- Kunci tanda tangan uji ada di folder sementara sesi ini. Bila hilang, APK berikutnya harus dipasang ulang (hapus
  aplikasi lama).
- Keputusan pemilik dari Phase 1–2 masih terbuka: pemakaian HP utama, dan dukungan chat pribadi.

## Konfirmasi

- Tidak ada akses ke HP pengguna, tidak ada pemasangan jarak jauh, dan tidak ada akun WhatsApp yang dihubungkan.
- Tidak ada QR, OTP, atau password yang diminta.
- Tidak ada perubahan pada Supabase Preview/Production, Cloudflare, secrets, atau environment variables. Satu-satunya
  akses Preview adalah satu query baca (read-only).
- Migration hanya dijalankan di database uji lokal yang dibuang. Tidak ada commit, push, merge, atau deploy.
- Database, PostgREST, dan Worker lokal sudah dimatikan. Build web dikembalikan ke konfigurasi normal.
