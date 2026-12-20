// Permanent regression tests for the rule reader (Tahap 1, parser hardening).
// TEST DATA ONLY: every message is synthetic and marked [UJI]. Phrases taken from the owner's
// specification documents are marked "spek"; none of these are real WhatsApp messages.
// The cases come from the reader audit of 20-12-2026 (docs/jettflow/audit-pembaca-pesan-2026-12-20.md)
// plus the 24 critical cases of the Tahap 1 instruction.
import { describe, expect, it } from "vitest";

import { readWithRules } from "@/lib/intake/rules-reader";
import { exactBargeKey, looseBargeKey, markLookAlikeBarges } from "@/lib/intake/pipeline";
import type { ExtractionItem } from "@/lib/intake/types";

import { AUDIT, CRITICAL, H, HJ, SENT, TAHAP3, type Case } from "./fixtures/reader-cases";

function check(c: Case) {
  const got = readWithRules(c.text, { sentAt: c.sentAt ?? null });
  const sure = got.filter((item) => item.confidence === "high");
  // Every item, sure or not, quotes its line exactly.
  for (const item of got) expect(c.text.includes(item.evidence)).toBe(true);
  if ("nothing" in c) {
    expect(sure, c.id).toEqual([]);
    return;
  }
  if ("review" in c) {
    expect(sure, `${c.id}: nothing may be recorded automatically`).toEqual([]);
    expect(got.length, `${c.id}: the message must reach review`).toBeGreaterThan(0);
    if (typeof c.review === "string") {
      expect(got.map((item) => item.note ?? "").join(" | "), c.id).toContain(c.review);
    }
    return;
  }
  expect(
    sure.map((item) => [item.event_type, item.time]),
    c.id,
  ).toEqual(c.ok.map((e) => [e.type, e.time]));
  c.ok.forEach((e, index) => {
    const item = sure[index] as ExtractionItem;
    for (const key of ["date", "bg", "tb", "buyer", "jetty", "reason", "gunung"] as const) {
      if (key in e) expect(item[key], `${c.id} ${key}`).toEqual(e[key]);
    }
  });
}

describe("reader audit cases (90 checks) under the Tahap 1 rules", () => {
  it("has every audit case", () => {
    expect(AUDIT.length).toBe(90);
  });
  for (const c of AUDIT) it(c.id, () => check(c));
});

describe("Tahap 1 critical cases (reader)", () => {
  for (const c of CRITICAL) it(c.id, () => check(c));

  it("ARV from an ETA keeps no event type, so a review cannot approve it as an arrival", () => {
    const [item] = readWithRules(HJ + "ETA arrival 18:00");
    expect(item).toMatchObject({ event_type: "UNKNOWN", confidence: "low", time: "18:00" });
  });

  it("a waiting word after Stop Loading is the reason, not a negation", () => {
    const [item] = readWithRules(HJ + "10:00 Stop loading menunggu assist tug");
    expect(item).toMatchObject({
      event_type: "STOP_LOADING",
      confidence: "high",
      reason: "menunggu assist tug",
    });
  });

  it("lepas sandar is never read as an alongside", () => {
    for (const item of readWithRules(H + "14:00 Lepas sandar")) {
      expect(item.event_type).not.toBe("AS");
    }
  });

  it("draft numbers are never read as times", () => {
    for (const item of readWithRules(HJ + "Final Draft : FWD 4.50 / MD 4.60 / AFT 4.70")) {
      expect(item.time).toBeNull();
    }
  });

  it("an empty report template line is not an event", () => {
    expect(readWithRules(HJ + "*-COMP : *\n*-FINAL DRAFT : *\n*-CSOF : *")).toEqual([]);
  });

  it("an explicit date and time before the send time stays sure", () => {
    const items = readWithRules("[UJI] JETTY 1 BBA\nBG UJI BG 01\n19-12-2026\n08:00 Arrival", {
      sentAt: SENT,
    });
    expect(items[0]).toMatchObject({ event_type: "ARV", confidence: "high" });
  });
});

