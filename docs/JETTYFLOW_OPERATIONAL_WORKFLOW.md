# JETTYFLOW — Alur Kerja Operasional

**JETTYFLOW — Jetty Management System**
Dibuat oleh Muhammad Adriansyah Agil Anugrah

Versi 1.0 (20-12-2026). Dokumen ini menggambarkan alur dari pesan masuk sampai laporan final. Aturannya ada di `docs/JETTYFLOW_BUSINESS_RULES.md`, dan kode aturan (`BR-…`) dipakai di diagram. Hal yang belum diputuskan ditandai `OQ-…` dan dijelaskan di `docs/JETTYFLOW_OPEN_PRODUCT_QUESTIONS.md`.

Tanda di diagram:

- **Garis putus-putus** dan kotak berlabel _(belum dibangun)_: bagian ini sudah menjadi aturan bisnis tetapi belum ada di kode. Rinciannya ada di gap analysis.
- Kotak lainnya sudah ada di branch `dev` (commit `ac66fb6`) dan di Preview.

---

## 1. Alur besar: dari pesan sampai laporan final

```mermaid
flowchart TD
    subgraph SUMBER["Sumber pesan"]
        WA["Grup WhatsApp operasional"]
        SUR["Surveyor → Master Loading<br/>(laporan muatan, BR-M-01)"]
    end

    subgraph MASUK["Jalur masuk"]
        PASTE["Tempel pesan<br/>(halaman Pesan Masuk)"]
        SHARE["Bagikan dari WhatsApp Android<br/>(Share Target)"]
        DEV["JETTYFLOW Penerima (Android)<br/>mode REVIEW_ONLY, BR-O-10"]
    end

    WA --> PASTE
    WA --> SHARE
    WA -.-> DEV
    SUR --> WA

    PASTE --> STORE
    SHARE --> STORE
    DEV --> STORE

    STORE["Simpan pesan asli (tidak bisa diubah)<br/>catat waktu terima, cegah pesan ganda<br/>BR-O-01, BR-O-02, BR-O-04"]
    STORE --> READ["Pembaca aturan (rules-v2, tanpa AI)<br/>ambil jenis kejadian, jam, tanggal, BG, TB, jetty, perusahaan<br/>setiap nilai membawa baris bukti, BR-O-03"]
    READ --> GUARD{"Pemeriksaan database<br/>nilai ada di pesan?<br/>bukan ETA/rencana/pertanyaan?<br/>tongkang dan aktivitas jelas?<br/>BR-O-05, BR-O-06"}

    GUARD -- "jelas dan sah" --> APPLY["Catat kejadian<br/>(sumber = pesan)"]
    GUARD -- "sama dengan yang sudah ada" --> DUP["Ditandai GANDA<br/>tidak dicatat dua kali"]
    GUARD -- "ragu / tidak lengkap / bertentangan" --> REVIEW["Review<br/>(Coordinator / Admin)"]

    REVIEW -- "Setujui / Ubah" --> APPLY
    REVIEW -- "Tolak" --> REJ["Ditolak, pesan tetap tersimpan<br/>sebagai bukti"]

    APPLY --> DERIVE["Waktu otomatis<br/>HCI & IDS = A/S + 5, COMM = A/S + 10<br/>BR-T-01, BR-T-02"]
    APPLY -.-> FD["Final Draft = COMP + 5<br/>BR-T-03 (belum dibangun)"]
    DERIVE --> TL["Linimasa aktivitas"]
    FD -.-> TL
    APPLY --> TL

    TL --> DAR["DAR per tongkang<br/>(format asli, BR-R-01)"]
    DAR -.-> DARG["DAR gabungan<br/>filter tanggal / perusahaan / jetty<br/>BR-G-01 (belum dibangun)"]
    TL --> CSOF{"CSOF tercatat?"}
    CSOF -- "ya" --> BS["Barging selesai<br/>BR-S-01"]
    BS -.-> FIN{"Laporan muatan DAN<br/>Final Draft tersedia?<br/>BR-S-03"}
    FIN -. "ya" .-> FINAL["FINAL"]
    FIN -. "belum" .-> WAIT["MENUNGGU FINALISASI<br/>BR-S-04"]
    SUR -.-> LM["Laporan muatan terstruktur<br/>LOT, Cargo MT, Draft FWD/MD/AFT<br/>BR-M-03 (belum dibangun)"]
    LM -.-> FIN
```

