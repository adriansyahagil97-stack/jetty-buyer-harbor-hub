# JETTYFLOW — Phase 2: Kompatibilitas HP Utama dan Audit Penerima WhatsApp Business

Tanggal: 23-12-2026 (WITA). Branch lokal: `feature/whatsapp-intake-phase1`. Belum ada commit, push, deploy, atau perubahan database.

**Status: belum diuji di HP fisik.** Semua bukti di bawah berasal dari pembacaan kode dan tes otomatis.

> Catatan: pesan tugas Phase 2 terpotong di Tahap 3 ("Receiver tidak mengubah akun, nomor, pengaturan…"). Bagian yang
> terbaca sudah dikerjakan. Sisa persyaratannya perlu dikirim ulang.

## Kondisi HP utama

- WhatsApp Messenger (`com.whatsapp`) dan WhatsApp Business (`com.whatsapp.w4b`) terpasang sebagai dua aplikasi, dengan nomor berbeda.
- Semua grup operasional ada di WhatsApp Business. Fokus integrasi hanya WhatsApp Business.

## Tahap 1 — Audit kode

| #   | Pemeriksaan                                 | Hasil                                                                                                                                                                                                                                         | Bukti                                                                                                |
| --- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | Hanya `com.whatsapp.w4b` diizinkan          | **Ya.** Satu konstanta `WA_BUSINESS`. Manifest `<queries>` hanya berisi `com.whatsapp.w4b`                                                                                                                                                    | `NotificationFilter.kt`, `AndroidManifest.xml`                                                       |
| 2   | Messenger tidak dibaca/dikirim              | **Ya.** Untuk aplikasi selain WA Business hanya nama paket yang dibaca (judul, isi, dan ID tidak). Nama paket berasal dari sistem Android dan tidak dapat dipalsukan aplikasi lain                                                            | `NotificationReader.from`; tes `regularWhatsAppOnTheSamePhoneIsDroppedWithoutReadingAnything` (baru) |
| 3   | Mengenali grup WA Business                  | **Ya, dengan catatan.** Dipakai tanda `EXTRA_IS_GROUP_CONVERSATION`, judul percakapan, dan ID chat (`shortcutId`, bentuk `…@g.us`). Bentuk ID ini belum dibuktikan di HP fisik                                                                | `NotificationFilter.decide`                                                                          |
| 4   | Notifikasi tidak lengkap/terpotong          | **Ya.** Terpotong (`…`, 1.024, ≥5.120 karakter) diberi tanda `truncated` dan masuk Review. Notifikasi grup tanpa baris terbaca menjadi laporan `FORMAT_UNKNOWN`. Ringkasan "x pesan" dibuang dan dilaporkan `SUMMARY` bila ada baris terlewat | tes `truncatedTextIsMarked…`, DB "possibly cut message: to review"                                   |
| 5   | Pemeriksaan duplikasi                       | **Ya.** Sidik jari SHA-256 (grup, pengirim, waktu, teks) disimpan 8 hari di HP. Server menandai `DUPLICATE`                                                                                                                                   | `Store.markSeen`; E2E D1/D2                                                                          |
| 6   | Pesan asli tidak dimodifikasi               | **Ya.** Teks dikirim apa adanya (hanya dipotong di 8.000 karakter, dan itu selalu ditandai `truncated`). Di server dilindungi trigger `protect_message_original`                                                                              | `NotificationFilter.decide`, 0005                                                                    |
| 7   | Antrean, retry, dedupe, HMAC, replay        | **Ya, tidak berubah.** SQLite 2.000 item, backoff 60 detik dan seterusnya, HMAC-SHA256, nonce, batas 5 menit                                                                                                                                  | E2E 140/140, DB 55/55 (Phase 1)                                                                      |
| 8   | Tidak ada isi di log                        | **Ya.** Tidak ada `Log.*`, `println`, maupun `printStackTrace` di kode Android. Worker tidak mencatat teks                                                                                                                                    | grep kode                                                                                            |
| 9   | Pribadi tidak dikirim                       | **Ya, sekarang dua lapis di HP** (lihat perbaikan P1), ditambah penolakan ulang di server (`REJECTED_NOT_GROUP`)                                                                                                                              | tes baru `aPersonsChatIdIsNeverAGroup…`                                                              |
| 10  | Disimpan dulu, baru diklasifikasi di server | **Ya.** `ingest_device_push` menyimpan pesan melalui `submit_incoming_message`, lalu server membaca teks. Bacaan dari HP diabaikan                                                                                                            | E2E N15                                                                                              |

## Tahap 2 — Membedakan sumber pesan

