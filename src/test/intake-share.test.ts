import { describe, expect, it } from "vitest";

import { readWithRules } from "@/lib/intake/rules-reader";
import {
  hasPendingShare,
  parseWhatsAppHeader,
  savePendingShare,
  sharedText,
  shareFacts,
  takePendingShare,
} from "@/lib/intake/share";

const NOW = new Date("2026-12-19T12:00:00Z"); // 20:00 WITA

describe("shared text", () => {
  it("keeps the text as shared and does not repeat a field", () => {
    expect(sharedText({ text: "[UJI] 08:30 Alongside" })).toBe("[UJI] 08:30 Alongside");
    expect(sharedText({ title: "Grup", text: "Grup\n08:30 Alongside", url: null })).toBe(
      "Grup\n08:30 Alongside",
    );
    expect(sharedText({ title: "A", text: "B", url: "https://x.test" })).toBe(
      "A\nB\nhttps://x.test",
    );
  });
});

describe("WhatsApp prefixes", () => {
  it("reads the three prefix layouts", () => {
    expect(parseWhatsAppHeader("[19/12/26 10.05] Agil: 08:30 Alongside")).toMatchObject({
      sender: "Agil",
      day: 19,
      month: 12,
      year: 2026,
      hour: 10,
      minute: 5,
    });
    expect(parseWhatsAppHeader("[10.05, 19/12/2026] Agil Uji: teks")).toMatchObject({
      sender: "Agil Uji",
      hour: 10,
    });
    expect(parseWhatsAppHeader("19/12/26 10.05 - Agil: teks")).toMatchObject({ day: 19 });
    expect(parseWhatsAppHeader("[12/19/26, 10:05 PM] Agil: teks")).toMatchObject({
      hour: 22,
    });
    expect(parseWhatsAppHeader("08:30 Alongside")).toBeNull();
  });

  it("never takes the send time in the prefix for the event time", () => {
    const [item] = readWithRules(
      "[19/12/26 10.05] Agil: [UJI] BG UJI BG 01\n[19/12/26 10.06] Agil: 08:30 Alongside",
    );
    expect(item).toMatchObject({ event_type: "AS", time: "08:30", bg: "UJI BG 01" });
    expect(item?.evidence).toBe("[19/12/26 10.06] Agil: 08:30 Alongside");
  });

  it("uses the latest prefix as the send time, in WITA", () => {
    const facts = shareFacts(
      "[19/12/26 10.05] Agil: [UJI] BG UJI BG 01\n[19/12/26 10.06] Budi: 08:30 Alongside",
      NOW,
    );
    expect(facts).toEqual({
      sentAt: "2026-12-19T02:06:00.000Z",
      senderLabel: "Agil, Budi",
      isTest: true,
    });
  });

  it("leaves the send time unknown when there is no prefix or a prefix cannot be read", () => {
    expect(shareFacts("08:30 Alongside", NOW).sentAt).toBeNull();
    // 12/11/26 could be 12 November or 11 December; both are within 45 days: unknown.
    expect(shareFacts("[12/11/26 10.05] Agil: 08:30 Alongside", NOW).sentAt).toBeNull();
    // A date in the future is not used.
    expect(shareFacts("[20/12/26 10.05] Agil: 08:30 Alongside", NOW).sentAt).toBeNull();
  });

  it("picks the only reading of an ambiguous date that is recent", () => {
    // 05/12/26: 5 December (recent) or 12 May (too old) -> 5 December.
    expect(shareFacts("[05/12/26 10.05] Agil: x", NOW).sentAt).toBe("2026-12-05T02:05:00.000Z");
  });

  it("is a real message unless marked [UJI] or [TEST]", () => {
    expect(shareFacts("08:30 Alongside", NOW).isTest).toBe(false);
    expect(shareFacts("*[TEST]* 08:30 Alongside", NOW).isTest).toBe(true);
  });
});

describe("holding a share while signing in", () => {
  it("gives the text back once", () => {
    savePendingShare("[UJI] 08:30 Alongside", sessionStorage);
    expect(hasPendingShare(sessionStorage)).toBe(true);
    expect(takePendingShare(sessionStorage)).toBe("[UJI] 08:30 Alongside");
    expect(takePendingShare(sessionStorage)).toBeNull();
    expect(hasPendingShare(sessionStorage)).toBe(false);
  });
});
