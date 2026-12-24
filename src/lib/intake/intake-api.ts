import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { activityErrorMessage } from "@/lib/activities";
import { runIntake, supabaseIntakeStore, type IntakeOutcome } from "@/lib/intake/pipeline";
import { rulesReader } from "@/lib/intake/rules-reader";
import type {
  ExtractionItem,
  InboundMessage,
  IntakeReason,
  IntakeResult,
} from "@/lib/intake/types";

// Browser side of the intake for pasted and shared messages. The generated database types predate
// migration 0005, so this module uses an untyped view of the same client (as activity-api.ts does).
const db = supabase as unknown as SupabaseClient;

// The AI reader is not used here: it runs only on the server, only after the owner approves the
// cost, and then only for what the rules could not read (see claude-reader.ts).
export function submitMessage(message: InboundMessage): Promise<IntakeOutcome> {
  return runIntake(supabaseIntakeStore(db), rulesReader, message);
}

export type MessageRow = {
  id: string;
  channel: string;
  source_type: string;
  raw_text: string;
  received_at: string;
  sent_at: string | null;
  chat_label: string | null;
  is_test: boolean;
  reader: string | null;
  processing_status: string;
  processing_error: string | null;
  // Result without review details (migration 0010); the full result is for Administrator and
  // Coordinator only, through the Review Queue.
  processing_outcome: IntakeResult | null;
};

export const recentMessagesQuery = () =>
  queryOptions({
    queryKey: ["intake", "recent"],
    queryFn: async (): Promise<MessageRow[]> => {
      const { data, error } = await db
        .from("incoming_messages")
        .select(
          "id, channel, source_type, raw_text, received_at, sent_at, chat_label, is_test, reader, processing_status, processing_error, processing_outcome",
        )
        .order("received_at", { ascending: false })
        .limit(20);
      if (error) throw new Error(error.message || "Pesan masuk gagal dimuat.");
      return (data ?? []) as MessageRow[];
    },
  });

export type ReviewRow = {
  id: string;
  message_id: string;
  activity_id: string | null;
  reasons: IntakeReason[];
  candidate_activity_ids: string[];
  item_index: number | null;
  proposed_item: Partial<ExtractionItem> | null;
  status: string;
  created_at: string;
  // Migration 0015: the readings of one message held as a whole share a group and are decided together.
  // Absent while 0015 is not applied (the query asks for all columns, so it works either way).
  review_group?: string | null;
  message: Pick<MessageRow, "raw_text" | "sent_at" | "chat_label" | "is_test" | "channel"> | null;
};

export const openReviewsQuery = () =>
  queryOptions({
    queryKey: ["review", "open"],
    queryFn: async (): Promise<ReviewRow[]> => {
      const { data, error } = await db
        .from("review_tasks")
        .select("*, message:incoming_messages(raw_text, sent_at, chat_label, is_test, channel)")
        .eq("status", "OPEN")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message || "Review Queue gagal dimuat.");
      return (data ?? []) as unknown as ReviewRow[];
    },
  });

// ---------- Review decisions (migration 0006) ----------
export type ReviewDecision = "APPROVE" | "EDIT" | "REJECT";

const REVIEW_ERRORS: [string, string][] = [
  ["REVIEW_ALREADY_DECIDED", "Item ini sudah diputuskan oleh orang lain. Muat ulang halaman."],
  ["NOTE_REQUIRED", "Tulis alasan (minimal 3 huruf)."],
  ["DATE_REQUIRED", "Tanggal kejadian tidak diketahui. Pakai Ubah dan isi tanggalnya."],
  ["DATE_INVALID", "Tanggal tidak valid."],
  ["TIME_REQUIRED", "Jam kejadian wajib diisi (JJ:MM)."],
  ["TIME_IN_FUTURE", "Waktu kejadian tidak boleh di masa depan."],
  ["ACTIVITY_REQUIRED", "Pilih aktivitas tongkang."],
  ["BEFORE_ARRIVAL", "Waktu kejadian lebih awal dari ARV aktivitas ini."],
  ["BUYER_REQUIRED", "Pilih perusahaan."],
  ["JETTY_REQUIRED", "Pilih jetty."],
  ["GUNUNG_INVALID", "Nomor Gunung harus angka."],
  ["ITEM_REQUIRED", "Isi data kejadian."],
  ["FORBIDDEN", "Hanya Administrator atau Coordinator yang dapat memutuskan."],
  // Migration 0015: whole-message review.
  ["REVIEW_PESAN_UTUH", "Pesan ini harus diputuskan utuh: tentukan semua barisnya sekaligus."],
  [
    "REVIEW_PESAN_TIDAK_LENGKAP",
    "Setiap baris pesan ini harus diberi keputusan. Muat ulang halaman.",
  ],
  ["DECISIONS_INVALID", "Keputusan tidak lengkap. Muat ulang halaman."],
];

