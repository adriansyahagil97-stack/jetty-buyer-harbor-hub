# Bukti uji: pesan masuk → event tersimpan → Daily Activity Report (Preview)

- Tanggal: 19-12-2026
- Database: **Preview** `zlwlfngsjnwqhcwslggn` (bukan produksi). Migration usulan `0005` diterapkan di sini saja.
- Data: **DATA UJI**. Semua pesan diawali `[UJI]`, bertanda `is_test = true`, grup `UJI GRUP BUKTI`, dan memakai
  nama tongkang `UJI BG 02` / `UJI TB 02`. Ini bukan kejadian operasional nyata.
- Cara: skrip `intake-e2e-preview.ts` menjalankan kode aplikasi yang sama dengan halaman Pesan Masuk
  (`runIntake` + pembaca aturan `rules-v1`). Setiap panggilan database berjalan sebagai akun Administrator
  pemilik di Preview (peran `authenticated`), jadi aturan izin sama dengan di browser.
- Pembaca AI **tidak dipakai** (mati, menunggu persetujuan biaya).
- Akibat di Preview: satu aktivitas uji `UJI BG 02` di Jetty 1 dengan nomor sandar `BBA-12-31` (penghitung
  sandar BBA Desember di Preview naik dari 30 ke 31).

Catatan: saat uji ini, keterangan "Nama tongkang tidak disebut" masih menampilkan `1`. Setelah uji, keterangannya
diperjelas menjadi `Jetty 1` (perubahan teks saja).

## Keluaran asli skrip

```text
=== 1. PESAN MASUK -> HASIL (runIntake + rules-v1, database Preview) ===

[arrival] "19-12-2026 | 08:00 Arrival at Jetty"
  pesan ea21e88b  duplikat-pesan=false  status=PROCESSED
  - APPLIED   ARV              2026-12-19 08:00

[alongside] "*19-12-2026* | 08:30 Alongside"
  pesan e8a58ff7  duplikat-pesan=false  status=PROCESSED
  - APPLIED   AS               2026-12-19 08:30

[alongside] "*19-12-2026* | 08:30 Alongside"
  pesan e8a58ff7  duplikat-pesan=true  status=PROCESSED
  - APPLIED   AS               2026-12-19 08:30

[alongside-again] "[UJI] BG UJI BG 02 sandar 08:30 | 19-12-2026"
  pesan 117907b4  duplikat-pesan=false  status=PROCESSED
  - DUPLICATE AS               2026-12-19 08:30

[stop-continue] "10:15 Stop Loading Hujan Deras | 10:50 Continue Loading Gunung ke 2"
  pesan c8439396  duplikat-pesan=false  status=PROCESSED
  - APPLIED   STOP_LOADING     2026-12-19 10:15
  - APPLIED   CONTINUE_LOADING 2026-12-19 10:50

[no-barge] "19-12-2026 | 11:30 Stop Loading conveyor"
  pesan 816dcddd  duplikat-pesan=false  status=NEEDS_REVIEW
  - REVIEW    STOP_LOADING     2026-12-19 11:30  alasan: TONGKANG_TIDAK_DISEBUT(1)

[conflict] "19-12-2026 | 09:00 Alongside"
  pesan d01d2a46  duplikat-pesan=false  status=NEEDS_REVIEW
  - REVIEW    AS               2026-12-19 09:00  alasan: KONFLIK_DENGAN_DATA_TERSIMPAN(tersimpan 19-12-2026 08:30)

[finish] "14:10 Final Draft | 14:30 Cast Off"
  pesan 37096a84  duplikat-pesan=false  status=PROCESSED
  - APPLIED   COMP             2026-12-19 13:40
  - APPLIED   FINAL_DRAFT      2026-12-19 14:10
  - APPLIED   CSOF             2026-12-19 14:30

=== 2. ISI DATABASE SETELAHNYA ===
Aktivitas: {
  id: "7b75e30f-7188-4169-a072-03a90cf59f13",
  bg_name: "UJI BG 02",
  tb_name: "UJI TB 02",
  status: "ACTIVE",
  berthing_code: "BBA-12-31",
  reference_code: "JF-BBA-JETTY 1-20261219-0002",
  buyer: "BERAU BARA ABADI",
  jetty: 1,
}

Event tersimpan (sumber AI = dari pesan, AUTO = dihitung aturan dari A/S):
  2026-12-19 08:00  ARV              AI       bukti: "08:00 Arrival at Jetty"
  2026-12-19 08:30  AS               AI       bukti: "08:30 Alongside"
  2026-12-19 08:35  HCI_IDS          AUTO     bukti: null
  2026-12-19 08:40  COMM             AUTO     bukti: null
  2026-12-19 10:15  STOP_LOADING     AI     Hujan Deras  bukti: "10:15 Stop Loading Hujan Deras"
  2026-12-19 10:50  CONTINUE_LOADING AI     Gunung 2  bukti: "10:50 Continue Loading Gunung ke 2"
  2026-12-19 13:40  COMP             AI       bukti: "13:40 Completed Loading"
  2026-12-19 14:10  FINAL_DRAFT      AI       bukti: "14:10 Final Draft"
  2026-12-19 14:30  CSOF             AI       bukti: "14:30 Cast Off"

Pesan & bacaan: {
  pesan: 7,
  pesan_uji: 7,
  hasil_baca_tersimpan: 7,
  pesan_terhubung_ke_aktivitas: 5,
}

Review Queue (dari pesan uji ini):
  OPEN STOP_LOADING  "11:30 Stop Loading conveyor"  kandidat=1  [{"code":"TONGKANG_TIDAK_DISEBUT","detail":"1"}]
  OPEN AS  "09:00 Alongside"  kandidat=1  [{"code":"KONFLIK_DENGAN_DATA_TERSIMPAN","detail":"tersimpan 19-12-2026 08:30"}]

Pesan asli tidak bisa diubah:
  ditolak: {"message":"Failed to run sql query: ERROR:  42501: MESSAGE_IMMUTABLE\nCONTEXT:  PL/pgSQL function protect_message_original() line 15 at RAISE\n"}

=== 3. DAILY ACTIVITY REPORT (dibentuk dari event yang tersimpan) ===
DAILY ACTIVITY  BERAU BARA ABADI
--------------------------------------------
BARGE BBA-12-31
JETTY 1
COB :
-------------------------------------
DATE : 19-12-2026
SHIFT :
-------------------------------------
TB : UJI TB 02
BG : UJI BG 02
-------------------------------------
*-ARV : 08:00 / 19-12-2026*
*-A/S : 08:30 / 19-12-2026*
*-COMM : 08:40 / 19-12-2026*
*-COMP : 13:40 / 19-12-2026*
*-FINAL DRAFT : 14:10 / 19-12-2026*
*-CSOF : 14:30 / 19-12-2026*

*=====REMARK=====*
Sabtu, 19-12-2026
08:35 HCI & IDS
10:15 Stop Loading Hujan Deras
10:50 Continue Loading Gunung ke 2

TEMPERATURE :
DRAFT
FWD : -
MD : -
AFT : -

*=====MASTER JETTY=====*
*(PT. SEN)*

```

