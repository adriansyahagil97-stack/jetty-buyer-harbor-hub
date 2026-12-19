# Contoh pesan asli (tempat untuk diisi pemilik)

Folder ini menampung **contoh pesan asli** dari grup dan chat operasional. Contoh ini dipakai untuk
mengukur dan memperbaiki pembacaan pesan (pembaca aturan sekarang, pembaca AI nanti). Sampai folder ini
terisi, JETTYFLOW hanya diuji dengan pesan uji bertanda `[UJI]` (`src/lib/intake/sample-messages.ts`).

## Cara mengisi

1. Satu file per pesan atau per percakapan, misalnya `001-laporan-sandar.txt`.
2. Salin teks pesan apa adanya (termasuk tanda `*`, salah ketik, dan singkatan).
3. Di baris paling atas, tulis tanggal dan jam pesan dikirim, misalnya `# dikirim: 19-12-2026 08:31`.
4. Bila tahu, tulis di bawahnya apa yang seharusnya tercatat, misalnya
   `# harus tercatat: A/S 08:30 BG PRIMA SAKTI 31`.
5. Nama orang dan nomor telepon boleh disamarkan. Nama tongkang, TB, jetty, dan jam jangan diubah.

Yang paling berguna: pesan yang biasa, pesan yang membingungkan, pesan yang salah ketik, laporan sandar,
laporan Daily Activity, dan pesan Stop/Continue Loading.

Repository ini privat, tetapi jangan masukkan data yang tidak boleh dilihat orang lain yang punya akses.
