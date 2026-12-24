import { describe, expect, it } from "vitest";

import {
  activityErrorMessage,
  asCorrectionPreview,
  eventBlockers,
  roundEventTime,
  roundingNote,
  type ActivityEvent,
  type EventType,
} from "@/lib/activities";
import { REASON_LABELS } from "@/lib/intake/types";

// Migration 0013 (owner decisions 23/24-12-2026; rules BR-T-11, BR-T-12, BR-T-13): the form uses the same time
// rule and chronology as the database and says before saving what the database will refuse.
// The database itself is tested in docs/jettflow/db-tests/dbtest_hci_chronology.sql.

let n = 0;
const ev = (
  event_type: EventType,
  wita: string,
  source: ActivityEvent["source"] = "AUTO",
): ActivityEvent => ({
  id: `e${++n}-${event_type}`,
  activity_id: "a1",
  event_type,
  occurred_at: new Date(`2026-12-19T${wita}:00+08:00`).toISOString(),
  source,
  reason: null,
  gunung: null,
  source_text: null,
});
const at = (wita: string, day = "2026-12-19") => new Date(`${day}T${wita}:00+08:00`).toISOString();

describe("0013 — time rule (A/S up, others nearest 5 minutes, WITA)", () => {
  it.each([
    ["21:54", "21:55"],
    ["21:55", "21:55"],
    ["21:56", "22:00"],
    ["21:58", "22:00"],
    ["21:51", "21:55"],
    ["21:59", "22:00"],
    ["21:50", "21:50"],
  ])("A/S %s is recorded at %s (never rounded down)", (typed, recorded) => {
    expect(roundEventTime("AS", at(typed))).toBe(at(recorded));
  });

  it.each([
    ["21:51", "21:50"],
    ["21:52", "21:50"],
    ["21:53", "21:55"],
    ["21:54", "21:55"],
    ["21:56", "21:55"],
    ["21:57", "21:55"],
    ["21:58", "22:00"],
    ["21:59", "22:00"],
    ["21:50", "21:50"],
  ])("other events: %s is recorded at %s (nearest)", (typed, recorded) => {
    expect(roundEventTime("COMM", at(typed))).toBe(at(recorded));
  });

  it("covers every event type from ARV to CSOF; only A/S rounds up", () => {
    for (const type of [
      "ARV",
      "HCI_IDS",
      "COMM",
      "STOP_LOADING",
      "CONTINUE_LOADING",
      "COMP",
      "FINAL_DRAFT",
      "CSOF",
    ] as const)
      expect(roundEventTime(type, at("21:52")), type).toBe(at("21:50"));
    expect(roundEventTime("AS", at("21:52"))).toBe(at("21:55"));
  });

  it("drops seconds first", () => {
    expect(roundEventTime("AS", "2026-12-19T13:55:40.000Z")).toBe(at("21:55"));
    expect(roundEventTime("COMM", "2026-12-19T13:52:59.000Z")).toBe(at("21:50"));
  });

  it("day, month and year change", () => {
    expect(roundEventTime("COMM", at("23:58", "2026-12-31"))).toBe(at("00:00", "2027-01-01"));
    expect(roundEventTime("AS", at("23:57", "2026-11-30"))).toBe(at("00:00", "2026-12-01"));
    expect(roundEventTime("AS", at("23:56"))).toBe(at("00:00", "2026-12-20"));
  });

  it("says what will be recorded only when the time is not on a 5-minute step", () => {
    expect(roundingNote("AS", at("21:54"))).toBe(
      "Dicatat sebagai 19-12-2026 21:55: A/S selalu dibulatkan naik ke kelipatan 5 menit.",
    );
    expect(roundingNote("COMM", at("21:52"))).toBe(
      "Dicatat sebagai 19-12-2026 21:50: dibulatkan ke kelipatan 5 menit terdekat.",
    );
    expect(roundingNote("COMM", at("21:55"))).toBeNull();
  });
});