| Sumber                                                             | Cara dibedakan                                                                                                       | Kekuatan identitas                                                         |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| WA Business resmi                                                  | Nama paket dari sistem Android, plus (baru) pengguna/profil Android yang sama dengan penerima                        | **Kuat.** Tidak dapat dipalsukan aplikasi lain                             |
| Grup operasional (yang diizinkan)                                  | Tanda grup **dan** judul cocok dengan daftar Admin **dan** ID grup `…@g.us` (dikunci sejak pesan pertama)            | Sedang. Lihat temuan T1                                                    |
| Grup non-operasional                                               | Judul atau ID tidak ada di daftar, sehingga dibuang tanpa membaca isi (hanya dihitung)                               | Kuat untuk privasi: bila ragu, dibuang                                     |
| Pesan pribadi                                                      | Tanpa tanda grup, **atau** (baru) ID chat berbentuk orang/siaran/Status/saluran, sehingga dibuang sebelum isi dibaca | Kuat: dua tanda independen                                                 |
| Notifikasi sistem WA (panggilan, cadangan, "memeriksa pesan baru") | Bukan percakapan grup, jadi dibuang dan dihitung sebagai "chat pribadi"                                              | Aman (tidak dikirim), tetapi penghitungnya belum dipisah dari chat pribadi |

Keterbatasan yang tidak ditebak:

- Android tidak memberi nomor telepon pemilik akun WhatsApp. JETTYFLOW tidak dapat memastikan _nomor_ mana yang dipakai WA Business. Yang dapat dipastikan hanya aplikasi dan profilnya.
- Bentuk `shortcutId` (`…@g.us` untuk grup, `…@s.whatsapp.net`/`…@lid` untuk orang) berasal dari pengamatan, bukan dokumentasi resmi WhatsApp. Harus diperiksa di HP fisik (uji M3).

## Perbaikan yang dibuat (hanya memperketat; tidak ada yang membuat lebih banyak data terkirim)

| #   | Perubahan                                                                                                                                                                                                                                                                                                                               | File                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| P1  | Chat dengan ID WhatsApp yang **bukan** ID grup (`@s.whatsapp.net`, `@lid`, `@broadcast`, `status@broadcast`, `@newsletter`) dibuang sebagai chat pribadi **walaupun** bertanda grup dan namanya sama dengan grup yang diizinkan. Sebelumnya cukup tanda grup dan judul (tes lama yang memeriksa perilaku itu diubah sesuai aturan baru) | `NotificationFilter.kt`, `NotificationFilterTest.kt`                                      |
| P2  | Notifikasi dari salinan WA Business di pengguna/profil Android lain ("Dual Messenger", "Aplikasi Ganda", profil kerja) dibuang (`OTHER_PROFILE`) sebelum judul dibaca, dan dihitung di layar aplikasi                                                                                                                                   | `NotificationReader.kt`, `NotificationFilter.kt`, `ListenerService.kt`, `MainActivity.kt` |
| P3  | Tes baru: grup Messenger dengan nama dan ID yang sama persis dengan grup yang diizinkan tetap dibuang tanpa membaca apa pun                                                                                                                                                                                                             | `NotificationFilterTest.kt`                                                               |

Hasil: **unit test Android 26/26 lulus** (sebelumnya 23; 3 tes baru, 1 tes disesuaikan dengan aturan yang lebih ketat). **Lint release: "No issues found".** Server dan database tidak berubah.

## Tahap 3 — Perlindungan penggunaan HP utama (bagian yang terbaca)

| Pemeriksaan                                                     | Hasil                                                                                                                                                                                                                        |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tidak mengirim atau membalas pesan, tidak bertindak di WhatsApp | **Ya.** Kode tidak memakai tombol notifikasi (`actions`), `RemoteInput`, `PendingIntent.send`, `cancelNotification`, maupun `snooze`. Notifikasi tidak dihapus atau ditandai dibaca                                          |
| Tidak mengubah akun, nomor, atau pengaturan                     | **Ya.** Tanpa izin akun, kontak, telepon, penyimpanan, lokasi, kamera, mikrofon, atau aksesibilitas. Satu-satunya pembukaan pengaturan adalah halaman Akses notifikasi dan penghemat baterai, saat pemilik menekan tombolnya |
| Izin                                                            | Hanya `INTERNET`, `ACCESS_NETWORK_STATE`, `RECEIVE_BOOT_COMPLETED`, ditambah Akses notifikasi yang dinyalakan sendiri oleh pemilik                                                                                           |

## Temuan yang belum diperbaiki (butuh keputusan atau uji HP)

