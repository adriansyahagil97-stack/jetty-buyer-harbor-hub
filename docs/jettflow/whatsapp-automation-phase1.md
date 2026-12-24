# JETTYFLOW — WhatsApp Automation Phase 1: penerimaan pesan otomatis

Tanggal: 23-12-2026 (WITA, BERAU). Branch kerja lokal: `feature/whatsapp-intake-phase1` (dari `dev` @ `87d2782`).
Status: **belum diuji di HP fisik.** Integrasi belum boleh disebut berhasil.
Belum ada commit, push, merge, deploy, maupun perubahan database.

## 1. Fitur intake WhatsApp yang sudah tersedia (diperiksa di `dev`)

Hampir seluruh alur target sudah dibangun sejak Tahap 0. Rinciannya ada di `android-penerima.md`.

| Langkah target                         | Implementasi yang ada                                                                                                                                                                              |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android menangkap notifikasi           | App `id.jettyflow.penerima`: `ListenerService` (NotificationListenerService), `NotificationReader`, `NotificationFilter`                                                                           |
| Hanya aplikasi WhatsApp yang diizinkan | Hanya `com.whatsapp.w4b` (WhatsApp Business). Aplikasi lain: hanya nama paket dibaca, lalu dibuang dan dihitung                                                                                    |
| Antrean offline + retry                | `Store` (SQLite privat, maks. 2.000 item), `Sync` + `SyncJobService`: dikirim saat ada jaringan, backoff eksponensial mulai 60 detik, jadwal rutin 15 menit, setelah restart via `BootReceiver`    |
| Anti kirim ganda                       | Sidik jari SHA-256 di HP (8 hari); server menandai `DUPLICATE` (ID sama, atau isi dan jam kirim sama)                                                                                              |
| Status di HP                           | Layar aplikasi: dipasangkan, WhatsApp Business terpasang, akses notifikasi, penerima tersambung, penghemat baterai, mode, grup, antrean, ditangkap, terkirim, dibuang per alasan, kendala terakhir |
| Status di server                       | Halaman **Perangkat Penerima**: heartbeat, HP "senyap" setelah 15 menit, laporan celah (`gap`)                                                                                                     |
| Kirim ke JETTYFLOW                     | `POST /api/device/push` (HTTPS, HMAC-SHA256)                                                                                                                                                       |
| Simpan pesan asli                      | `incoming_messages` (teks asli dilindungi trigger `protect_message_original`)                                                                                                                      |
| Klasifikasi                            | `rules-v1` (AI mati)                                                                                                                                                                               |
| Operasional dikenal → otomatis         | `apply_message_extraction` → timeline dan laporan. **Catatan:** perangkat sekarang terkunci di mode **REVIEW_ONLY** (0008), jadi semua kejadian dari HP masuk Review dulu                          |
| Ambigu / terpotong → Review            | Review Queue (hanya Admin/Coordinator sejak 0009/0010)                                                                                                                                             |
| Non-operasional → bukan event          | Disimpan sebagai bukti, status `PROCESSED` tanpa kejadian, tidak masuk Review (`_ingest_no_event`, 0007)                                                                                           |
| Pasangan dan pencabutan perangkat      | Kode 10 huruf (10 menit, sekali pakai, hash saja), kunci 32 byte di Android Keystore, cabut akses + hapus data uji                                                                                 |

## 2. Yang masih kurang