export function reviewErrorMessage(message: string): string {
  for (const [code, text] of REVIEW_ERRORS) if (message.includes(code)) return text;
  return activityErrorMessage(message);
}

export async function resolveReview(input: {
  taskId: string;
  decision: ReviewDecision;
  note: string | null;
  activityId: string | null;
  item: Record<string, unknown> | null;
}): Promise<{ status: string; activity_id?: string; event_id?: string }> {
  const { data, error } = await db.rpc("resolve_review_task", {
    p_task_id: input.taskId,
    p_decision: input.decision,
    p_note: input.note,
    p_activity_id: input.activityId,
    p_item: input.item,
  });
  if (error) throw new Error(reviewErrorMessage(error.message));
  return data as { status: string; activity_id?: string; event_id?: string };
}

// A message held as a whole (migration 0015): its open tasks, in message order.
export type MessageReviewGroup = { group: string; messageId: string; tasks: ReviewRow[] };

// Splits the open queue into single tasks and whole-message groups; groups keep the position of their
// newest task in the list.
export function splitReviews(rows: readonly ReviewRow[]): {
  entries: ({ kind: "single"; review: ReviewRow } | { kind: "group"; group: MessageReviewGroup })[];
} {
  const groups = new Map<string, MessageReviewGroup>();
  const entries: (
    { kind: "single"; review: ReviewRow } | { kind: "group"; group: MessageReviewGroup }
  )[] = [];
  for (const row of rows) {
    if (!row.review_group) {
      entries.push({ kind: "single", review: row });
      continue;
    }
    let group = groups.get(row.review_group);
    if (!group) {
      group = { group: row.review_group, messageId: row.message_id, tasks: [] };
      groups.set(row.review_group, group);
      entries.push({ kind: "group", group });
    }
    group.tasks.push(row);
  }
  for (const group of groups.values())
    group.tasks.sort((a, b) => (a.item_index ?? 999) - (b.item_index ?? 999));
  return { entries };
}

export type MessageDecision = {
  task_id: string;
  decision: ReviewDecision;
  item?: Record<string, unknown>;
  activity_id?: string;
};

// Decides every reading of a held message in one call: all approved readings are recorded together or
// none of them (resolve_message_review, migration 0015).
export async function resolveMessageReview(input: {
  messageId: string;
  decisions: MessageDecision[];
  note: string | null;
}): Promise<{ status: string; results?: unknown[] }> {
  const { data, error } = await db.rpc("resolve_message_review", {
    p_message_id: input.messageId,
    p_decisions: input.decisions,
    p_note: input.note,
  });
  if (error) throw new Error(reviewErrorMessage(error.message));
  return data as { status: string; results?: unknown[] };
}

export type DecidedRow = {
  id: string;
  status: "RESOLVED" | "REJECTED" | "UNLINKABLE";
  decision: ReviewDecision | null;
  resolution_note: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  resolved_activity_id: string | null;
  proposed_item: Partial<ExtractionItem> | null;
  final_item: Partial<ExtractionItem> | null;
  reasons: IntakeReason[];
  decided_by_name: string | null;
};

export const decidedReviewsQuery = () =>
  queryOptions({
    queryKey: ["review", "decided"],
    queryFn: async (): Promise<DecidedRow[]> => {
      const { data, error } = await db
        .from("review_tasks")
        .select(
          "id, status, decision, resolution_note, resolved_at, resolved_by, resolved_activity_id, proposed_item, final_item, reasons",
        )
        .neq("status", "OPEN")
        .order("resolved_at", { ascending: false })
        .limit(30);
      if (error) throw new Error(error.message || "Riwayat keputusan gagal dimuat.");
      const rows = (data ?? []) as Omit<DecidedRow, "decided_by_name">[];
      const ids = [...new Set(rows.map((row) => row.resolved_by).filter(Boolean))] as string[];
      const names = new Map<string, string>();
      if (ids.length) {
        // Names only: e-mail addresses are not readable through the API (migration 0017).
        const people = await db.from("profiles").select("id, full_name").in("id", ids);
        for (const person of (people.data ?? []) as { id: string; full_name: string }[])
          if (person.full_name.trim()) names.set(person.id, person.full_name);
      }
      return rows.map((row) => ({
        ...row,
        decided_by_name: row.resolved_by ? (names.get(row.resolved_by) ?? null) : null,
      }));
    },
  });
