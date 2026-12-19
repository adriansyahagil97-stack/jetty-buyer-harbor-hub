# JETTYFLOW Penerima: aplikasi Android penerima notifikasi (Tahap 0, uji saja)

Status 19-12-2026:

- Kode, tes, APK, alamat penerima di Worker Preview, aturan database `0007` (di database Preview saja) dan
  halaman **Perangkat Penerima** sudah selesai.
- Uji ujung-ke-ujung melalui Worker Preview yang hidup berhasil (bukti:
  `bukti/2026-12-19-android-penerima-preview.md`).
- **Belum diuji di HP sungguhan.** Perilaku nyata WhatsApp Business (grup dibisukan, chat sedang dibuka,
  bentuk notifikasi, ada tidaknya ID grup) hanya bisa dibuktikan di HP cadangan (lihat "Uji di HP
  cadangan").

Batasan Tahap 0:

- **Hanya HP cadangan dengan nomor WhatsApp uji.** Jangan dipasang di HP operasional.
- **Hanya grup yang namanya diawali `[UJI]`.** Server menolak nama lain.
- Grup operasional baru boleh dihubungkan setelah pemilik menyetujui hasil uji **dan** perusahaan memberi
  izin tertulis.

## Cara kerja

```
HP cadangan (WhatsApp Business, nomor uji)
  notifikasi masuk
    → ListenerService               menerima SEMUA notifikasi (begitulah izin Akses notifikasi Android)
    → NotificationReader            aplikasi lain: hanya nama paket dibaca, lalu dibuang
    → NotificationFilter.decide     gerbang privasi, urutannya:
         1. bukan com.whatsapp.w4b         → dibuang (dihitung saja)
         2. ringkasan bundel ("5 pesan")   → dibuang
         3. bukan percakapan grup          → dibuang  ← SEMUA chat pribadi berhenti di sini
         4. grup tidak ada di daftar izin  → dibuang
         5. baru sekarang isi pesan dibaca (hanya grup yang diizinkan)
    → Store (antrean SQLite privat)  sampai server menjawab
    → Sync: POST /api/device/push    HTTPS, ditandatangani HMAC-SHA256
Worker Preview (src/routes/api/device/*)
    → membaca pesan dengan rules-v1 (AI tetap mati), meneruskan badan yang ditandatangani apa adanya
Database Preview (0007: ingest_device_push)
    → periksa tanda tangan, umur permintaan (5 menit), nonce (tidak boleh dipakai ulang)
    → tolak lagi yang bukan grup / bukan grup yang diizinkan (pengaman kedua)
    → pipeline yang sudah ada: simpan pesan asli → apply_message_extraction
       → tercatat (timeline + laporan) / duplikat / Review Queue
```

Pesan yang tercatat bertanda **HP Penerima** di Pesan Masuk dan Review Queue, dan selalu ditandai data
uji (`is_test`).

## Izin Android

`AndroidManifest.xml` hanya meminta tiga izin. Tes `PushItemsTest` gagal bila ada izin lain.

| Izin                                                        | Jenis                                                                                               | Untuk apa                                                                                                                                 | Kalau dicabut                                                |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `INTERNET`                                                  | otomatis saat dipasang                                                                              | mengirim pesan grup uji ke Worker Preview (HTTPS saja)                                                                                    | tidak ada yang terkirim, antrean menunggu                    |
| `ACCESS_NETWORK_STATE`                                      | otomatis                                                                                            | menunda pengiriman sampai ada internet                                                                                                    | —                                                            |
| `RECEIVE_BOOT_COMPLETED`                                    | otomatis                                                                                            | setelah HP dinyalakan ulang: jadwal dilanjutkan dan dikirim laporan "mungkin ada pesan terlewat"                                          | jadwal baru jalan setelah aplikasi dibuka                    |
| **Akses notifikasi** (`BIND_NOTIFICATION_LISTENER_SERVICE`) | **diberikan manual oleh pemilik HP**: Setelan → Aplikasi → Akses aplikasi khusus → Akses notifikasi | membaca notifikasi WhatsApp Business                                                                                                      | penerima berhenti; halaman Perangkat menunjukkan HP "senyap" |
| Pengecualian penghemat baterai                              | manual, disarankan                                                                                  | agar Android tidak mematikan penerima                                                                                                     | pesan bisa terlambat atau terlewat                           |
| "Izinkan setelan terbatas" (Android 13+)                    | manual, sekali                                                                                      | Android memblokir Akses notifikasi untuk aplikasi dari luar Play Store sampai ini diizinkan: Info aplikasi → ⋮ → Izinkan setelan terbatas | Akses notifikasi tidak bisa dinyalakan                       |

Yang **tidak** diminta: kontak, SMS, telepon, lokasi, penyimpanan, kamera, mikrofon, aksesibilitas, membaca
layar, dan izin menampilkan notifikasi sendiri.

Pengaturan lain di manifest:

- `allowBackup=false` dan `data_extraction_rules`: tidak ada data aplikasi yang ikut cadangan Google atau
  pindah perangkat.
- `usesCleartextTraffic=false`: HTTP biasa ditolak.
- Layanan sinkronisasi tidak `exported`.
- `queries` hanya untuk `com.whatsapp.w4b`, agar bisa memeriksa apakah WhatsApp Business terpasang.

## Data yang dibaca di HP

| Sumber                          | Yang dibaca                                                                                     | Kapan                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Notifikasi aplikasi lain        | **nama paket saja**                                                                             | selalu, lalu dibuang                                   |
| Notifikasi WhatsApp Business    | penanda "percakapan grup", judul percakapan, penanda ringkasan, ID pintasan, angka jumlah pesan | sebelum gerbang privasi                                |
| Isi pesan (pengirim, teks, jam) | `EXTRA_MESSAGES`                                                                                | **hanya** bila lolos langkah 1–4 (grup yang diizinkan) |

Untuk chat pribadi, aplikasi tidak pernah memanggil fungsi pembaca isi pesan. Ini dibuktikan oleh tes
`privateChatIsDroppedWithoutReadingItsText` dan `privateChatNamedLikeAnAllowedGroupIsStillDropped`, yang
menghitung pembacaan isi = 0.

## Data yang disimpan di HP

Semuanya di penyimpanan privat aplikasi:

- **Kunci perangkat:** dienkripsi AES-GCM dengan kunci yang tersimpan di Android Keystore dan tidak bisa
  keluar dari sana.
- **Pengaturan:** ID perangkat, daftar grup yang diizinkan, mode, jam terakhir kirim. Penghitung hanya
  berisi angka.
- **Antrean:** pesan grup uji yang sudah lolos gerbang, laporan celah, dan laporan status. Dihapus begitu
  server menjawab. Paling banyak 2.000 item.
- **Sidik jari pesan** (hash SHA-256, bukan teks): selama 8 hari, agar notifikasi yang diulang WhatsApp
  tidak terkirim dua kali.
- **Tidak ada log:** tes memeriksa bahwa kode tidak memakai `Log`/`println`.

## Data yang dikirim ke server

Hanya tiga bentuk (`PushItems.kt`; server punya daftar yang sama):

| Item        | Isi                                                                                                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `message`   | judul grup, ID grup (hanya format `angka@g.us`), nama pengirim seperti di notifikasi, teks, jam kirim, tanda "mungkin terpotong"                                                                                          |
| `gap`       | alasan (SUMMARY, TRUNCATED, LISTENER_DISCONNECTED, QUEUE_OVERFLOW, FORMAT_UNKNOWN, APP_RESTARTED), jumlah, jam; judul grup **hanya** untuk grup yang diizinkan                                                            |
| `heartbeat` | angka dan tanda saja: versi aplikasi, versi Android, model HP, akses notifikasi ya/tidak, penerima tersambung, penghemat baterai, ukuran antrean, jumlah ditangkap / terkirim / dibuang per alasan, kode kendala terakhir |

Tidak pernah dikirim: nomor telepon, daftar kontak, chat pribadi, grup lain, notifikasi aplikasi lain, kunci
notifikasi.

Pada pemasangan (pairing), yang dikirim sekali hanya kode pasangan, model HP, versi aplikasi, dan versi
Android.

## Keamanan pengiriman

- **Pasangan:** Administrator mendaftarkan HP di halaman Perangkat Penerima dan mendapat kode 10 huruf.
  - Kode hanya berlaku 10 menit dan hanya sekali pakai, karena yang disimpan di database hanya hash-nya.
  - Setelah 30 kode salah dalam 10 menit, pasangan dikunci.
  - Server membalas dengan kunci 32 byte yang hanya dikirim satu kali.
- **Setiap permintaan** ditandatangani HMAC-SHA256 atas `id perangkat \n waktu \n nonce \n badan`.
  - Database menolak tanda tangan salah (401), permintaan lebih tua dari 5 menit (401), dan nonce yang
    dipakai ulang (409).
  - Jam HP yang meleset dikoreksi dari `server_time`.
- **Worker** tidak menyimpan kunci perangkat dan tidak mencatat teks. Semua jawaban `Cache-Control: no-store`.
- **Database** (0007) mengulang semua pemeriksaan:
  - perangkat harus `is_test`;
  - grup harus diawali `[UJI]`;
  - ID grup dikunci saat pertama terlihat, sehingga grup lain yang diganti namanya menjadi nama yang
    diizinkan tetap ditolak;
  - paling banyak 25 item per kiriman, teks paling panjang 8.000 karakter, jam kirim dari 7 hari lalu
    sampai 5 menit ke depan;
  - paling banyak 300 pesan per jam;
  - laporan status hanya menyimpan kunci yang ada di daftar.
- **Pesan dicatat atas nama Administrator yang mendaftarkan HP.** Kalau orang itu kehilangan wewenang,
  kiriman ditolak (`FORBIDDEN`).

## Pencabutan dan penghapusan data uji

Dilakukan di halaman **Perangkat Penerima**:

- **Cabut akses:** kunci, kode, dan nonce perangkat dihapus dari database. Kiriman berikutnya ditolak (401).
  Saat HP menerima 401 itu, aplikasi langsung berhenti: jadwal dibatalkan, antrean dan kunci dihapus, dan
  tidak ada lagi yang ditangkap.
- **Hapus data uji** (hanya setelah dicabut): menghapus pesan perangkat itu, aktivitas yang dibuat dari
  pesannya beserta event dan riwayat jetty, event otomatis terkait, tugas review, dan catatan teknis
  perangkat. Jumlah yang dihapus ditampilkan dan dicatat.
- **Catatan:** Audit Log tetap menyimpan jejak bahwa aktivitas uji dibuat lalu dihapus (nama tongkang uji
  dan kutipan baris event). Audit Log memang tidak bisa dihapus. Isi pesan lengkap tidak masuk Audit Log.
  Masa simpan Audit Log termasuk keputusan yang perlu diambil sebelum Tahap 1.
- **Di HP:** tombol **Lepas pasangan** menghapus kunci, daftar grup, antrean, dan riwayat sidik jari.
  Menghapus aplikasi juga menghapus semuanya.

## Hasil audit keamanan kode (sebelum APK dipakai)

Diperiksa baris per baris: semua file Kotlin, manifest, alamat Worker, dan `0007`.

**Ditemukan dan sudah diperbaiki sebelum APK dibuat:**

| #   | Temuan                                                                                                | Perbaikan                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | Setelah akses dicabut, HP tetap menangkap pesan grup uji ke antrean dan terus mencoba                 | Begitu menerima 401 `UNAUTHORIZED`, HP berhenti dan menghapus antrean serta kunci                                 |
| 2   | 25 pesan panjang bisa melebihi batas 128 KB server, sehingga antrean macet                            | Kiriman dibatasi 100 KB. Diuji dengan 25 × 8.000 karakter 3-byte (`aBatchOfLongMessagesStaysUnderTheServerLimit`) |
| 3   | Notifikasi berbentuk aneh bisa membuat penerima crash                                                 | Dibungkus `try/catch` dan dihitung sebagai `read_errors`                                                          |
| 4   | Pesan "akses dicabut" tidak terlihat setelah kunci dihapus                                            | Kendala terakhir selalu ditampilkan                                                                               |
| 5   | Di Preview, alamat penerima menjawab "server not configured" (variabel Supabase hanya ada saat build) | Memakai URL dan publishable key build yang sama dengan aplikasi web. Tidak ada kunci rahasia                      |

**Diperiksa dan aman:**

- **Kode chat pribadi:** isi tidak dibaca, tidak disimpan, tidak dikirim. Server juga menolak `group=false`
  dan tidak menyimpan teksnya.
- **Ringkasan bundel** (yang bisa memuat baris chat pribadi) dibuang.
- **Pengaman ganda:** grup yang tidak diizinkan dibuang di HP **dan** di server. Judulnya juga tidak
  disimpan pada laporan celah.
- **Tidak ada library pihak ketiga** (hanya Kotlin dan Android), tidak ada analitik, tidak ada log.
- **HTTPS saja:** redirect tidak diikuti dan balasan dibatasi 256 KB.
- **`BootReceiver`** harus `exported` agar menerima `BOOT_COMPLETED` (siaran yang dilindungi sistem). Paling
  buruk ia hanya menjadwalkan sinkronisasi.
- **APK:** `debuggable=false`, tidak diperkecil (minify mati) agar mudah dicocokkan dengan kode ini, dan
  ditandatangani dengan kunci uji.
- **Lint Android:** "No issues found".

**Risiko yang tersisa:**

- **Penamaan grup:** pemilik HP uji bisa membuat grup lain dan menamainya persis seperti grup yang diizinkan
  sebelum ID grup terkunci. Pengaman: HP cadangan dan nomor uji saja, ID dikunci sejak pesan pertama, dan
  di server data selalu ditandai uji.
- **Format notifikasi** bisa berubah kapan saja oleh WhatsApp. Pengaman: laporan `FORMAT_UNKNOWN` dan HP
  "senyap" di halaman Perangkat.
- **Notification Listener tidak menjamin semua pesan tertangkap.** Lihat "Kondisi yang bisa terlewat".

## Kondisi yang bisa terlewat (perlu dibuktikan di HP cadangan)

| Kondisi                                     | Perkiraan                                                           | Cara terdeteksi                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Grup dibisukan (mute)                       | Bergantung versi WhatsApp: notifikasi bisa tidak dibuat sama sekali | Uji U3. Saran: jangan bisukan, atur nada "Tidak ada"                            |
| Chat grup sedang dibuka di layar            | WhatsApp tidak membuat notifikasi                                   | Uji U4. Saran: HP penerima tidak dipakai membuka grup itu                       |
| Banyak pesan beruntun                       | Notifikasi memuat beberapa baris terakhir saja                      | Laporan `SUMMARY` (selisih jumlah)                                              |
| Pesan panjang                               | Android memotong teks notifikasi                                    | Tanda `truncated`. Pesan masuk Review, tidak dicatat otomatis                   |
| Media (foto, dokumen, catatan suara)        | Hanya teks/keterangan yang terbaca                                  | Tidak dikirim bila tanpa teks                                                   |
| HP mati, restart, aplikasi dimatikan sistem | Notifikasi selama mati hilang                                       | Laporan `APP_RESTARTED` / `LISTENER_DISCONNECTED`, HP "senyap" setelah 15 menit |
| Tanpa internet                              | Tidak hilang: menunggu di antrean (maks. 2.000)                     | Antrean dikirim saat online. `QUEUE_OVERFLOW` bila penuh                        |

Karena itu, Notification Listener tidak boleh menjadi satu-satunya sumber tanpa pencocokan harian (lihat
rencana Tahap 1 di `automation-design.md`).

## Uji di HP cadangan (protokol)

Persiapan:

- HP Android 9 atau lebih baru, bukan HP operasional, dengan WhatsApp Business memakai **nomor uji**.
- Satu HP lain untuk mengirim pesan.
- Grup baru bernama `[UJI] JETTYFLOW` yang berisi kedua nomor.

Pemasangan:

1. Di Preview, buka **☰ → Perangkat Penerima → Daftarkan HP**. Catat kode pasangannya (berlaku 10 menit).
2. Di HP cadangan, pasang APK. Android akan meminta izin "pasang aplikasi tidak dikenal" untuk browser atau
   pengelola file.
3. Buka **JETTYFLOW Penerima**, masukkan kode, lalu ketuk **Pasangkan**.
4. Di halaman Perangkat, tambahkan grup `[UJI] JETTYFLOW`.
5. Nyalakan **Akses notifikasi**. Di Android 13+, lebih dulu buka Info aplikasi → ⋮ → **Izinkan setelan
   terbatas**.
6. Kecualikan aplikasi dari **penghemat baterai**.

Uji (catat hasilnya; setiap pesan diawali `[UJI]`):

| #   | Langkah                                                                                                               | Hasil yang diharapkan                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| U1  | Kirim `[UJI] JETTY 1` / `BBA` / `TB UJI TB 09` / `BG UJI BG 09` / tanggal hari ini / `08:00 Arrival at Jetty` ke grup | Dalam 1 menit masuk di Pesan Masuk (bertanda HP Penerima) dan menjadi aktivitas UJI BG 09             |
| U2  | Dari HP lain, kirim chat **pribadi** ke nomor uji yang berisi `RAHASIA-PRIBADI`                                       | Tidak muncul di mana pun. Di aplikasi, angka "chat pribadi dibuang" bertambah                         |
| U3  | Bisukan grup, kirim 1 pesan                                                                                           | Catat: tertangkap atau tidak                                                                          |
| U4  | Buka chat grup di HP cadangan, kirim 1 pesan dari HP lain                                                             | Catat: tertangkap atau tidak                                                                          |
| U5  | Kirim 10 pesan secepatnya                                                                                             | Semua masuk, atau ada laporan "mungkin terlewat" (SUMMARY)                                            |
| U6  | Kirim pesan sepanjang lebih dari 1.500 huruf                                                                          | Masuk Review dengan alasan "Pesan mungkin terpotong"                                                  |
| U7  | Nyalakan ulang HP, lalu kirim pesan                                                                                   | Ada laporan "HP dinyalakan ulang", dan pesan baru masuk                                               |
| U8  | Matikan data dan Wi-Fi, kirim 3 pesan, tunggu, lalu nyalakan lagi                                                     | Ketiganya masuk setelah online, urut, tanpa dobel                                                     |
| U9  | Grup lain yang tidak diizinkan: kirim pesan                                                                           | Tidak muncul. Angka "grup lain dibuang" bertambah                                                     |
| U10 | Cabut akses di halaman Perangkat                                                                                      | Aplikasi menampilkan "akses perangkat dicabut", antrean 0. **Hapus data uji** menghapus aktivitas uji |

Setelah U1–U10, kirim tangkapan layar halaman Perangkat dan aplikasi. Hasil U3 dan U4 menentukan aturan
pemakaian HP penerima di Tahap 1.

## Membangun APK

Perlu Java 17+ dan Android SDK 35. Kunci tanda tangan **tidak pernah** masuk repository
(`android/.gitignore`).

```sh
cd android
echo "sdk.dir=/path/ke/android-sdk" > local.properties
# opsional, untuk APK bertanda tangan: signing.properties berisi storeFile, storePassword, keyAlias, keyPassword
gradle :app:testDebugUnitTest :app:assembleRelease :app:lintRelease
# hasil: app/build/outputs/apk/release/app-release.apk
```

APK Tahap 0 versi `0.1.0-uji` ditandatangani dengan kunci uji sekali pakai. Pembaruan berikutnya bisa saja
memakai kunci lain. Kalau begitu, aplikasi lama harus dihapus dulu sebelum memasang yang baru, lalu
dipasangkan ulang dengan kode baru.

## File

- **Android:** `android/` (app `id.jettyflow.penerima`, minSdk 28, targetSdk 35). Tes:
  - `NotificationFilterTest`: gerbang privasi, judul, ID grup, terpotong, beruntun, celah;
  - `ProtocolTest`: vektor tanda tangan yang sama dengan TypeScript;
  - `PushItemsTest`: isi item, daftar status, izin manifest, tanpa log, batas kiriman.
- **Worker:** `src/routes/api/device/{pair,config,push}.ts`, `src/lib/device/ingest-server.ts`,
  `src/lib/device/protocol.ts`.
- **Halaman:** `src/routes/_authenticated/devices.tsx`, `src/components/device/devices-page.tsx`.
- **Database:** `proposed-migrations/0007_android_receiver.sql`, tes `db-tests/dbtest_device.sql`.
