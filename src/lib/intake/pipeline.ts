import type { SupabaseClient } from "@supabase/supabase-js";

import {
  extractionItemSchema,
  MAX_MESSAGE_LENGTH,
  type ExtractionItem,
  type InboundMessage,
  type IntakeResult,
  type MessageReader,
} from "@/lib/intake/types";

// One path for every channel: store the original, read it, let the database apply the rules.
// Used in the browser for pasted / shared messages today; the WhatsApp webhook will call the same
// function on the server with a server-side database client.

export type StoredMessage = { id: string; duplicate: boolean; status: string };

export interface IntakeStore {
  submit(message: InboundMessage): Promise<StoredMessage>;
  apply(messageId: string, reader: string, items: readonly unknown[]): Promise<IntakeResult>;
  markFailed(messageId: string, error: string): Promise<void>;
}

export class IntakeError extends Error {}

export type IntakeOutcome = IntakeResult & { duplicate_message: boolean };

export async function runIntake(
  store: IntakeStore,
  reader: MessageReader,
  message: InboundMessage,
): Promise<IntakeOutcome> {
  const text = message.text;
  if (text.trim() === "") throw new IntakeError("Pesan kosong.");
  if (text.length > MAX_MESSAGE_LENGTH)
    throw new IntakeError(`Pesan terlalu panjang (maksimal ${MAX_MESSAGE_LENGTH} karakter).`);

  const stored = await store.submit(message);
  // Already read and applied before: return the stored result, never read (or pay) twice.
  if (stored.duplicate && stored.status !== "RECEIVED" && stored.status !== "FAILED") {
    const previous = await store.apply(stored.id, reader.name, []);
    return { ...previous, duplicate_message: true };
  }

  let items: ExtractionItem[];
  try {
    items = await reader.read(message);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await store.markFailed(stored.id, `${reader.name}: ${detail}`);
    throw new IntakeError(`Pesan tersimpan, tetapi gagal dibaca: ${detail}`);
  }
  // Anything that does not fit the agreed shape still reaches the database, which sends it to review.
  const checked = items.map((item) => {
    const parsed = extractionItemSchema.safeParse(item);
    return parsed.success ? parsed.data : item;
  });
  const result = await store.apply(stored.id, reader.name, checked);
  return { ...result, duplicate_message: stored.duplicate };
}

// ---------- Supabase implementation ----------
const ERROR_TEXT: Record<string, string> = {
  FORBIDDEN: "Anda tidak berwenang memasukkan pesan.",
  MESSAGE_EMPTY: "Pesan kosong.",
  MESSAGE_TOO_LONG: "Pesan terlalu panjang.",
  SENT_AT_IN_FUTURE: "Waktu pesan tidak boleh di masa depan.",
  MESSAGE_NOT_FOUND: "Pesan tidak ditemukan.",
};

function intakeFail(error: { message: string }): never {
  const code = Object.keys(ERROR_TEXT).find((key) => error.message.includes(key));
  throw new IntakeError(code ? ERROR_TEXT[code] : `Gagal memproses pesan: ${error.message}`);
}

export function supabaseIntakeStore(client: SupabaseClient): IntakeStore {
  return {
    async submit(message) {
      const { data, error } = await client.rpc("submit_incoming_message", {
        p_raw_text: message.text,
        p_channel: message.channel,
        p_source_type: message.sourceType,
        p_sent_at: message.sentAt,
        p_chat_label: message.chatLabel,
        p_sender_label: message.senderLabel,
        p_is_test: message.isTest,
        p_external_id: message.externalId,
      });
      if (error) intakeFail(error);
      return data as StoredMessage;
    },
    async apply(messageId, reader, items) {
      const { data, error } = await client.rpc("apply_message_extraction", {
        p_message_id: messageId,
        p_reader: reader,
        p_items: items,
      });
      if (error) intakeFail(error);
      return data as IntakeResult;
    },
    async markFailed(messageId, message) {
      await client
        .from("incoming_messages")
        .update({ processing_status: "FAILED", processing_error: message.slice(0, 500) })
        .eq("id", messageId);
    },
  };
}
