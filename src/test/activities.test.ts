import { describe, expect, it } from "vitest";

import {
  ADDABLE_EVENT_TYPES,
  activityErrorMessage,
  autoTimes,
  currentGunung,
  deriveLoadingPauses,
  eventWarnings,
  formatBerthingCode,
  formatDowntime,
  normalizeEventType,
  parseActivityForm,
  parseBerthingCode,
  parseEventForm,
  sortEvents,
  type ActivityEvent,
  type EventType,
} from "@/lib/activities";

let n = 0;
function ev(event_type: EventType, iso: string, extra: Partial<ActivityEvent> = {}): ActivityEvent {
  n += 1;
  return {
    id: `e${n}`,
    activity_id: "a1",
    event_type,
    occurred_at: iso,
    source: "MANUAL",
    reason: null,
    gunung: null,
    source_text: null,
    ...extra,
  };
}

describe("automatic times from A/S", () => {
  it("gives HCI & IDS at A/S + 5 and Commenced Loading at A/S + 10 (16:50 -> 16:55 / 17:00)", () => {
    const alongside = "2026-12-19T16:50:00+08:00";
    const { hciIds, comm } = autoTimes(alongside);
    expect(hciIds).toBe(new Date("2026-12-19T16:55:00+08:00").toISOString());
    expect(comm).toBe(new Date("2026-12-19T17:00:00+08:00").toISOString());
  });
  it("crosses midnight", () => {
    expect(autoTimes("2026-12-19T23:55:00+08:00").comm).toBe(
      new Date("2026-12-20T00:05:00+08:00").toISOString(),
    );
  });
});

describe("berthing code", () => {
  it("formats BBA-12-27 and BC-12-03", () => {
    expect(formatBerthingCode("BBA", 12, 27)).toBe("BBA-12-27");
    expect(formatBerthingCode("BC", 12, 3)).toBe("BC-12-03");
    expect(formatBerthingCode("BBA", 1, 1)).toBe("BBA-01-01");
  });
  it("parses what it formats", () => {
    expect(parseBerthingCode("BBA-12-27")).toEqual({ company: "BBA", month: 12, sequence: 27 });
    expect(parseBerthingCode("bc-12-03")).toEqual({ company: "BC", month: 12, sequence: 3 });
    expect(parseBerthingCode("nonsense")).toBeNull();
  });
});

describe("event types", () => {
  it("treats Cast Off as CSOF and never offers it twice", () => {
    expect(normalizeEventType("CAST_OFF")).toBe("CSOF");
    expect(ADDABLE_EVENT_TYPES).toContain("CSOF");
    expect(ADDABLE_EVENT_TYPES).not.toContain("CAST_OFF");
    expect(ADDABLE_EVENT_TYPES).not.toContain("ARV");
  });
  it("offers one combined HCI & IDS event", () => {
    expect(ADDABLE_EVENT_TYPES).toContain("HCI_IDS");
    expect(ADDABLE_EVENT_TYPES).not.toContain("HCI" as EventType);
  });
});

describe("stop / continue loading", () => {
  const events = [
    ev("ARV", "2026-12-19T01:00:00Z"),
    ev("STOP_LOADING", "2026-12-19T10:00:00Z", { reason: "Barge Shifting" }),
    ev("CONTINUE_LOADING", "2026-12-19T10:10:00Z", { gunung: 2 }),
    ev("STOP_LOADING", "2026-12-19T11:00:00Z", { reason: "Heavy rain" }),
  ];
  it("pairs repeated stops with the following continue and keeps the Gunung", () => {
    const pauses = deriveLoadingPauses(events);
    expect(pauses).toHaveLength(2);
    expect(pauses[0]).toMatchObject({
      reason: "Barge Shifting",
      gunung: 2,
      downtimeMinutes: 10,
      status: "RESOLVED",
    });
    expect(pauses[1]).toMatchObject({
      reason: "Heavy rain",
      status: "ONGOING",
      downtimeMinutes: null,
    });
  });
  it("is order independent", () => {
    expect(deriveLoadingPauses([...events].reverse())).toEqual(deriveLoadingPauses(events));
  });
  it("tracks the Gunung of the latest continue, never inventing one", () => {
    expect(currentGunung(events)).toBe(2);
    expect(currentGunung([ev("ARV", "2026-12-19T01:00:00Z")])).toBeNull();
    expect(
      currentGunung([...events, ev("CONTINUE_LOADING", "2026-12-19T12:00:00Z", { gunung: 3 })]),
    ).toBe(3);
  });
  it("ignores a continue with no stop and a second stop while one is open", () => {
    const odd = [
      ev("CONTINUE_LOADING", "2026-12-19T09:00:00Z", { gunung: 1 }),
      ev("STOP_LOADING", "2026-12-19T10:00:00Z", { reason: "a" }),
      ev("STOP_LOADING", "2026-12-19T10:05:00Z", { reason: "b" }),
    ];
    const pauses = deriveLoadingPauses(odd);
    expect(pauses).toHaveLength(1);
    expect(pauses[0]?.reason).toBe("a");
  });
  it("formats downtime", () => {
    expect(formatDowntime(10)).toBe("10 menit");
    expect(formatDowntime(60)).toBe("1 jam");
    expect(formatDowntime(95)).toBe("1 jam 35 menit");
  });
  it("sorts events by time", () => {
    expect(sortEvents(events).map((e) => e.occurred_at)).toEqual(
      [...events].map((e) => e.occurred_at),
    );
  });
});