// ---------------------------------------------------------------------------
// 3. Look-alike barge names (critical case 7: BG31 / BG 31 / BG 031)
// ---------------------------------------------------------------------------
describe("look-alike barge names are never merged automatically", () => {
  const arrival = (bg: string) =>
    readWithRules(`[UJI] JETTY 1 BBA\nBG ${bg}\n19-12-2026\n08:00 Arrival`);

  it("keys follow the database name rule", () => {
    expect(exactBargeKey("BG 31")).toBe("31");
    expect(exactBargeKey("BG31")).toBe("BG31");
    expect(looseBargeKey("BG31")).toBe("31");
    expect(looseBargeKey("BG 031")).toBe("31");
    expect(looseBargeKey("UJI BG 01")).toBe(looseBargeKey("UJI BG 1"));
    expect(looseBargeKey("UJI BG 01")).not.toBe(looseBargeKey("UJI BG 10"));
  });

  it("an arrival of BG31 next to an active BG 31 goes to review", () => {
    const labelled = readWithRules("[UJI] JETTY 1 BBA\nBG: BG31\n19-12-2026\n08:00 Arrival");
    expect(labelled[0]?.bg).toBe("BG31");
    expect(labelled[0]).toMatchObject({ event_type: "ARV", confidence: "high" });
    const [guarded] = markLookAlikeBarges(labelled, ["BG 31"]) as ExtractionItem[];
    expect(guarded).toMatchObject({ confidence: "low" });
    expect(guarded?.note).toContain('mirip dengan aktivitas aktif "BG 31"');
  });

  it("an arrival of UJI BG 031 next to an active UJI BG 31 goes to review", () => {
    const [guarded] = markLookAlikeBarges(arrival("UJI BG 031"), ["UJI BG 31"]) as ExtractionItem[];
    expect(guarded?.confidence).toBe("low");
  });

  it("the exact same name is left to the database (duplicate or conflict check)", () => {
    const [same] = markLookAlikeBarges(arrival("UJI BG 31"), ["UJI BG 31"]) as ExtractionItem[];
    expect(same?.confidence).toBe("high");
  });

  it("a different barge is not touched", () => {
    const [other] = markLookAlikeBarges(arrival("UJI BG 32"), ["UJI BG 31"]) as ExtractionItem[];
    expect(other?.confidence).toBe("high");
  });

  it("without the active list no arrival is applied automatically", () => {
    const [guarded] = markLookAlikeBarges(arrival("UJI BG 32"), null) as ExtractionItem[];
    expect(guarded?.confidence).toBe("low");
    const stop = readWithRules(HJ + "10:00 Stop loading hujan");
    expect((markLookAlikeBarges(stop, null) as ExtractionItem[])[0]?.confidence).toBe("high");
  });
});

// ---------------------------------------------------------------------------
// 4. Tahap 2 (end-to-end validation): two reader defects found by the full message run
// ---------------------------------------------------------------------------
describe("Tahap 2: one-line messages with the barge label inside the line", () => {
  const SENT_LATE = "2026-12-19T08:00:00.000Z"; // 16:00 WITA, after every time below

  it("reads company, barge, jetty, event and date from one line", () => {
    const [item] = readWithRules(
      "[UJI] JF-STAGE2-TEST BBA BG JFTEST-BBA-001 Jetty 1 ARV 08:00 19-12-2026",
      { sentAt: SENT_LATE },
    );
    expect(item).toMatchObject({
      event_type: "ARV",
      time: "08:00",
      date: "2026-12-19",
      bg: "JFTEST-BBA-001",
      buyer: "BBA",
      jetty: "1",
      confidence: "high",
    });
  });

  it("reads barge and tugboat labels that both stand inside the line", () => {
    const [item] = readWithRules("[UJI] BC BG UJI-07 TB UJI-TB 3 Jetty 2 09:00 Alongside", {
      sentAt: SENT_LATE,
    });
    expect(item).toMatchObject({ event_type: "AS", bg: "UJI-07", tb: "UJI-TB 3", buyer: "BC" });
  });

  it("never takes the company from the barge name", () => {
    const [item] = readWithRules("[UJI] BG JFTEST-BBA-001 Jetty 1 ARV 08:00 19-12-2026", {
      sentAt: SENT_LATE,
    });
    expect(item?.buyer ?? null).toBeNull();
  });

  it("never takes a BG inside a name for a label when other words come first", () => {
    for (const item of readWithRules("[UJI] UJI BG 01 Jetty 1 BBA 08:00 Arrival")) {
      expect(item.bg).toBeNull();
    }
    for (const item of readWithRules("[UJI] Kapal BG 01 Jetty 1 BBA 08:00 Arrival")) {
      expect(item.bg).toBeNull();
    }
  });
});

describe("Tahap 2: a clock time right after 'Final Draft' is the event time", () => {
  it.each([
    ["Final Draft 13:40 FWD 4.10 MD 4.20", "13:40"],
    ["Final Draft 13:40", "13:40"],
    ["Final Draft FWD 4.10 MD 4.20 13:40", "13:40"],
  ])("%s", (line, time) => {
    const [item] = readWithRules(HJ + line);
    expect(item).toMatchObject({ event_type: "FINAL_DRAFT", time, confidence: "high" });
  });

  it("draft marks still never become a time", () => {
    for (const line of [
      "Final Draft FWD 4.50 / MD 4.60",
      "Final Draft : FWD 4,50 MD 4,60 AFT 4,70",
    ]) {
      for (const item of readWithRules(HJ + line)) expect(item.time).toBeNull();
    }
  });

  it("a dotted number after 'Draft' stays a draft number, so nothing is recorded without review", () => {
    // "13.40" could be a time or a draft mark: never guessed.
    const items = readWithRules(HJ + "Final Draft 13.40 FWD 4.10");
    expect(items.filter((item) => item.confidence === "high")).toEqual([]);
  });
});

describe("Tahap 3 final round: dotted plan words", () => {
  for (const c of TAHAP3) it(c.id, () => check(c));
});
