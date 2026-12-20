# Tahap 1 — Pengerasan pembaca pesan (rules-v2)

Tanggal: 20-12-2026. Branch: `dev`. Tidak ada migration, tidak ada perubahan skema, AI tetap mati.
Semua pesan uji bertanda `[UJI]` dan sintetis; belum ada pesan WhatsApp asli yang diuji.

## Yang diubah

| File                                        | Isi                                                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/lib/intake/rules-reader.ts`            | Pembaca `rules-v2` (lihat aturan di bawah)                                                          |
| `src/lib/intake/pipeline.ts`                | Pengaman nama tongkang mirip (`markLookAlikeBarges`), daftar aktivitas aktif dari database          |
| `src/lib/device/ingest-server.ts`           | Jalur Android memakai waktu kirim pesan dan pengaman yang sama; ARV dari jalur ini selalu ke Review |
| `src/test/intake-parser-regression.test.ts` | 90 kasus audit + kasus kritis Tahap 1 + nama mirip                                                  |
| `docs/jettflow/db-tests/parser_pipeline.ts` | Uji pesan → database lokal sementara → Daily Activity Report                                        |

## Aturan pembaca yang sekarang berlaku

- **Rencana, perkiraan, koreksi** (ETA/ETB/ETC/ETD, estimasi, perkiraan, rencana, plan, next, akan, nanti,
  target, kemungkinan, prediksi, batal, tidak jadi, koreksi, ralat, revisi, bukan), juga baris di bawah judul
  rencana: tidak pernah menjadi kejadian. Jenisnya UNKNOWN supaya Review tidak bisa menyetujuinya
  sebagai kejadian aktual dengan satu ketukan.
- **Belum/menunggu/antre/standby**: bukan kejadian. Untuk Stop Loading, kata-kata ini dibaca sebagai alasan
  bila letaknya sesudah kata "Stop Loading".
- **Kalimat tanya** (diakhiri "?"): bukan kejadian.
- **ARV**: harus ada Jetty. Anchorage, muara, labuh, buoy dan "tiba di <bukan jetty>" masuk Review.
- **Lepas sandar / lepas tali**: CSOF hanya jika baris menyebut Jetty; selain itu Review. "Lepas sandar"
  tidak pernah dibaca sebagai A/S.
- **Angka draft** (FWD/MD/AFT/depan/tengah/belakang, angka + satuan) tidak pernah dibaca sebagai jam.
- **Jam**: `7.30 malam`/`7:30 PM` = 19:30, `7.30 pagi`/`AM` = 07:30, `0730` di awal baris. Jam satu digit
  tanpa pagi/malam, keterangan yang bertentangan, rentang jam, atau dua jam dalam satu kalimat masuk Review.
- **Tanggal**: 19-12-2026, 19/12/2026, 19.12.2026, 19 Desember 2026 (juga singkatan bulan). Tahun dua digit,
  tanggal tidak valid, dua tanggal berbeda, atau kemarin/besok/semalam masuk Review. Tanggal yang tidak
  terbaca tidak pernah diganti dengan tanggal pesan.
- **Waktu kirim**: tanggal dan jam tertulis yang lebih lambat dari waktu kirim pesan masuk Review.
- **Perusahaan**: BBA, BC, "Berau Bara Abadi", "Berau Coal", atau kode nomor sandar. HUJAN dan kata alasan
  lain tidak pernah dibaca sebagai perusahaan. Dua perusahaan dalam satu baris masuk Review.
- **Jetty**: Jetty 1/2, J1/J2, Jetty I/II, dermaga. Dua Jetty dalam satu baris masuk Review.
- **Nama tongkang/tug**: label BG/Tongkang/Barge dan TB/Tug/Tugboat.
- **Nama mirip**: "UJI BG31" atau "UJI BG 031" di samping aktivitas aktif "UJI BG 31" masuk Review dan tidak
  digabung otomatis. Bila daftar aktivitas aktif tidak dapat dibaca, tidak ada ARV yang dibuat otomatis.
- **Alasan Stop** disimpan sesuai kalimat sumber, termasuk kata penghubungnya ("due to heavy rain").
- **Gunung**: "Gunung ke 3", "gunung 3", "Gn 3". Tidak pernah dikarang.
- **Beberapa kejadian dalam satu baris** ("07:30 alongside, 07:35 HCI") dipisah per kejadian.
- Kata yang ditambahkan: Along side, Alongsite, Arival, Cast of, C/O, Start loading, Mulai loading, Selesai
  loading, Finish loading, Muat lagi, Lanjut loading, Loading continue, Loading stop, Stop load, Loding,
  Commance, Compleate, IDS.

## Hasil uji

- Vitest: 303/303 lulus (sebelumnya 161; tambahan 142 tes).
- Pembaca pada 90 kasus audit: tidak ada lagi yang salah tercatat otomatis (sebelumnya 17 SALAH dan 9 SALAH-DETAIL).
- Database lokal sementara (`parser_pipeline.ts`): 71/71 lulus. Skenario yang sama dengan pembaca lama:
  53 lulus, 17 gagal (A/S dari "belum sandar" memakai BC-12-04, ETA terlambat membuat aktivitas, ARV tanpa
  Jetty membuat aktivitas, "7.30 malam" terbaca 07:30, lepas sandar terbaca A/S).

## Keterbatasan yang tersisa

1. Belum ada pesan WhatsApp asli; semua uji memakai pesan sintetis `[UJI]`.
2. Jalur Android (Worker) tidak bisa membaca daftar aktivitas, jadi ARV dari HP penerima selalu masuk Review.
3. Stop Loading yang sama dengan huruf besar/kecil berbeda menjadi Review "konflik", bukan duplikat
   (aman, tidak tercatat dua kali). Perbaikan penuh perlu aturan database baru (0008) dengan persetujuan.
4. Pengaman di sisi database (waktu kirim, nama mirip, ARV tanpa Jetty) masih di kode aplikasi; pembaca lain
   (misalnya AI nanti) juga harus melewati `runIntake` agar ikut terlindungi. Memindahkannya ke database
   perlu migration 0008 dengan persetujuan.
5. Salah ketik di luar daftar (misalnya "Alongsde") masuk Review, bukan ditebak.
