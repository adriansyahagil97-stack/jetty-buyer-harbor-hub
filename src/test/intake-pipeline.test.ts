import { describe, expect, it, vi } from "vitest";

import { IntakeError, runIntake, type IntakeStore } from "@/lib/intake/pipeline";
import { rulesReader } from "@/lib/intake/rules-reader";
import type { InboundMessage, IntakeResult, MessageReader } from "@/lib/intake/types";

const message: InboundMessage = {
  channel: "PASTE",
  text: "[UJI] BG UJI BG 01\n19-12-2026\n08:30 Alongside",
  sentAt: "2026-12-19T01:00:00.000Z",
  sourceType: "OTHER",
  chatLabel: null,
  senderLabel: null,
  isTest: true,
  externalId: null,
};

const applied: IntakeResult = {
  message_id: "m1",
  reader: "rules-v2",
  status: "PROCESSED",
  items: [{ index: 0, status: "APPLIED", event_type: "AS" }],
  applied: 1,
  duplicates: 0,
  reviews: 0,
};

function fakeStore(status = "RECEIVED", duplicate = false) {
  const store = {
    submit: vi.fn(async () => ({ id: "m1", duplicate, status })),
    apply: vi.fn(async () => applied),
    markFailed: vi.fn(async () => {}),
  };
  return store satisfies IntakeStore;
}

describe("runIntake", () => {
  it("stores, reads and applies", async () => {
    const store = fakeStore();
    const result = await runIntake(store, rulesReader, message);
    expect(store.submit).toHaveBeenCalledWith(message);
    expect(store.apply).toHaveBeenCalledWith(
      "m1",
      "rules-v2",
      expect.arrayContaining([expect.objectContaining({ event_type: "AS", time: "08:30" })]),
    );
    expect(result).toMatchObject({ applied: 1, duplicate_message: false });
  });

  it("does not read a message again once it was applied", async () => {
    const store = fakeStore("PROCESSED", true);
    const reader: MessageReader = { name: "x", read: vi.fn(async () => []) };
    const result = await runIntake(store, reader, message);
    expect(reader.read).not.toHaveBeenCalled();
    expect(store.apply).toHaveBeenCalledWith("m1", "x", []);
    expect(result.duplicate_message).toBe(true);
  });

  it("reads again a stored message whose reading failed", async () => {
    const store = fakeStore("FAILED", true);
    await runIntake(store, rulesReader, message);
    expect(store.apply).toHaveBeenCalledWith("m1", "rules-v2", expect.any(Array));
  });

  it("keeps the message and marks it FAILED when the reader breaks", async () => {
    const store = fakeStore();
    const reader: MessageReader = {
      name: "broken",
      read: async () => {
        throw new Error("timeout");
      },
    };
    await expect(runIntake(store, reader, message)).rejects.toBeInstanceOf(IntakeError);
    expect(store.markFailed).toHaveBeenCalledWith("m1", "broken: timeout");
    expect(store.apply).not.toHaveBeenCalled();
  });

  it("passes malformed items on so the database sends them to review", async () => {
    const store = fakeStore();
    const reader: MessageReader = { name: "odd", read: async () => [{ nonsense: 1 } as never] };
    await runIntake(store, reader, message);
    expect(store.apply).toHaveBeenCalledWith("m1", "odd", [{ nonsense: 1 }]);
  });

  it("refuses empty and oversized messages before storing", async () => {
    const store = fakeStore();
    await expect(runIntake(store, rulesReader, { ...message, text: "  " })).rejects.toThrow(
      "kosong",
    );
    await expect(
      runIntake(store, rulesReader, { ...message, text: "x".repeat(8001) }),
    ).rejects.toThrow("terlalu panjang");
    expect(store.submit).not.toHaveBeenCalled();
  });

  describe("look-alike barge names", () => {
    const arrival: InboundMessage = {
      ...message,
      text: "[UJI] JETTY 1 BBA\nBG UJI BG 031\n19-12-2026\n08:00 Arrival",
    };

    it("sends an arrival of a look-alike of an active barge to review", async () => {
      const store = { ...fakeStore(), activeBargeNames: vi.fn(async () => ["UJI BG 31"]) };
      await runIntake(store, rulesReader, arrival);
      const items = (store.apply.mock.calls[0] as unknown[] | undefined)?.[2] as Array<
        Record<string, unknown>
      >;
      expect(items[0]).toMatchObject({ event_type: "ARV", confidence: "low" });
      expect(String(items[0]?.["note"])).toContain("UJI BG 31");
    });

    it("lets a new barge through when the active list was read", async () => {
      const store = { ...fakeStore(), activeBargeNames: vi.fn(async () => ["UJI BG 77"]) };
      await runIntake(store, rulesReader, arrival);
      const items = (store.apply.mock.calls[0] as unknown[] | undefined)?.[2] as Array<
        Record<string, unknown>
      >;
      expect(items[0]).toMatchObject({ event_type: "ARV", confidence: "high" });
    });

    it("applies no arrival automatically when the active list cannot be read", async () => {
      const store = {
        ...fakeStore(),
        activeBargeNames: vi.fn(async () => {
          throw new Error("offline");
        }),
      };
      await runIntake(store, rulesReader, arrival);
      const items = (store.apply.mock.calls[0] as unknown[] | undefined)?.[2] as Array<
        Record<string, unknown>
      >;
      expect(items[0]).toMatchObject({ event_type: "ARV", confidence: "low" });
    });
  });
});
