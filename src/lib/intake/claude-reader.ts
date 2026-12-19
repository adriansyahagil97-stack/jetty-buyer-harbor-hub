import type Anthropic from "@anthropic-ai/sdk";
import { betaStandardSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/beta/standard-schema";

import {
  extractionSchema,
  INTAKE_EVENT_TYPES,
  type ExtractionItem,
  type InboundMessage,
  type MessageReader,
} from "@/lib/intake/types";
import { formatWitaDateTime } from "@/lib/wita";

// AI reader (built, OFF). Server-side only: the API key must never reach the browser.
// It is used only when all of these hold (see docs/jettflow/automation-design.md):
//   - the owner approved the cost and the setting `ai_reader.enabled` is true,
//   - ANTHROPIC_API_KEY is set as a Worker secret,
//   - reserve_ai_reading() still has today's quota (daily_call_limit).
// The AI only copies what is written; the database still checks every value against the message
// and applies the same rules as for a manual entry.

export const CLAUDE_MODEL = "claude-opus-5-5";

const SYSTEM_PROMPT = `You read operational messages from a coal barge loading jetty in Berau, Indonesia (JETTYFLOW).
Messages are informal Indonesian or English WhatsApp text. Return every operational event the message reports.

Event types:
- ARV: barge arrival at the jetty ("arrival", "arrived", "tiba", "ARV").
- AS: alongside / all fast ("alongside", "A/S", "sandar").
- HCI_IDS: "HCI & IDS".
- COMM: commenced loading ("commenced loading", "COMM", "mulai muat").
- STOP_LOADING: loading stopped; put the stated cause in reason ("stop loading heavy rain" -> "heavy rain").
- CONTINUE_LOADING: loading resumed; put the "Gunung ke N" number in gunung.
- COMP: completed loading ("COMP", "selesai muat").
- FINAL_DRAFT: final draft survey.
- CSOF: cast off ("CSOF", "cast off").
- UNKNOWN: a timed line you cannot place in the list above.

Rules:
- Copy values exactly as written. Never guess, complete, translate or correct a name, number or time.
- time: "HH:MM" (24-hour) as written. date: "YYYY-MM-DD" only if the message writes the date; otherwise null.
- bg = barge name (after "BG"), tb = tug name (after "TB"), buyer = company code or name as written,
  jetty = jetty number as written, berthing_code = code like "BBA-12-22" when written. Use null when not written.
- evidence: the exact words of the message (copied character for character) that state this event.
- confidence: "high" only when the event type, time and barge are unambiguous in the text; otherwise "low".
- note: a short reason when confidence is low, else null.
- A message with no operational event returns an empty items list.`;

// Hand-written JSON schema for structured outputs (strict: all fields required, no extras).
const nullableString = { type: ["string", "null"] };
const EXTRACTION_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "event_type",
          "time",
          "date",
          "bg",
          "tb",
          "buyer",
          "jetty",
          "berthing_code",
          "reason",
          "gunung",
          "confidence",
          "evidence",
          "note",
        ],
        properties: {
          event_type: { type: "string", enum: [...INTAKE_EVENT_TYPES] },
          time: nullableString,
          date: nullableString,
          bg: nullableString,
          tb: nullableString,
          buyer: nullableString,
          jetty: nullableString,
          berthing_code: nullableString,
          reason: nullableString,
          gunung: { type: ["integer", "null"] },
          confidence: { type: "string", enum: ["high", "low"] },
          evidence: { type: "string" },
          note: nullableString,
        },
      },
    },
  },
};

export type AiUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
};

export class AiReaderError extends Error {}

export function createClaudeReader(options: {
  client: Pick<Anthropic, "beta">;
  onUsage?: (usage: AiUsage) => Promise<void> | void;
}): MessageReader {
  return {
    name: CLAUDE_MODEL,
    async read(message: InboundMessage): Promise<ExtractionItem[]> {
      const sent = message.sentAt
        ? `${formatWitaDateTime(message.sentAt)} WITA`
        : "tidak diketahui";
      const response = await options.client.beta.messages.parse({
        model: CLAUDE_MODEL,
        max_tokens: 8000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: {
          effort: "low",
          format: betaStandardSchemaOutputFormat(extractionSchema, {
            jsonSchema: EXTRACTION_JSON_SCHEMA,
          }),
        },
        system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        messages: [
          {
            role: "user",
            content: `Message sent: ${sent}\nChat: ${message.chatLabel ?? "-"}\n\n<message>\n${message.text}\n</message>`,
          },
        ],
      });
      await options.onUsage?.({
        input_tokens: response.usage.input_tokens ?? 0,
        output_tokens: response.usage.output_tokens ?? 0,
        cache_read_input_tokens: response.usage.cache_read_input_tokens ?? 0,
      });
      if (response.stop_reason === "refusal")
        throw new AiReaderError("AI menolak membaca pesan ini.");
      if (response.stop_reason === "max_tokens") throw new AiReaderError("Jawaban AI terpotong.");
      if (!response.parsed_output) throw new AiReaderError("Jawaban AI tidak sesuai format.");
      return response.parsed_output.items;
    },
  };
}

// ---------- cost control ----------
export class AiLimitError extends Error {}

// Every AI reading must first reserve one unit of today's quota in the database.
export function guardedReader(
  inner: MessageReader,
  quota: { reserve: () => Promise<boolean> },
): MessageReader {
  return {
    name: inner.name,
    async read(message) {
      if (!(await quota.reserve()))
        throw new AiLimitError("Pembacaan AI tidak aktif atau batas harian sudah tercapai.");
      return inner.read(message);
    },
  };
}

// Free rules first; the AI is asked only when the rules leave something unread or unsure.
export function rulesFirstReader(rules: MessageReader, ai: MessageReader | null): MessageReader {
  return {
    name: ai ? `${rules.name}+${ai.name}` : rules.name,
    async read(message) {
      const items = await rules.read(message);
      const settled = items.length > 0 && items.every((item) => item.confidence === "high");
      if (settled || !ai) return items;
      try {
        return await readAs(ai, message);
      } catch (error) {
        if (error instanceof AiLimitError) return items; // over quota: keep the rule reading (doubts go to review)
        throw error;
      }
    },
  };
}

// The reader name recorded with the reading must be the one that actually read it.
async function readAs(reader: MessageReader, message: InboundMessage): Promise<ExtractionItem[]> {
  const items = await reader.read(message);
  return items.map((item) => ({
    ...item,
    note: item.note ? `[${reader.name}] ${item.note}` : `[${reader.name}]`,
  }));
}
