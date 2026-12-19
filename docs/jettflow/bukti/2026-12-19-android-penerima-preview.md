# Bukti: JETTYFLOW Penerima, uji ujung-ke-ujung di Preview (19-12-2026)

Lingkungan: Worker Preview yang hidup (`https://jettyflow-preview.adriansyahagil97.workers.dev`, dev
`38296c0`) dan database Preview `zlwlfngsjnwqhcwslggn`. Produksi tidak disentuh.

Perangkat yang dipakai bukan HP. Ini skrip `android-e2e/proof.mjs` yang mengirim permintaan **persis seperti
aplikasi**: badan JSON yang sama dan tanda tangan HMAC yang sama (vektor tanda tangan Kotlin, TypeScript, dan
database diuji sama). Skrip ini membuktikan jalur server dan pengaman sisi server. Gerbang privasi di HP
dibuktikan oleh tes Android (`NotificationFilterTest`, 23/23 lulus). Perilaku WhatsApp di HP sungguhan belum
diuji (lihat protokol di `../android-penerima.md`).

## Langkah

1. Migration usulan `0007` diterapkan ke database Preview **dua kali**: keduanya HTTP 201 tanpa error.
   - Hak akses yang terbukti: `anon` hanya bisa `ingest_device_pair`, `ingest_device_config`, dan
     `ingest_device_push`.
   - Tabel `ingest_device_secrets` tidak bisa dibaca `anon` maupun `authenticated`.
2. Sebagai Administrator: `ingest_device_create('[UJI] Bukti uji otomatis (skrip)', 'AUTO')`, lalu tambah
   grup `[UJI] JETTYFLOW BUKTI`.
   - Menambah grup `Grup Operasional Asli` ditolak dengan **`TEST_GROUP_REQUIRED`**.
3. Skrip memasangkan perangkat lewat `/api/device/pair` dan mengirim 8 item ke `/api/device/push`.
   - Teks pesan yang tidak boleh tersimpan diberi penanda `RAHASIA-...`.

## Hasil dari Worker

```
pair                               {"status":200,"ok":true,"device_id":"c701b264-…","secret":"(hidden, 32 bytes)"}
config                             {"status":200,"mode":"AUTO","groups":["[UJI] JETTYFLOW BUKTI"]}
push status                        200
  item m-allowed                   {"status":"PROCESSED"}            grup diizinkan, laporan ARV
  item m-private                   {"status":"REJECTED_NOT_GROUP"}   chat pribadi (judul dibuat sama dengan grup)
  item m-othergroup                {"status":"REJECTED_GROUP"}       grup lain
  item m-renamed                   {"status":"REJECTED_GROUP"}       grup lain yang diganti nama menjadi nama yang diizinkan
  item m-chatter                   {"status":"PROCESSED"}            obrolan biasa: disimpan, tidak ada event
  item g-1                         {"status":"OK"}                   laporan celah grup diizinkan
  item g-2                         {"status":"OK"}                   laporan celah grup lain
  item h-1                         {"status":"OK"}                   laporan status (dengan kunci terlarang)
same message again                 ["DUPLICATE"]
replayed request                   {"status":409,"error":"REPLAYED_REQUEST"}
wrong signature                    {"status":401,"error":"UNAUTHORIZED"}
10-minute-old request              {"status":401,"error":"STALE_REQUEST"}
body changed after signing         {"status":401,"error":"UNAUTHORIZED"}
```

## Hasil di database

**Chat pribadi dan grup lain tidak tersimpan di mana pun.** Seluruh tabel di skema `public`, `auth`, dan
`storage` diperiksa (67 tabel) untuk teks `RAHASIA`. Hasilnya: **0 tabel**. Ini termasuk teks laporan status
`phone_number`/`contacts` yang sengaja dikirim.

**Yang tersimpan** hanya 2 pesan grup diizinkan:

| Kolom                           | Pesan 1                                                                         | Pesan 2                     |
| ------------------------------- | ------------------------------------------------------------------------------- | --------------------------- |
| channel / source_type / is_test | ANDROID / GROUP / true                                                          | ANDROID / GROUP / true      |
| chat_label, sender_label        | `[UJI] JETTYFLOW BUKTI`, `UJI Operator`                                         | sama                        |
| raw_text                        | `[UJI] JETTY 1⏎BBA⏎TB UJI TB 08⏎BG UJI BG 08⏎19-12-2026⏎09:15 Arrival at Jetty` | `[UJI] siap, terima kasih`  |
| hasil                           | PROCESSED, `applied: 1` (ARV)                                                   | PROCESSED, `no_event: true` |

**Aktivitas dibuat otomatis oleh aturan database:**

- **Tongkang:** UJI BG 08 / UJI TB 08
- **Perusahaan dan jetty:** BBA, Jetty 1
- **Nomor:** `NOM-BBA-202612-003`, `JF-BBA-JETTY 1-20261219-0003`
- **Status:** ACTIVE
- **Event:** ARV 19-12-2026 09:15 WITA, ditautkan ke pesan asli (`message_id`), kutipan bukti
  `09:15 Arrival at Jetty`

Timeline dan Daily Activity Report membaca event ini.

**Pengaman lain:**

- **ID grup dikunci** pada `120363000000000088@g.us` sejak pesan pertama, sehingga grup bernama sama dengan
  ID lain ditolak.
- **Catatan perangkat:**
  - celah grup diizinkan tersimpan beserta judulnya;
  - celah grup lain **tanpa** judul;
  - laporan status hanya `captured`, `queue_size`, `app_version` (kunci terlarang dibuang);
  - item yang ditolak dicatat sebagai **angka saja** (`not_group: 1, not_allowed_group: 2`).

## Cabut akses dan hapus data uji

| Langkah                        | Hasil                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Hapus data uji sebelum dicabut | ditolak: `REVOKE_FIRST`                                                                                 |
| Cabut akses                    | perangkat `REVOKED`, kunci 0, grup 0                                                                    |
| Kirim lagi dengan kunci lama   | **401 `UNAUTHORIZED`**                                                                                  |
| Hapus data uji                 | `messages 2, activities 1, events 1, review_tasks 0, device_events 4`                                   |
| Setelahnya                     | pesan perangkat 0, aktivitas UJI BG 08 hilang; total kembali seperti sebelum uji (8 pesan, 3 aktivitas) |

Catatan perangkat yang tersisa: GROUP, PAIRED, REVOKED, DATA_DELETED (jejak siapa dan kapan).

Audit Log tetap memuat jejak INSERT dan DELETE aktivitas uji, event, dan riwayat jetty-nya. Audit Log memang
tidak bisa dihapus. Isi pesan lengkap tidak masuk Audit Log.

## Pemeriksaan lain pada versi ini

- **Web:** 161/161 tes Vitest, `tsc` bersih, prettier dan eslint bersih untuk file yang berubah, `bun run build`
  berhasil.
- **Android:** 23/23 tes JVM dan lint rilis "No issues found".
  - APK `0.1.0-uji`: hanya izin INTERNET, ACCESS_NETWORK_STATE, RECEIVE_BOOT_COMPLETED.
  - Tidak `debuggable` dan ditandatangani kunci uji (sertifikat `CN=JETTYFLOW Penerima UJI`).
- **Database lokal (PostgreSQL 16, sekali pakai):**
  - `dbtest_device` 49/49
  - `dbtest` 80/80
  - `dbtest_intake` 59/59
  - `dbtest_review` 23/23
  - `0007` dua kali tanpa error