describe("0013 — HCI & IDS only after A/S and before COMM", () => {
  const arv = ev("ARV", "08:00", "AI");

  it("HCI & IDS without A/S is blocked", () => {
    expect(eventBlockers([arv], { type: "HCI_IDS", occurredAt: at("08:20") })).toEqual([
      "HCI & IDS hanya dapat dicatat sesudah A/S. Catat A/S lebih dulu.",
    ]);
  });

  it("checks the rounded time: at or before A/S, at or after COMM is blocked", () => {
    const events = [arv, ev("AS", "08:30", "MANUAL"), ev("COMM", "08:40")];
    expect(eventBlockers(events, { type: "HCI_IDS", occurredAt: at("08:25") })[0]).toMatch(
      /harus sesudah A\/S \(08:30\)/,
    );
    expect(eventBlockers(events, { type: "HCI_IDS", occurredAt: at("08:32") })).toHaveLength(1);
    expect(eventBlockers(events, { type: "HCI_IDS", occurredAt: at("08:38") })[0]).toMatch(
      /harus sebelum Commenced Loading 08:40 \(otomatis\)/,
    );
    expect(eventBlockers(events, { type: "HCI_IDS", occurredAt: at("08:36") })).toEqual([]);
  });

  it("moving HCI & IDS before A/S, or COMM onto HCI & IDS, is blocked", () => {
    const hci = ev("HCI_IDS", "08:35");
    const comm = ev("COMM", "08:40");
    const events = [arv, ev("AS", "08:30", "MANUAL"), hci, comm];
    expect(
      eventBlockers(events, { type: "HCI_IDS", occurredAt: at("08:29"), ignoreId: hci.id }),
    ).toHaveLength(1);
    expect(
      eventBlockers(events, { type: "COMM", occurredAt: at("08:36"), ignoreId: comm.id })[0],
    ).toMatch(/harus sebelum Commenced Loading 08:35 \(manual\)/);
    expect(
      eventBlockers(events, { type: "COMM", occurredAt: at("08:45"), ignoreId: comm.id }),
    ).toEqual([]);
  });

  it("a new A/S whose automatic HCI & IDS would not be before an existing COMM is blocked", () => {
    const events = [arv, ev("COMM", "08:35", "AI")];
    expect(eventBlockers(events, { type: "AS", occurredAt: at("08:30") })[0]).toMatch(
      /A\/S ini membuat urutan salah/,
    );
    expect(eventBlockers(events, { type: "AS", occurredAt: at("08:20") })).toEqual([]);
  });
});

describe("0013 — A/S correction (P4-4a: AUTO recalculated, allowed while the order stays valid)", () => {
  it("AUTO HCI & IDS and COMM follow: A/S 08:30 -> 09:00 gives 09:05 and 09:10", () => {
    const as = ev("AS", "08:30", "AI");
    const events = [ev("ARV", "08:00", "AI"), as, ev("HCI_IDS", "08:35"), ev("COMM", "08:40")];
    expect(eventBlockers(events, { type: "AS", occurredAt: at("09:00"), ignoreId: as.id })).toEqual(
      [],
    );
    expect(asCorrectionPreview(events, as.id, at("09:00"))).toEqual([
      { type: "HCI_IDS", at: at("09:05") },
      { type: "COMM", at: at("09:10") },
    ]);
  });

  it("the corrected A/S is rounded up first: 09:01 -> 09:05 gives 09:10 and 09:15", () => {
    const as = ev("AS", "08:30", "AI");
    const events = [as, ev("HCI_IDS", "08:35"), ev("COMM", "08:40")];
    expect(asCorrectionPreview(events, as.id, at("09:01"))).toEqual([
      { type: "HCI_IDS", at: at("09:10") },
      { type: "COMM", at: at("09:15") },
    ]);
  });

  it("across midnight in WITA: A/S 23:58 -> 00:00 gives 00:05 and 00:10 the next day", () => {
    const as = ev("AS", "08:30", "AI");
    const events = [as, ev("HCI_IDS", "08:35"), ev("COMM", "08:40")];
    expect(asCorrectionPreview(events, as.id, at("23:58"))).toEqual([
      { type: "HCI_IDS", at: at("00:05", "2026-12-20") },
      { type: "COMM", at: at("00:10", "2026-12-20") },
    ]);
  });

  it("the same A/S time again, or one that rounds to it, changes nothing and is not blocked", () => {
    const as = ev("AS", "08:30", "AI");
    const events = [as, ev("HCI_IDS", "08:40", "MANUAL"), ev("COMM", "08:50", "MANUAL")];
    expect(asCorrectionPreview(events, as.id, at("08:30"))).toEqual([]);
    expect(asCorrectionPreview(events, as.id, at("08:28"))).toEqual([]);
    expect(eventBlockers(events, { type: "AS", occurredAt: at("08:30"), ignoreId: as.id })).toEqual(
      [],
    );
  });

  it("an actual COMM is not moved; A/S may still move while the order stays valid", () => {
    const as = ev("AS", "21:50", "AI");
    const events = [as, ev("HCI_IDS", "21:55"), ev("COMM", "22:10", "AI")];
    expect(eventBlockers(events, { type: "AS", occurredAt: at("21:58"), ignoreId: as.id })).toEqual(
      [],
    );
    expect(asCorrectionPreview(events, as.id, at("21:58"))).toEqual([
      { type: "HCI_IDS", at: at("22:05") },
    ]);
  });

  it.each([
    ["COMM", "AI", "22:03", "Commenced Loading 22:10 (dari pesan)"],
    ["HCI_IDS", "MANUAL", "08:40", "HCI & IDS 08:40 (manual)"],
  ] as const)(
    "a %s that is %s blocks a correction only when the order would be wrong",
    (type, source, newAs, words) => {
      const as = ev("AS", type === "COMM" ? "21:50" : "08:30", "AI");
      const others =
        type === "COMM"
          ? [ev("HCI_IDS", "21:55"), ev("COMM", "22:10", source)]
          : [ev("HCI_IDS", "08:40", source), ev("COMM", "08:50", "MANUAL")];
      const blockers = eventBlockers([as, ...others], {
        type: "AS",
        occurredAt: at(newAs),
        ignoreId: as.id,
      });
      expect(blockers).toHaveLength(1);
      expect(blockers[0]).toContain("Koreksi A/S tidak dapat disimpan: urutannya menjadi salah.");
      expect(blockers[0]).toContain(words);
    },
  );

  it("manual HCI & IDS 08:40 and COMM 08:50: A/S 08:30 -> 08:35 is allowed", () => {
    const as = ev("AS", "08:30", "MANUAL");
    const events = [as, ev("HCI_IDS", "08:40", "MANUAL"), ev("COMM", "08:50", "MANUAL")];
    expect(eventBlockers(events, { type: "AS", occurredAt: at("08:35"), ignoreId: as.id })).toEqual(
      [],
    );
    expect(asCorrectionPreview(events, as.id, at("08:35"))).toEqual([]);
  });
});