| #   | Kekurangan                                                                                                                       | Status                                                                                                                                                                                                        |
| --- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1  | Pesan non-operasional di daftar "Pesan terakhir" berlabel "Selesai diproses" (hijau), sama dengan pesan yang tercatat            | **Diperbaiki** (bagian 3)                                                                                                                                                                                     |
| K2  | **Chat pribadi tidak didukung.** HP membuang chat pribadi tanpa membaca isinya, dan server (0007) menolak `group=false`          | **Tidak diubah.** Ini kebijakan privasi yang Anda tetapkan di Tahap 0 ("Jangan menyimpan atau mengirim notifikasi chat pribadi"). Mengubahnya butuh keputusan Anda **dan** migration database baru (bagian 9) |
| K3  | **Nomor/HP operasional belum bisa dipakai.** Server hanya menerima perangkat uji (`is_test`) dan grup berawalan `[UJI]`          | **Tidak diubah.** Syarat yang Anda tetapkan: hasil uji HP disetujui **dan** izin tertulis perusahaan. Juga butuh migration (bagian 9)                                                                         |
| K4  | Uji di HP fisik (U1–U10) belum pernah dilakukan                                                                                  | Menunggu HP                                                                                                                                                                                                   |
| K5  | Antrean HP tidak membuang item lama yang terus gagal. Item hanya keluar setelah server menjawab, atau saat antrean penuh (2.000) | Diterima. Retry dibatasi backoff JobScheduler (maks. ±5 jam) dan 20 kiriman per putaran                                                                                                                       |
| K6  | WhatsApp biasa (`com.whatsapp`) tidak didukung                                                                                   | Sengaja: nomor operasional memakai WhatsApp Business                                                                                                                                                          |

## 3. Komponen yang dibuat atau diperbaiki

**Android: tidak ada perubahan.** Semua persyaratan Android Receiver yang boleh dijalankan sudah ada dan lulus tes. Kode Android tidak diubah, sesuai larangan sebelumnya untuk tidak mengubah Notification Listener sebelum uji HP fisik.

**Web (perbaikan K1, hanya tampilan, tanpa database):**

- `src/lib/intake/display.ts`: `isNonOperational()` dan `NON_OPERATIONAL_LABEL = "Bukan laporan operasional"`. Pesan `PROCESSED` tanpa kejadian tercatat, duplikat, maupun review.
- `src/components/intake/intake-page.tsx`: daftar "Pesan terakhir" memberi label abu-abu **"Bukan laporan operasional"** untuk pesan seperti itu. Pesan lain tidak berubah.
  - Label dihitung dari `processing_outcome`, kolom yang boleh dibaca semua role, jadi aturan 0010 tidak tersentuh.
- Tes baru: `intake-display.test.ts` (7 kondisi) dan `intake-page.test.tsx` (pesan HP tanpa kejadian versus pesan HP yang tercatat).

## 4. Endpoint yang digunakan

| Endpoint                  | Fungsi                                                      | Database (SECURITY DEFINER)                                                   |
| ------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `POST /api/device/pair`   | Tukar kode pasangan dengan kunci perangkat (sekali)         | `ingest_device_pair`                                                          |
| `POST /api/device/config` | Ambil daftar grup yang diizinkan dan mode (bertanda tangan) | `ingest_device_config`                                                        |
| `POST /api/device/push`   | Kirim pesan, laporan celah, dan heartbeat (bertanda tangan) | `ingest_device_push` → `submit_incoming_message` → `apply_message_extraction` |

Worker: `src/routes/api/device/{pair,config,push}.ts`, `src/lib/device/ingest-server.ts`, `src/lib/device/protocol.ts`. Worker hanya memakai publishable key, tanpa service-role key.

## 5. Alur keamanan perangkat

1. Admin mendaftarkan HP di halaman **Perangkat Penerima**.
   - Kode 10 huruf berlaku 10 menit dan hanya sekali pakai; database hanya menyimpan hash-nya.
   - Setelah 30 kode salah dalam 10 menit, pasangan dikunci.
2. HP menukar kode dengan kunci 32 byte. Kunci disimpan terenkripsi (AES-GCM, Android Keystore). Tidak ada secret server di APK.
3. Setiap permintaan ditandatangani HMAC-SHA256 atas `id \n waktu \n nonce \n badan`. Database menolak:
   - tanda tangan salah (401);
   - permintaan lebih dari 5 menit (401);
   - nonce dipakai ulang (409);
   - perangkat tak dikenal atau dicabut (401).
4. Batas di server:
   - 25 item per kiriman, 128 KB per badan (HP membatasi 100 KB);
   - teks paling panjang 8.000 karakter;
   - jam kirim antara 7 hari lalu dan 5 menit ke depan;
   - 300 pesan per jam per perangkat;
   - laporan status hanya menyimpan kunci yang ada di daftar.