| #   | Temuan                                                                                                                                                                                                                | Tingkat                  | Usulan                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| T1  | Setelah ID grup dikunci, notifikasi **tanpa** ID chat masih diterima hanya berdasarkan judul (di HP dan di server, `0007` baris 612). Grup lain yang diganti namanya bisa lolos bila WhatsApp tidak menyertakan ID    | Sedang                   | Wajibkan ID setelah terkunci. Butuh migration server baru dan bukti dari uji M3 bahwa WA Business selalu menyertakan ID |
| T2  | **HP utama: pesan yang Anda kirim sendiri dari HP itu tidak pernah tertangkap.** WhatsApp tidak membuat notifikasi untuk pesan sendiri                                                                                | **Tinggi** (kelengkapan) | Laporan yang ditulis dari HP utama harus dicatat lewat jalur lain (Bagikan atau tempel), atau dikirim dari HP lain      |
| T3  | **HP utama: pesan yang datang saat grup sedang dibuka di layar, atau saat WhatsApp Web/Desktop aktif dipakai, umumnya tidak memunculkan notifikasi** sehingga tidak tertangkap                                        | **Tinggi** (kelengkapan) | Uji M4/M5. Penerima di HP yang jarang dibuka jauh lebih lengkap                                                         |
| T4  | Grup yang dibisukan, notifikasi grup dimatikan, atau "Tampilkan pratinjau" dimatikan bisa membuat isi tidak tersedia                                                                                                  | Sedang                   | Uji U3 dan M6. Jangan bisukan grup operasional di HP penerima                                                           |
| T5  | Status (heartbeat) mengirim **jumlah** notifikasi semua aplikasi (`posted_total`, `dropped_other_app`). Di HP pribadi ini memperlihatkan seberapa ramai notifikasi pemilik (tanpa isi atau nama aplikasi)             | Rendah                   | Hapus dua angka itu dari heartbeat untuk perangkat non-uji                                                              |
| T6  | Notifikasi sistem WA dihitung sebagai "chat pribadi"                                                                                                                                                                  | Rendah                   | Penghitung terpisah                                                                                                     |
| T7  | **Aturan pemilik:** HP utama adalah HP operasional. Keputusan Tahap 0: jangan dihubungkan sebelum hasil uji disetujui **dan** ada izin tertulis perusahaan. Server juga hanya menerima perangkat uji dan grup `[UJI]` | **Penghalang**           | Butuh keputusan pemilik (lihat di bawah)                                                                                |

## Uji tambahan khusus HP utama (setelah diizinkan)

Gunakan hanya grup uji `[UJI] JETTYFLOW` di WA Business. Grup operasional tidak didaftarkan.

| Uji | Langkah                                                                                         | Hasil yang diharapkan                                                                                             |
| --- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| M1  | Buat grup `[UJI] JETTYFLOW` juga di **WhatsApp Messenger**, lalu kirim pesan ke sana            | Tidak sampai ke JETTYFLOW; "aplikasi lain" bertambah                                                              |
| M2  | Simpan kontak bernama `[UJI] JETTYFLOW` di WA Business, lalu kirim chat pribadi dari kontak itu | Tidak sampai; "chat pribadi" bertambah                                                                            |
| M3  | Kirim pesan ke grup uji WA Business                                                             | Sampai; halaman Perangkat menunjukkan grup "ID terkunci" (membuktikan ID `…@g.us` tersedia)                       |
| M4  | Buka grup uji di layar, lalu minta orang lain mengirim pesan                                    | Catat: tertangkap atau tidak (diperkirakan tidak)                                                                 |
| M5  | Saat WhatsApp Web/Desktop WA Business aktif dan dipakai, minta orang lain mengirim pesan        | Catat hasilnya                                                                                                    |
| M6  | Matikan "Tampilkan pratinjau" di WA Business, lalu kirim pesan                                  | Catat: isi tersedia atau tidak                                                                                    |
| M7  | Kirim pesan **dari** HP utama ke grup uji                                                       | Tidak tertangkap (T2), sebagai bukti keterbatasan                                                                 |
| M8  | Pakai HP seperti biasa selama 1 hari                                                            | Catat persen baterai aplikasi (Pengaturan → Baterai), dan pastikan tidak ada pesan terkirim atau terbaca otomatis |

Ditambah uji U1–U10 dari `android-penerima.md`.

## Keputusan yang dibutuhkan

1. **Pemakaian HP utama** (T7). Ini membatalkan sebagian keputusan Tahap 0 ("HP cadangan", "jangan hubungkan HP operasional sebelum hasil uji disetujui dan ada izin tertulis perusahaan"). Pilihan:
   - (a) tunggu HP cadangan (disarankan);
   - (b) uji di HP utama **hanya** dengan grup `[UJI]`, tanpa grup operasional, setelah Anda menyatakan persetujuan tertulis;
   - (c) grup operasional, yang butuh izin tertulis perusahaan dan migration.
2. **T1**: apakah migration untuk mewajibkan ID grup setelah terkunci boleh disiapkan (diuji lokal dulu)?
3. Persyaratan Tahap 3 dan seterusnya yang terpotong.
