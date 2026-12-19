// TEST DATA ONLY. These messages are written for testing the intake and are not real operations.
// Every message starts with [UJI] and uses the test names "UJI BG ..." / "UJI TB ...".
// Real examples from the field belong in docs/jettflow/contoh-pesan/ (see the README there).

export type SampleMessage = { key: string; title: string; text: string; expect: string };

export const SAMPLE_MESSAGES: readonly SampleMessage[] = [
  {
    key: "arrival",
    title: "Kedatangan (ARV)",
    text: "[UJI] LAPORAN KEDATANGAN\nJETTY 1\nBBA\nTB UJI TB 01\nBG UJI BG 01\n19-12-2026\n08:00 Arrival at Jetty",
    expect: "Aktivitas baru dibuat, ARV 08:00",
  },
  {
    key: "alongside",
    title: "Sandar (A/S)",
    text: "[UJI]\n*JETTY 1*\n*BG UJI BG 01*\n*19-12-2026*\n08:30 Alongside",
    expect: "A/S 08:30, nomor sandar dari aturan, HCI & IDS 08:35, COMM 08:40",
  },
  {
    key: "alongside-again",
    title: "Sandar dikirim ulang",
    text: "[UJI] BG UJI BG 01 sandar 08:30\n19-12-2026",
    expect: "Duplikat: tidak dicatat dua kali",
  },
  {
    key: "stop-continue",
    title: "Stop & Continue Loading",
    text: "[UJI] JETTY 1\nBG UJI BG 01\n19-12-2026\n10:15 Stop Loading Hujan Deras\n10:50 Continue Loading Gunung ke 2",
    expect: "Stop (alasan Hujan Deras) dan Continue Gunung 2 tercatat",
  },
  {
    key: "no-barge",
    title: "Tanpa nama tongkang",
    text: "[UJI] JETTY 1\n19-12-2026\n11:30 Stop Loading conveyor",
    expect: "Masuk Review: tongkang tidak disebut",
  },
  {
    key: "conflict",
    title: "Jam sandar berbeda",
    text: "[UJI] BG UJI BG 01\n19-12-2026\n09:00 Alongside",
    expect: "Masuk Review: bertentangan dengan A/S tersimpan",
  },
  {
    key: "finish",
    title: "Selesai muat sampai Cast Off",
    text: "[UJI] BG UJI BG 01\n19-12-2026\n13:40 Completed Loading\n14:10 Final Draft\n14:30 Cast Off",
    expect: "COMP, FINAL DRAFT, CSOF tercatat",
  },
];