5. Penyaringan dua kali:
   - HP membuang chat pribadi, ringkasan bundel, dan grup yang tidak diizinkan.
   - Server menolak ulang yang bukan grup atau bukan grup yang diizinkan.
   - ID grup dikunci sejak pesan pertama, sehingga grup lain yang diganti namanya tetap ditolak.
6. Bacaan kejadian selalu dihitung server dari teks. Isi bacaan yang diselipkan HP diabaikan, jadi ETA tidak bisa menjadi ARV.
7. Tidak ada log isi pesan: tes memastikan tidak ada `Log` atau `println`. Worker menjawab dengan `Cache-Control: no-store` dan tidak mencatat teks.
8. Pesan asli immutable (trigger). RLS dan akses Review Queue tidak diubah.

## 6. Hasil pengujian (dijalankan 23-12-2026)

| Rangkaian                                                                          | Hasil                 |
| ---------------------------------------------------------------------------------- | --------------------- |
| Android unit test (`NotificationFilterTest`, `ProtocolTest`, `PushItemsTest`)      | **23/23** lulus       |
| Android lint (release)                                                             | "No issues found"     |
| Tes database perangkat `dbtest_device.sql` (PostgreSQL 17.12, migration 0000–0010) | **55/55**             |
| Uji ujung-ke-ujung `stage2_e2e.ts` (PostgreSQL 17 + PostgREST + Worker lokal)      | **140/140**           |
| Vitest (web, termasuk tes baru)                                                    | **353/353** (25 file) |
| TypeScript, ESLint dan Prettier (file yang diubah), build                          | bersih / berhasil     |

Pemetaan uji wajib:

| Uji wajib                   | Bukti otomatis                                                                                                                                                    | Di HP fisik  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Pesan pribadi               | Android: isi chat pribadi tidak pernah dibaca (pembacaan isi = 0). DB: "private chat items rejected", teks tidak tersimpan di mana pun. E2E: `REJECTED_NOT_GROUP` | U2           |
| Pesan grup                  | DB: "allowed group message recorded". E2E S1: ARV dari HP → Review → disetujui → aktivitas                                                                        | U1           |
| Duplikat                    | Android: sidik jari. E2E D1 (3× sama → PROCESSED, DUPLICATE, DUPLICATE), D2 (ID beda, isi sama → DUPLICATE)                                                       | U8           |
| Berturut-turut              | Android: ringkasan bundel dibuang dan dilaporkan `SUMMARY`. E2E H4: dua ARV bersamaan → satu aktivitas                                                            | U5           |
| Pesan panjang               | Android: 25 × 8.000 karakter tetap < 100 KB. DB: teks > 8.000 ditolak                                                                                             | U6           |
| Notifikasi terpotong        | Android: tanda `truncated`. DB: "possibly cut message: to review, nothing recorded"                                                                               | U6           |
| Internet putus / tersambung | — (antrean SQLite butuh Android sungguhan)                                                                                                                        | U8           |
| Notification Access dicabut | — (status dilaporkan lewat heartbeat)                                                                                                                             | U10 / manual |
| Perangkat tidak terdaftar   | DB: "config: unknown device refused". E2E N4 → 401                                                                                                                | —            |
| Request palsu               | DB: tanda tangan salah, badan diubah. E2E N1/N2 → 401, R-jwt, R-rpc                                                                                               | —            |
| Replay                      | DB: "the same request sent twice refused". E2E D4 → 409 `REPLAYED_REQUEST`                                                                                        | —            |
| Non-operasional             | DB: "chatter without a time: stored, processed, no review task". Vitest: label "Bukan laporan operasional"                                                        | U1 variasi   |
| Operasional dikenal         | DB: ARV/A/S/COMM tercatat (bila AUTO di DB uji). E2E: laporan BBA ARV→CSOF                                                                                        | U1           |
| Pesan asli tidak berubah    | E2E: "data lama tidak berubah". Trigger `protect_message_original`                                                                                                | —            |

## 7. Keterbatasan yang belum dapat diatasi

- **Hanya notifikasi yang benar-benar dibuat Android yang tertangkap.**
  - Tidak bisa membaca riwayat WhatsApp.
  - Tidak bisa menangkap pesan yang tidak memunculkan notifikasi: grup dibisukan (bergantung versi), chat sedang dibuka di layar, atau notifikasi dimatikan.