---

## 2. Satu pesan, langkah demi langkah

```mermaid
sequenceDiagram
    autonumber
    participant P as Pengguna / Perangkat
    participant W as Worker JETTYFLOW (Cloudflare)
    participant DB as Database (Supabase, RLS)
    participant R as Reviewer (Coordinator / Admin)

    P->>W: Kirim teks pesan (tempel / bagikan / perangkat)
    W->>DB: submit_incoming_message (teks asli, waktu kirim, sumber)
    DB-->>W: id pesan, atau "GANDA" bila teks yang sama sudah ada
    W->>W: Pembaca aturan membaca teks (tanpa AI)
    W->>DB: apply_message_extraction (daftar bacaan + baris bukti)
    DB->>DB: Periksa ulang setiap bacaan terhadap teks asli (migration 0008)
    alt Jelas, sah, dan cocok dengan satu aktivitas
        DB->>DB: Catat kejadian, tautkan ke pesan, hitung waktu otomatis
        DB-->>W: DITERAPKAN
    else Sama dengan kejadian tersimpan
        DB-->>W: GANDA (tidak dicatat lagi)
    else Ragu atau bertentangan
        DB->>DB: Buat tugas Review beserta alasannya
        DB-->>W: REVIEW
        R->>DB: Setujui / Ubah / Tolak (tercatat di riwayat)
    end
```

---

## 3. Siklus hidup aktivitas tongkang

Status yang diminta aturan bisnis ada **tiga jenis** (BR-S, bagian 3), sehingga diagram ini memakai tiga jalur sejajar.

```mermaid
stateDiagram-v2
    direction LR

    state "A. Status proses barging" as A {
        state "Tiba (ARV)" as ARV
        state "Sandar (A/S)" as AS
        state "Muat berjalan (COMM)" as LOAD
        state "Muat berhenti (Stop Loading)" as STOP
        state "Muat selesai (COMP)" as COMP
        state "Barging selesai (CSOF)" as CSOF
        [*] --> ARV
        ARV --> AS
        AS --> LOAD
        LOAD --> STOP: Stop Loading
        STOP --> LOAD: Continue Loading
        LOAD --> COMP
        COMP --> CSOF
    }

    state "B. Kelengkapan laporan" as B {
        state "Laporan muatan: belum / tersedia" as LMB
        state "Final Draft: belum / tersedia" as FDB
    }

    state "C. Finalisasi" as C {
        state "Sebelum CSOF (OQ-01)" as PRE
        state "MENUNGGU FINALISASI" as WAITF
        state "FINAL" as FINALS
        [*] --> PRE
        PRE --> WAITF: CSOF ada, syarat belum lengkap
        PRE --> FINALS: CSOF ada, kedua syarat tersedia
        WAITF --> FINALS: laporan muatan DAN Final Draft tersedia
    }
```

Catatan:

- _Dibatalkan_ adalah status yang sudah ada untuk aktivitas yang batal. Status ini tidak digambar karena aturan barunya tidak mengubahnya.
- Apakah FINAL boleh tercapai sebelum CSOF belum diputuskan (OQ-01). Apakah FINAL otomatis atau dikonfirmasi orang juga belum diputuskan (OQ-02).
- CSOF **tidak** sama dengan FINAL (BR-S-02).

---

## 4. Waktu otomatis dan koreksi