## Cara membaca hasil

| Pesan                                                  | Yang terjadi                                                                                | Kenapa                                                                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Kedatangan 08:00                                       | Aktivitas baru dibuat (ARV)                                                                 | Tongkang, perusahaan, jetty, tanggal, dan jam tertulis jelas                                                        |
| Sandar 08:30                                           | A/S tercatat; nomor sandar BBA-12-31; HCI & IDS 08:35 dan COMM 08:40 dibuat aturan (`AUTO`) | Perhitungan oleh aturan database, bukan oleh pembaca                                                                |
| Pesan sandar yang sama ditempel lagi                   | Tidak dibaca ulang; hasil lama ditampilkan                                                  | Pesan sama (isi + waktu kirim) dikenali sebagai duplikat                                                            |
| "sandar 08:30" dari pesan lain                         | Duplikat, tidak dicatat dua kali                                                            | Event A/S jam yang sama sudah ada; pesan ditautkan sebagai bukti tambahan                                           |
| Stop 10:15 (Hujan Deras), Continue 10:50 (Gunung ke 2) | Keduanya tercatat                                                                           | Alasan dan nomor Gunung tertulis di pesan                                                                           |
| Stop 11:30 tanpa nama tongkang                         | Masuk Review Queue                                                                          | Tidak mengarang tongkang; aktivitas di Jetty 1 disimpan sebagai kandidat                                            |
| Alongside 09:00                                        | Masuk Review Queue                                                                          | Bertentangan dengan A/S 08:30 yang tersimpan; data lama tidak ditimpa                                               |
| COMP 13:40, Final Draft 14:10, Cast Off 14:30          | Ketiganya tercatat (Cast Off disimpan sebagai CSOF)                                         | Sesuai aturan event                                                                                                 |
| Ubah teks pesan asli                                   | Ditolak `MESSAGE_IMMUTABLE`                                                                 | Pesan asli adalah bukti dan dikunci oleh database                                                                   |
| Laporan                                                | Dibentuk dari event yang tersimpan                                                          | Stop/Continue/HCI muncul di REMARK; status aktivitas tetap Aktif ("Tandai selesai" masih manual, keputusan terbuka) |