describe("event form", () => {
  const base = {
    type: "COMP" as EventType,
    occurredAt: "2026-12-19T16:50",
    reason: "",
    gunung: "",
    sourceText: "",
  };
  it("reads the time as Berau time", () => {
    const result = parseEventForm(base);
    expect(result.ok && result.values.occurredAt).toBe("2026-12-19T08:50:00.000Z");
  });
  it("requires a reason for Stop Loading", () => {
    const result = parseEventForm({ ...base, type: "STOP_LOADING" });
    expect(!result.ok && result.errors.reason).toBe("Alasan berhenti wajib diisi.");
    const ok = parseEventForm({ ...base, type: "STOP_LOADING", reason: "  Barge   Shifting " });
    expect(ok.ok && ok.values.reason).toBe("Barge Shifting");
  });
  it("requires the Gunung number when loading resumes", () => {
    expect(parseEventForm({ ...base, type: "CONTINUE_LOADING" }).ok).toBe(false);
    expect(parseEventForm({ ...base, type: "CONTINUE_LOADING", gunung: "0" }).ok).toBe(false);
    expect(parseEventForm({ ...base, type: "CONTINUE_LOADING", gunung: "abc" }).ok).toBe(false);
    const ok = parseEventForm({ ...base, type: "CONTINUE_LOADING", gunung: "2" });
    expect(ok.ok && ok.values.gunung).toBe(2);
  });
  it("does not carry a reason or Gunung onto other events", () => {
    const ok = parseEventForm({ ...base, reason: "x", gunung: "3" });
    expect(ok.ok && [ok.values.reason, ok.values.gunung]).toEqual([null, null]);
  });
  it("rejects a missing or impossible time", () => {
    expect(parseEventForm({ ...base, occurredAt: "" }).ok).toBe(false);
    expect(parseEventForm({ ...base, occurredAt: "2026-02-31T10:00" }).ok).toBe(false);
  });
});

describe("event warnings (never block saving)", () => {
  const events = [ev("ARV", "2026-12-19T01:00:00Z"), ev("AS", "2026-12-19T08:50:00Z")];
  it("warns about a time before ARV, a continue without a stop, and a missing A/S", () => {
    expect(eventWarnings(events, { type: "COMP", occurredAt: "2026-12-18T01:00:00Z" })).toContain(
      "Waktu ini lebih awal dari waktu ARV.",
    );
    expect(
      eventWarnings(events, { type: "CONTINUE_LOADING", occurredAt: "2026-12-19T09:00:00Z" }),
    ).toContain("Tidak ada Stop Loading yang sedang berjalan.");
    expect(
      eventWarnings([events[0]!], { type: "COMP", occurredAt: "2026-12-19T09:00:00Z" }),
    ).toContain("A/S belum dicatat.");
  });
  it("is quiet for a normal event", () => {
    const past = [ev("ARV", "2026-12-10T01:00:00Z"), ev("AS", "2026-12-10T08:50:00Z")];
    expect(eventWarnings(past, { type: "COMP", occurredAt: "2026-12-10T12:00:00Z" })).toEqual([]);
  });
});

describe("activity form", () => {
  const good = {
    buyerId: "b",
    jettyId: "j",
    bgName: "  BBA  12 22 ",
    tbName: "",
    arrivalAt: "2026-12-19T16:35",
  };
  it("cleans the input and reads the arrival as Berau time", () => {
    const result = parseActivityForm(good);
    expect(result.ok && result.values).toEqual({
      buyerId: "b",
      jettyId: "j",
      bgName: "BBA 12 22",
      tbName: null,
      arrivalAt: "2026-12-19T08:35:00.000Z",
    });
  });
  it("reports every missing required field in Indonesian", () => {
    const result = parseActivityForm({
      buyerId: "",
      jettyId: "",
      bgName: " ",
      tbName: "",
      arrivalAt: "",
    });
    expect(!result.ok && Object.keys(result.errors).sort()).toEqual([
      "arrivalAt",
      "bgName",
      "buyerId",
      "jettyId",
    ]);
    expect(!result.ok && result.errors.buyerId).toBe("Perusahaan wajib dipilih.");
  });
});

describe("database error messages", () => {
  it("maps known codes and falls back safely", () => {
    expect(activityErrorMessage("CORRECTION_REASON_REQUIRED")).toBe("Alasan koreksi wajib diisi.");
    expect(activityErrorMessage("REASON_REQUIRED")).toBe("Alasan berhenti wajib diisi.");
    expect(activityErrorMessage("ACTIVITY_CLOSED")).toContain("ditutup");
    expect(activityErrorMessage("new row violates row-level security policy")).toContain("izin");
    expect(activityErrorMessage("something odd")).toBe("Terjadi kesalahan. Silakan coba lagi.");
  });
});