```mermaid
flowchart LR
    AS["A/S<br/>(dari pesan atau input berwenang)"] --> H["HCI & IDS = A/S + 5 menit"]
    AS --> C["COMM = A/S + 10 menit"]
    COMP["COMP<br/>(dari pesan atau input berwenang)"] -.-> F["Final Draft = COMP + 5 menit<br/>(belum dibangun, OQ-07)"]

    K1["Koreksi jam A/S"] --> R1{"Turunan masih otomatis?"}
    R1 -- "ya" --> M1["Ikut bergeser<br/>(tercatat di riwayat)"]
    R1 -- "sudah diubah orang" --> M2["Tetap, tidak ditimpa"]
```

- Kejadian sumber (A/S, COMP) **tidak pernah** dibuat otomatis (BR-T-06).
- Turunan harus dapat ditelusuri ke sumbernya (BR-T-05).

---

## 5. Siklus Stop / Continue Loading

```mermaid
flowchart TD
    S["Pesan: Stop Loading / No Loading Activity / P5M / P2H"] --> Q1{"Muat benar-benar berhenti?<br/>(BR-L-07, BR-L-08)"}
    Q1 -- "jelas" --> REC1["Catat Stop Loading<br/>alasan sesuai pesan (BR-L-03)"]
    Q1 -- "ragu" --> RV["Review"]
    C["Pesan: Continue Loading"] --> Q2{"Ada Stop yang masih terbuka<br/>dan urutannya jelas?"}
    Q2 -- "ya" --> REC2["Catat Continue Loading<br/>Gunung bila ada (BR-L-04, OQ-08)"]
    Q2 -- "tidak jelas" --> RV
    REC1 --> PAIR["Pasangan Stop → Continue = satu siklus<br/>siklus baru tidak menimpa yang lama (BR-L-02)"]
    REC2 --> PAIR
    PAIR --> DT["Downtime dihitung hanya bila<br/>pasangan jelas dan kedua jam valid (BR-L-05)"]
```

---

## 6. Laporan muatan (target)

```mermaid
flowchart LR
    SV["Surveyor"] --> ML["Master Loading"] --> OPS["Grup operasional"] --> JF["JETTYFLOW: simpan pesan asli"]
    JF -.-> X{"Baca LOT, Jetty, BG, TB, Cargo MT,<br/>Draft FWD / MD / AFT, surveyor, waktu"}
    X -. "cocok dengan satu aktivitas" .-> SAVE["Simpan laporan muatan<br/>nilai kosong tetap kosong (BR-M-04)"]
    X -. "ambigu / tidak cocok" .-> RV["Review (BR-M-06)"]
    SAVE -.-> FIN["Syarat finalisasi nomor 1 (BR-S-03)"]
```

Saat ini pembaca pesan **belum** membaca laporan muatan. Pesan seperti itu masuk Review sebagai "tidak ada kejadian terbaca". COB dan draft masih diisi manual. Lihat gap analysis.

---

## 7. Review

```mermaid
flowchart LR
    T["Tugas Review<br/>(alasan dalam bahasa sederhana)"] --> D{"Keputusan Coordinator / Admin"}
    D -- "Setujui" --> A["Bacaan dicatat apa adanya"]
    D -- "Ubah" --> E["Dicatat dengan koreksi<br/>catatan wajib diisi"]
    D -- "Tolak" --> X["Tidak dicatat<br/>catatan wajib diisi"]
    A --> L["Riwayat (audit): siapa, kapan, apa"]
    E --> L
    X --> L
```

---

## 8. DAR gabungan (target)

```mermaid
flowchart TD
    F["Filter: tanggal · perusahaan (Semua/BBA/BC) · jetty (Semua/1/2)"] -.-> Q["Pilih aktivitas untuk tanggal itu (OQ-14)"]
    Q -.-> G1["BBA - Jetty 1"]
    Q -.-> G2["BBA - Jetty 2"]
    Q -.-> G3["BC - Jetty 1"]
    Q -.-> G4["BC - Jetty 2"]
    G1 -.-> OUT["Satu halaman, setiap DAR dalam format asli (BR-G-03)"]
    G2 -.-> OUT
    G3 -.-> OUT
    G4 -.-> OUT
```

Seluruh diagram ini belum dibangun. Saat ini DAR hanya ada per tongkang, di tab "Laporan" pada detail aktivitas.
