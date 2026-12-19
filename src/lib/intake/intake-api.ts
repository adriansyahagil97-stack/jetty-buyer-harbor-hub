import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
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
  processing_result: IntakeResult | null;
};

export const recentMessagesQuery = () =>
  queryOptions({
    queryKey: ["intake", "recent"],
    queryFn: async (): Promise<MessageRow[]> => {
      const { data, error } = await db
        .from("incoming_messages")
        .select(
          "id, channel, source_type, raw_text, received_at, sent_at, chat_label, is_test, reader, processing_status, processing_error, processing_result",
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
  message: Pick<MessageRow, "raw_text" | "sent_at" | "chat_label" | "is_test" | "channel"> | null;
};

export const openReviewsQuery = () =>
  queryOptions({
    queryKey: ["review", "open"],
    queryFn: async (): Promise<ReviewRow[]> => {
      const { data, error } = await db
        .from("review_tasks")
        .select(
          "id, message_id, activity_id, reasons, candidate_activity_ids, item_index, proposed_item, status, created_at, message:incoming_messages(raw_text, sent_at, chat_label, is_test, channel)",
        )
        .eq("status", "OPEN")
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw new Error(error.message || "Review Queue gagal dimuat.");
      return (data ?? []) as unknown as ReviewRow[];
    },
  });