describe("0014 — an AUTO event confirmed by a WhatsApp report is locked (owner decision 24-12-2026)", () => {
  // After 0014 a confirmed AUTO row has source AI, also when the reported time equals the AUTO time.
  it("A/S correction: unconfirmed HCI & IDS follows, confirmed COMM 22:00 stays", () => {
    const as = ev("AS", "21:50", "AI");
    const events = [as, ev("HCI_IDS", "21:55"), ev("COMM", "22:00", "AI")];
    expect(eventBlockers(events, { type: "AS", occurredAt: at("21:45"), ignoreId: as.id })).toEqual(
      [],
    );
    expect(asCorrectionPreview(events, as.id, at("21:45"))).toEqual([
      { type: "HCI_IDS", at: at("21:50") },
    ]);
  });

  it("a correction that would reach the confirmed time is blocked and names it", () => {
    const as = ev("AS", "21:50", "AI");
    const events = [as, ev("HCI_IDS", "21:55"), ev("COMM", "22:00", "AI")];
    const blockers = eventBlockers(events, {
      type: "AS",
      occurredAt: at("21:55"),
      ignoreId: as.id,
    });
    expect(blockers).toHaveLength(1);
    expect(blockers[0]).toContain("Commenced Loading 22:00 (dari pesan)");
  });

  it("across midnight: confirmed COMM 20-12 00:00 stays when A/S 19-12 23:50 -> 23:45", () => {
    const as = ev("AS", "23:50", "AI");
    const comm: ActivityEvent = {
      ...ev("COMM", "00:00", "AI"),
      occurred_at: at("00:00", "2026-12-20"),
    };
    const events = [as, ev("HCI_IDS", "23:55"), comm];
    expect(asCorrectionPreview(events, as.id, at("23:45"))).toEqual([
      { type: "HCI_IDS", at: at("23:50") },
    ]);
    expect(eventBlockers(events, { type: "AS", occurredAt: at("23:45"), ignoreId: as.id })).toEqual(
      [],
    );
  });
});

describe("rounding conflict (owner example 24-12-2026): A/S 21:51 -> 21:55, HCI & IDS 21:52 -> 21:50", () => {
  it("HCI & IDS that rounds to before the rounded A/S is blocked", () => {
    expect(roundEventTime("AS", at("21:51"))).toBe(at("21:55"));
    expect(roundEventTime("HCI_IDS", at("21:52"))).toBe(at("21:50"));
    const events = [ev("ARV", "21:00", "AI"), ev("AS", "21:55", "AI"), ev("COMM", "22:05")];
    expect(eventBlockers(events, { type: "HCI_IDS", occurredAt: at("21:52") })[0]).toMatch(
      /harus sesudah A\/S \(21:55\)/,
    );
  });
});

describe("0013 — refusals are explained, never shown as success", () => {
  it.each([
    ["HCI_IDS_SEBELUM_AS", /hanya dapat dicatat sesudah A\/S/],
    ["HCI_IDS_SESUDAH_COMM", /harus sebelum Commenced Loading/],
    ["AS_KOREKSI_KONFLIK", /Koreksi A\/S ditolak: urutan A\/S → HCI & IDS → COMM menjadi salah/],
    ["AUTO_TIDAK_SESUAI_AS", /harus mengikuti A\/S/],
  ])("database code %s has its own message", (code, text) => {
    const message = activityErrorMessage(code);
    expect(message).toMatch(text);
    expect(message).toContain("Tidak ada data yang berubah.");
  });

  it("Review Queue shows the new reasons in words", () => {
    for (const code of [
      "HCI_IDS_SEBELUM_AS",
      "HCI_IDS_SESUDAH_COMM",
      "AS_KOREKSI_KONFLIK",
      "AUTO_TIDAK_SESUAI_AS",
    ])
      expect(REASON_LABELS[code], code).toMatch(/A\/S|COMM/);
  });
});
