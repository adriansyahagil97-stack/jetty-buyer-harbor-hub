import { describe, expect, it } from "vitest";

import {
  ADDABLE_EVENT_TYPES,
  autoTimes,
  EVENT_LABELS,
  SINGLE_EVENT_TYPES,
  sortEvents,
  type ActivityEvent,
  type EventType,
} from "@/lib/activities";
import { buildRemarkLines, remarkTextForEvent } from "@/lib/daily-report";
import { eventTypeLabel } from "@/lib/intake/display";
import { readWithRules } from "@/lib/intake/rules-reader";
import { INTAKE_EVENT_TYPES } from "@/lib/intake/types";

// Business rule P4-4 (owner decision, 23-12-2026): HCI & IDS is ONE combined event with ONE time.
// Display "HCI & IDS", code HCI_IDS, one line in the chronology, order A/S -> HCI & IDS -> COMM,
// automatic time A/S + 5 minutes. Never two events, never counted twice.
// The database side (one stored event, duplicates, conflicts) is tested in
// docs/jettflow/db-tests/dbtest_hci_ids.sql.

const HEADER = "BBA\nJETTY 1\nTB UJI TB 41\nBG UJI BG 41\n19-12-2026\n";
const read = (body: string) =>
  readWithRules(HEADER + body, { sentAt: "2026-12-19T23:30:00+08:00" });

describe("P4-4 — one combined code and label", () => {
  it('the only code is HCI_IDS, shown as "HCI & IDS"', () => {
    expect(INTAKE_EVENT_TYPES).toContain("HCI_IDS");
    for (const code of ["HCI", "IDS"]) {
      expect(INTAKE_EVENT_TYPES as readonly string[]).not.toContain(code);
      expect(ADDABLE_EVENT_TYPES as readonly string[]).not.toContain(code);
      expect(Object.keys(EVENT_LABELS)).not.toContain(code);
    }
    expect(EVENT_LABELS.HCI_IDS).toBe("HCI & IDS");
    expect(eventTypeLabel("HCI_IDS")).toBe("HCI & IDS");
    expect(remarkTextForEvent({ event_type: "HCI_IDS" } as ActivityEvent)).toBe("HCI & IDS");
  });

  it("HCI & IDS can occur only once per activity", () => {
    expect(SINGLE_EVENT_TYPES).toContain("HCI_IDS");
  });

  it("automatic time: HCI & IDS = A/S + 5, COMM = A/S + 10, so A/S < HCI & IDS < COMM", () => {
    const as = new Date("2026-12-19T08:30:00+08:00").toISOString();
    const { hciIds, comm } = autoTimes(as);
    expect(new Date(hciIds).getTime() - new Date(as).getTime()).toBe(5 * 60_000);
    expect(new Date(comm).getTime() - new Date(as).getTime()).toBe(10 * 60_000);
  });
});

describe("P4-4 — the reader gives one HCI_IDS reading per line, never HCI and IDS apart", () => {
  it.each([
    "08:35 HCI & IDS",
    "HCI & IDS 08:35",
    "08:35 HCI/IDS",
    "08:35 HCI-IDS",
    "08:35 HCI dan IDS",
    "08:35 HCI + IDS",
    "08:35 HCI, IDS",
    "08:35 hci&ids",
    "08:35 IDS & HCI",
    "08:35 HCI",
    "08:35 IDS",
  ])("%s → exactly one HCI_IDS at 08:35", (line) => {
    const items = read(line);
    expect(items).toHaveLength(1);
    expect(items[0]?.event_type).toBe("HCI_IDS");
    expect(items[0]?.time).toBe("08:35");
    expect(items[0]?.confidence).toBe("high");
  });

  it("HCI and IDS written with their own times are both HCI_IDS (the database keeps one event)", () => {
    for (const body of ["08:35 HCI\n08:35 IDS", "08:35 HCI, 08:35 IDS", "08:35 HCI, 08:36 IDS"]) {
      const items = read(body);
      expect(items.length, body).toBe(2);
      expect(
        items.every((item) => item.event_type === "HCI_IDS"),
        body,
      ).toBe(true);
    }
  });

  it("A/S, HCI & IDS and COMM on one line stay in that order, one HCI_IDS", () => {
    const items = read("08:30 alongside, 08:35 HCI & IDS, 08:40 comm");
    expect(items.map((item) => [item.event_type, item.time])).toEqual([
      ["AS", "08:30"],
      ["HCI_IDS", "08:35"],
      ["COMM", "08:40"],
    ]);
  });
});

describe("P4-4 — chronology and DAR", () => {
  let n = 0;
  const ev = (
    event_type: EventType,
    wita: string,
    source: ActivityEvent["source"] = "AUTO",
  ): ActivityEvent => ({
    id: `e${++n}`,
    activity_id: "a1",
    event_type,
    occurred_at: new Date(`${wita}:00+08:00`).toISOString(),
    source,
    reason: null,
    gunung: null,
    source_text: null,
  });

  it("the chronology lists A/S, then HCI & IDS, then COMM", () => {
    const sorted = sortEvents([
      ev("COMM", "2026-12-19T08:40"),
      ev("HCI_IDS", "2026-12-19T08:35"),
      ev("AS", "2026-12-19T08:30", "AI"),
    ]);
    expect(sorted.map((event) => event.event_type)).toEqual(["AS", "HCI_IDS", "COMM"]);
  });

  it("the DAR REMARK shows HCI & IDS as one line with one time", () => {
    const groups = buildRemarkLines(
      [
        ev("AS", "2026-12-19T08:30", "AI"),
        ev("HCI_IDS", "2026-12-19T08:35"),
        ev("COMM", "2026-12-19T08:40"),
      ],
      [],
    );
    const lines = groups.flatMap((group) => group.lines);
    expect(lines.filter((line) => /HCI|IDS/.test(line))).toEqual(["08:35 HCI & IDS"]);
  });
});