- Beberapa pesan beruntun bisa digabung WhatsApp. Baris yang tidak terlihat dilaporkan sebagai `SUMMARY`, bukan ditebak.
- Teks yang terpotong ditandai `truncated` dan masuk Review. Tidak pernah dilengkapi atau ditebak.
- Media tanpa teks tidak dikirim. Hanya keterangan (caption) yang terbaca.
- Notifikasi yang datang saat HP mati hilang. Restart dilaporkan `APP_RESTARTED`; penerima terputus dilaporkan `LISTENER_DISCONNECTED`.
- Pembaruan WhatsApp bisa mengubah bentuk notifikasi. Hal ini terdeteksi sebagai `FORMAT_UNKNOWN` dan HP "senyap".
- Karena itu, HP Penerima tidak boleh menjadi satu-satunya sumber tanpa pencocokan harian.

## 8. Langkah instalasi dan uji di HP Android fisik

Prasyarat (sesuai keputusan Tahap 0): **HP cadangan** Android 9+ dengan **WhatsApp Business nomor uji**, satu HP lain untuk mengirim, dan grup `[UJI] JETTYFLOW`.

1. Preview → ☰ → **Perangkat Penerima** → **Daftarkan HP**. Catat kode (berlaku 10 menit).
2. Pasang APK `JETTYFLOW Penerima` di HP cadangan. Kode Android tidak berubah sejak versi `0.1.0-uji`, jadi APK yang sama masih berlaku. Saya bisa membangun ulang bila diminta.
3. Buka aplikasi → masukkan kode → **Pasangkan**.
4. Di halaman Perangkat, tambahkan grup `[UJI] JETTYFLOW`.
5. Android 13+: Info aplikasi → ⋮ → **Izinkan setelan terbatas**. Lalu nyalakan **Akses notifikasi** untuk JETTYFLOW Penerima.
6. Kecualikan dari **penghemat baterai**.
7. Jalankan uji U1–U10 (`android-penerima.md`, bagian "Uji di HP cadangan"):
   - U1: grup;
   - U2: chat pribadi;
   - U3: grup dibisukan;
   - U4: chat sedang dibuka;
   - U5: 10 pesan beruntun;
   - U6: pesan panjang;
   - U7: restart;
   - U8: offline lalu online;
   - U9: grup lain;
   - U10: cabut akses.
8. Kirim tangkapan layar halaman Perangkat dan aplikasi.

## 9. Keputusan yang dibutuhkan dari pemilik (tidak saya kerjakan)

1. **Chat pribadi (K2).** Phase 1 meminta "mendukung grup dan chat pribadi", padahal di Tahap 0 Anda memutuskan chat pribadi tidak boleh dibaca atau dikirim. Pilihan:
   - (a) tetap grup saja (disarankan);
   - (b) chat pribadi dari kontak tertentu yang didaftarkan Admin;
   - (c) semua chat pribadi.

   Pilihan (b) atau (c) membutuhkan:
   - pertimbangan UU Perlindungan Data Pribadi dan izin perusahaan;
   - pemberitahuan kepada pengirim;
   - perubahan gerbang privasi Android;
   - migration database baru untuk mengganti aturan "hanya grup" di 0007, yang hanya dibuat setelah Anda setuju.

2. **Nomor/HP operasional (K3).** Butuh:
   - hasil uji U1–U10 Anda setujui;
   - izin tertulis perusahaan;
   - migration baru yang mengizinkan perangkat non-uji dan grup operasional.
3. **Mode otomatis.** Perangkat tetap terkunci REVIEW_ONLY sampai uji HP fisik selesai. Membukanya butuh persetujuan terpisah.

## 10. Konfirmasi

- Tidak ada perubahan pada Production, database Preview, RLS, migration, Supabase, Cloudflare, secrets, atau environment variables.
- Tidak ada commit, push, merge, atau deploy. Perubahan web hanya ada di folder kerja branch lokal `feature/whatsapp-intake-phase1`.
- Database, PostgREST, dan Worker uji hanya berjalan lokal dan sudah dimatikan. Build lokal dikembalikan ke konfigurasi normal.
