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
  // Barge names of the ACTIVE activities, to stop a look-alike name being taken for a new barge.
  // null (or no method) when the list cannot be read: then no arrival is applied automatically.
  activeBargeNames?(): Promise<string[] | null>;
}

// ---------- look-alike barge names ----------
// The database matches a barge only by its exact normalised name (public.norm_name): "BG31" and
// "BG 31" are different names there, so an arrival of "BG31" would open a second activity next to
// an active "BG 31". Such names are never merged automatically: the item goes to review instead.

// Same as public.norm_name: upper case, a leading BG/TB label dropped, other signs as one space.
export function exactBargeKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/^\s*(?:BG|TB)\s*[.\s]\s*/, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

// Looser key, only to find look-alikes: no label, no spaces, no leading zeros ("BG 031" = "31").
export function looseBargeKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/^\s*(?:BG|TB)(?=[\s.\d])[.\s]*/, "")
    .split(/[^A-Z0-9]+|(?<=\d)(?=[A-Z])|(?<=[A-Z])(?=\d)/)
    .filter((part) => part !== "")
    .map((part) => (/^\d+$/.test(part) ? String(Number(part)) : part))
    .join("");
}

export function markLookAlikeBarges(
  items: readonly unknown[],
  activeNames: readonly string[] | null,
): unknown[] {
  return items.map((item) => {
    const parsed = extractionItemSchema.safeParse(item);
    if (!parsed.success || parsed.data.confidence !== "high") return item;
    const data = parsed.data;
    let problem: string | null = null;
    if (activeNames === null) {
      if (data.event_type === "ARV") {
        problem = "Daftar aktivitas aktif tidak dapat diperiksa; kedatangan tidak dibuat otomatis";
      }
    } else if (data.bg) {
      const exact = exactBargeKey(data.bg);
      const loose = looseBargeKey(data.bg);
      const twin = activeNames.find(
        (name) => exactBargeKey(name) !== exact && looseBargeKey(name) === loose,
      );
      if (twin)
        problem = `Nama tongkang mirip dengan aktivitas aktif "${twin}"; tidak digabung otomatis`;
    }
    if (!problem) return item;
    return { ...data, confidence: "low", note: data.note ? `${data.note}; ${problem}` : problem };
  });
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
  let activeNames: string[] | null = null;
  if (store.activeBargeNames) {
    try {
      activeNames = await store.activeBargeNames();
    } catch {
      activeNames = null;
    }
  }
  const guarded = markLookAlikeBarges(checked, activeNames);
  const result = await store.apply(stored.id, reader.name, guarded);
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
    async activeBargeNames() {
      const { data, error } = await client
        .from("activities")
        .select("bg_name")
        .eq("status", "ACTIVE")
        .limit(1000);
      if (error || !data) return null;
      return (data as { bg_name: string | null }[])
        .map((row) => row.bg_name)
        .filter((name): name is string => typeof name === "string" && name !== "");
    },
    async markFailed(messageId, message) {
      await client
        .from("incoming_messages")
        .update({ processing_status: "FAILED", processing_error: message.slice(0, 500) })
        .eq("id", messageId);
    },
  };
}
