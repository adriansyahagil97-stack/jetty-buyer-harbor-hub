import { describe, expect, it, vi } from "vitest";

import {
  AiLimitError,
  AiReaderError,
  CLAUDE_MODEL,
  createClaudeReader,
  guardedReader,
  rulesFirstReader,
} from "@/lib/intake/claude-reader";
import { rulesReader } from "@/lib/intake/rules-reader";
import type { ExtractionItem, InboundMessage, MessageReader } from "@/lib/intake/types";

// No real API call is made in these tests: the client is a stand-in.

const message: InboundMessage = {
  channel: "PASTE",
  text: "[UJI] UJI BG 01 udh sandar jam 8 setengah",
  sentAt: "2026-12-19T01:00:00.000Z",
  sourceType: "OTHER",
  chatLabel: "UJI GRUP",
  senderLabel: null,
  isTest: true,
  externalId: null,
};

const aiItem: ExtractionItem = {
  event_type: "AS",
  time: null,
  date: null,
  bg: "UJI BG 01",
  tb: null,
  buyer: null,
  jetty: null,
  berthing_code: null,
  reason: null,
  gunung: null,
  confidence: "low",
  evidence: "udh sandar jam 8 setengah",
  note: "jam tidak ditulis dalam format HH:MM",
};

function fakeClient(response: Record<string, unknown>) {
  const parse = vi.fn(async (_params: Record<string, unknown>) => ({
    usage: { input_tokens: 900, output_tokens: 250, cache_read_input_tokens: 0 },
    stop_reason: "end_turn",
    ...response,
  }));
  return { client: { beta: { messages: { parse } } } as never, parse };
}

describe("AI reader (off until approved)", () => {
  it("sends one request with structured output, low effort, cached instructions and fallbacks", async () => {
    const { client, parse } = fakeClient({ parsed_output: { items: [aiItem] } });
    const usage = vi.fn();
    const items = await createClaudeReader({ client, onUsage: usage }).read(message);
    expect(items).toEqual([aiItem]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const params = parse.mock.calls[0]?.[0] as any;
    expect(params.model).toBe(CLAUDE_MODEL);
    expect(params.output_config.effort).toBe("low");
    expect(params.output_config.format).toBeTruthy();
    expect(params.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toContain("server-side-fallback-2026-07-01");
    expect(params.messages[0].content).toContain(message.text);
    expect(usage).toHaveBeenCalledWith({
      input_tokens: 900,
      output_tokens: 250,
      cache_read_input_tokens: 0,
    });
  });

  it("fails clearly on a refusal, a cut-off or an unreadable answer", async () => {
    await expect(
      createClaudeReader({
        client: fakeClient({ stop_reason: "refusal", parsed_output: null }).client,
      }).read(message),
    ).rejects.toBeInstanceOf(AiReaderError);
    await expect(
      createClaudeReader({
        client: fakeClient({ stop_reason: "max_tokens", parsed_output: null }).client,
      }).read(message),
    ).rejects.toBeInstanceOf(AiReaderError);
    await expect(
      createClaudeReader({ client: fakeClient({ parsed_output: null }).client }).read(message),
    ).rejects.toBeInstanceOf(AiReaderError);
  });
});

describe("cost control", () => {
  const ai = (): MessageReader & { read: ReturnType<typeof vi.fn> } => ({
    name: CLAUDE_MODEL,
    read: vi.fn(async () => [aiItem]),
  });

  it("never calls the AI without a reserved unit of today's quota", async () => {
    const inner = ai();
    const reader = guardedReader(inner, { reserve: async () => false });
    await expect(reader.read(message)).rejects.toBeInstanceOf(AiLimitError);
    expect(inner.read).not.toHaveBeenCalled();
  });

  it("does not ask the AI when the free rules read everything with confidence", async () => {
    const inner = ai();
    const reader = rulesFirstReader(
      rulesReader,
      guardedReader(inner, { reserve: async () => true }),
    );
    const items = await reader.read({ ...message, text: "[UJI] BG UJI BG 01\n08:30 Alongside" });
    expect(items[0]?.event_type).toBe("AS");
    expect(inner.read).not.toHaveBeenCalled();
  });

  it("asks the AI only for what the rules could not read, and marks who read it", async () => {
    const inner = ai();
    const reader = rulesFirstReader(
      rulesReader,
      guardedReader(inner, { reserve: async () => true }),
    );
    const items = await reader.read(message);
    expect(inner.read).toHaveBeenCalledTimes(1);
    expect(items[0]?.note).toContain(`[${CLAUDE_MODEL}]`);
    expect(reader.name).toBe(`rules-v1+${CLAUDE_MODEL}`);
  });

  it("keeps the rule reading when the quota is used up", async () => {
    const reader = rulesFirstReader(
      rulesReader,
      guardedReader(ai(), { reserve: async () => false }),
    );
    const items = await reader.read({
      ...message,
      text: "[UJI] BG UJI BG 01\n08:15 ganti operator",
    });
    expect(items[0]).toMatchObject({ event_type: "UNKNOWN", confidence: "low" });
  });
});
