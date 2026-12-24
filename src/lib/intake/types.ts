import { z } from "zod";

// Shared shapes of the message intake. A channel (paste, Android share, WhatsApp, chat export)
// turns what it receives into an InboundMessage; a reader turns the message into ExtractionItems;
// the database (apply_message_extraction, migration 0005) decides what is recorded.

export const INTAKE_CHANNELS = ["PASTE", "WHATSAPP", "SHARE", "EXPORT", "ANDROID"] as const;
export type IntakeChannel = (typeof INTAKE_CHANNELS)[number];

export const SOURCE_TYPES = ["GROUP", "OPERATOR", "MASTER_LOADING", "SURVEYOR", "OTHER"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const SOURCE_TYPE_LABELS: Record<SourceType, string> = {
  GROUP: "Grup operasional",
  OPERATOR: "Operator",
  MASTER_LOADING: "Master Loading / Master Jetty",
  SURVEYOR: "Surveyor",
  OTHER: "Lainnya",
};

export const MAX_MESSAGE_LENGTH = 8000;

export type InboundMessage = {
  channel: IntakeChannel;
  text: string;
  sentAt: string | null; // ISO instant the message was sent, when known
  sourceType: SourceType;
  chatLabel: string | null;
  senderLabel: string | null;
  isTest: boolean;
  externalId: string | null; // e.g. the WhatsApp message id
};

export const INTAKE_EVENT_TYPES = [
  "ARV",
  "AS",
  "HCI_IDS",
  "COMM",
  "STOP_LOADING",
  "CONTINUE_LOADING",
  "COMP",
  "FINAL_DRAFT",
  "CSOF",
  "UNKNOWN",
] as const;
export type IntakeEventType = (typeof INTAKE_EVENT_TYPES)[number];

// One thing that happened, as written in the message. Values are copied, never computed:
// `time` is "HH:MM" and `date` "YYYY-MM-DD" only when the message states them.
export const extractionItemSchema = z.object({
  event_type: z.enum(INTAKE_EVENT_TYPES),
  time: z.string().nullable(),
  date: z.string().nullable(),
  bg: z.string().nullable(),
  tb: z.string().nullable(),
  buyer: z.string().nullable(),
  jetty: z.string().nullable(),
  berthing_code: z.string().nullable(),
  reason: z.string().nullable(),
  gunung: z.number().int().nullable(),
  confidence: z.enum(["high", "low"]),
  evidence: z.string(), // the exact words of the message this item comes from
  note: z.string().nullable(),
});
export type ExtractionItem = z.infer<typeof extractionItemSchema>;

export const extractionSchema = z.object({ items: z.array(extractionItemSchema) });

export interface MessageReader {
  readonly name: string;
  read(message: InboundMessage): Promise<ExtractionItem[]>;
}

export type IntakeReason = { code: string; detail?: string };
export type ItemOutcome = {
  index: number | null;
  status: "APPLIED" | "DUPLICATE" | "REVIEW";
  event_type?: string | null;
  occurred_at?: string | null; // the recorded (rounded) time, migration 0013
  reported_at?: string | null; // the time as written in the message, before rounding
  replaced_auto_at?: string | null; // the AUTO HCI & IDS / COMM time this report replaced
  activity_id?: string | null;
  event_id?: string | null;
  review_task_id?: string | null;
  reasons?: IntakeReason[];
};
export type IntakeResult = {
  message_id: string;
  reader: string;
  status: "PROCESSED" | "NEEDS_REVIEW";
  items: ItemOutcome[];
  applied: number;
  duplicates: number;
  reviews: number;
  already_processed?: boolean;
};

export const REASON_LABELS: Record<string, string> = {
  BUKTI_TIDAK_ADA_DI_PESAN: "Kutipan bukti tidak ditemukan di pesan",
  NILAI_TIDAK_ADA_DI_PESAN: "Nilai yang dibaca tidak tertulis di pesan",
  JENIS_KEJADIAN_TIDAK_DIKENAL: "Jenis kejadian tidak dikenali",
  KEYAKINAN_RENDAH: "Pembacaan tidak yakin",
  JAM_TIDAK_ADA: "Jam tidak tertulis atau tidak valid",
  TANGGAL_TIDAK_VALID: "Tanggal tidak valid",
  TANGGAL_TIDAK_PASTI: "Tanggal tidak tertulis dan tidak bisa dipastikan",
  WAKTU_DI_MASA_DEPAN: "Waktu kejadian di masa depan",
  WAKTU_SEBELUM_ARV: "Waktu kejadian sebelum ARV",
  PERUSAHAAN_TIDAK_DIKENAL: "Perusahaan tidak dikenali",
  PERUSAHAAN_AMBIGU: "Nama perusahaan cocok dengan lebih dari satu perusahaan",
  PERUSAHAAN_TIDAK_DISEBUT: "Perusahaan tidak disebut (dibutuhkan untuk ARV)",
  PERUSAHAAN_BERBEDA: "Perusahaan berbeda dengan aktivitas tersimpan",
  JETTY_TIDAK_DIKENAL: "Jetty tidak dikenali",
  JETTY_BERBEDA: "Jetty berbeda dengan aktivitas tersimpan (pindah jetty tidak otomatis)",
  AKTIVITAS_TIDAK_DITEMUKAN: "Tidak ada aktivitas aktif untuk tongkang ini",
  AKTIVITAS_SUDAH_DITUTUP: "Aktivitas tongkang ini sudah selesai atau dibatalkan",
  TONGKANG_TIDAK_DISEBUT: "Nama tongkang tidak disebut",
  TB_BERBEDA: "TB berbeda dengan aktivitas tersimpan",
  NOMOR_SANDAR_BERBEDA: "Nomor sandar berbeda dengan yang tersimpan",
  KONFLIK_DENGAN_DATA_TERSIMPAN: "Bertentangan dengan data yang sudah tersimpan",
  ALASAN_STOP_TIDAK_ADA: "Stop Loading tanpa alasan",
  GUNUNG_TIDAK_ADA: "Continue Loading tanpa nomor Gunung",
  GUNUNG_TIDAK_VALID: "Nomor Gunung tidak valid",
  TIDAK_BERWENANG: "Pengirim tidak berwenang mengubah aktivitas ini",
  ATURAN_MENOLAK: "Ditolak oleh aturan JETTYFLOW",
  ITEM_TIDAK_VALID: "Hasil baca tidak valid",
  TIDAK_ADA_KEJADIAN_TERBACA: "Tidak ada kejadian yang terbaca dari pesan",
  PESAN_MUNGKIN_TERPOTONG:
    "Pesan mungkin terpotong di notifikasi HP; periksa pesan aslinya di WhatsApp",
  MODE_BAYANGAN: "Perangkat penerima dalam mode bayangan: semua pesan diperiksa dulu",
  // Reasons from the database reading guard (migration 0008).
  RENCANA_BUKAN_KEJADIAN: "Rencana/perkiraan/koreksi, bukan kejadian aktual",
  BELUM_TERJADI: "Kejadian belum terjadi (belum, menunggu, antre)",
  KALIMAT_TANYA: "Kalimat tanya, bukan laporan kejadian",
  KATA_KEJADIAN_TIDAK_ADA: "Jenis kejadian tidak tertulis di kutipan pesan",
  LEPAS_TANPA_JETTY: "Lepas tanpa keterangan lepas dari Jetty",
  JAM_TIDAK_TERTULIS_DI_BUKTI: "Jam yang dibaca tidak tertulis di kutipan pesan",
  JAM_TIDAK_PASTI: "Jam tidak pasti (tanpa keterangan pagi/malam atau tidak cocok)",
  RENTANG_WAKTU: "Rentang waktu, bukan satu jam kejadian",
  TANGGAL_TIDAK_TERTULIS: "Tanggal yang dibaca tidak tertulis di pesan",
  WAKTU_SESUDAH_PESAN: "Waktu kejadian lebih lambat dari waktu pesan dikirim",
  BUKAN_DI_JETTY: "Tiba di tempat lain, bukan di Jetty",
  JETTY_TIDAK_DISEBUT: "Jetty tidak disebut; aktivitas tidak dibuat otomatis",
  // Reasons from the chronology check (migration 0013, rule BR-T-11).
  HCI_IDS_SEBELUM_AS: "HCI & IDS sebelum A/S: A/S belum tercatat atau lebih lambat",
  HCI_IDS_SESUDAH_COMM: "HCI & IDS tidak sebelum Commenced Loading (COMM)",
  AS_KOREKSI_KONFLIK: "Koreksi A/S bertentangan dengan HCI & IDS / COMM manual atau dari pesan",
  AUTO_TIDAK_SESUAI_AS: "Waktu HCI & IDS / COMM otomatis tidak mengikuti A/S",
  NAMA_TONGKANG_MIRIP: "Nama tongkang mirip dengan tongkang yang sedang aktif",
  ARV_DARI_HP_PERLU_REVIEW: "Kedatangan dari HP penerima selalu diperiksa dulu",
  MODE_BAYANGAN_WAJIB: "HP penerima belum diizinkan mencatat otomatis: semua pesan diperiksa dulu",
  // Migration 0015 (rule BR-T-15): a message with a chronology conflict is held as a whole.
  PESAN_DITAHAN_UTUH: "Ditahan bersama seluruh pesan",
  TEKS_TIDAK_WAJAR:
    "Teks berisi huruf mirip dari aksara lain atau karakter pembalik arah: diperiksa orang",
};

export function reasonLabel(reason: IntakeReason): string {
  const label = REASON_LABELS[reason.code] ?? reason.code;
  return reason.detail ? `${label}: ${reason.detail}` : label;
}
