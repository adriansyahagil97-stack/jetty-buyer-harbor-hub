import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { ActivityEvent, EventType } from "@/lib/activities";
import {
  buildDailyReport,
  buildRemarkLines,
  defaultReportDate,
  reportReadiness,
  type ReportInput,
} from "@/lib/daily-report";

let n = 0;
function ev(
  event_type: EventType,
  wita: string,
  extra: Partial<ActivityEvent> = {},
): ActivityEvent {
  n += 1;
  return {
    id: `e${n}`,
    activity_id: "a1",
    event_type,
    occurred_at: new Date(`${wita}:00+08:00`).toISOString(),
    source: "MANUAL",
    reason: null,
    gunung: null,
    source_text: null,
    ...extra,
  };
}

// Test data below is made up to exercise the layout; it is not a real operational record.
const events = [
  ev("ARV", "2026-12-19T16:35"),
  ev("AS", "2026-12-19T16:50"),
  ev("HCI_IDS", "2026-12-19T16:55", { source: "AUTO" }),
  ev("COMM", "2026-12-19T17:00", { source: "AUTO" }),
  ev("STOP_LOADING", "2026-12-19T19:00", { reason: "Barge Shifting" }),
  ev("CONTINUE_LOADING", "2026-12-19T19:10", { gunung: 2 }),
  ev("COMP", "2026-12-20T01:30"),
  ev("FINAL_DRAFT", "2026-12-20T02:00"),
  ev("CSOF", "2026-12-20T02:30"),
];

const input: ReportInput = {
  companyName: "PT. BERAU BARA ABADI",
  berthingCode: "BBA-12-28",
  jettyNumber: 2,
  cob: "5.051,552",
  reportDate: events[8]!.occurred_at,
  shift: "2 (MALAM)",
  tbName: "TB PRIMA SAKTI 17",
  bgName: "BG BBA 12 28",
  events,
  remarks: [
    {
      occurred_at: new Date("2026-12-19T22:00:00+08:00").toISOString(),
      line_text: "Cuaca cerah",
      line_order: 1,
    },
  ],
  temperatures: [
    { label: "Gunung 1", value_raw: "32" },
    { label: "Gunung 2", value_raw: "33" },
  ],
  draft: { fwd: "4,900.418", md: "5.100", aft: null },
  masterJettyName: "HERYANSYAH",
};

describe("Daily Activity report", () => {
  const text = buildDailyReport(input);

  it("renders the full report in the approved layout", () => {
    expect(text).toBe(
      [
        "DAILY ACTIVITY  PT. BERAU BARA ABADI",
        "--------------------------------------------",
        "BARGE BBA-12-28",
        "JETTY 2",
        "COB : 5.051,552 MT",
        "-------------------------------------",
        "DATE : 20-12-2026",
        "SHIFT : 2 (MALAM)",
        "-------------------------------------",
        "TB : TB PRIMA SAKTI 17",
        "BG : BG BBA 12 28",
        "-------------------------------------",
        "*-ARV : 16:35 / 19-12-2026*",
        "*-A/S : 16:50 / 19-12-2026*",
        "*-COMM : 17:00 / 19-12-2026*",
        "*-COMP : 01:30 / 20-12-2026*",
        "*-FINAL DRAFT : 02:00 / 20-12-2026*",
        "*-CSOF : 02:30 / 20-12-2026*",
        "",
        "*=====REMARK=====*",
        "Sabtu, 19-12-2026",
        "16:55 HCI & IDS",
        "19:00 Stop Loading Barge Shifting",
        "19:10 Continue Loading Gunung ke 2",
        "22:00 Cuaca cerah",
        "",
        "TEMPERATURE :",
        "Gunung 1 : 32",
        "Gunung 2 : 33",
        "DRAFT",
        "FWD : 4,900.418",
        "MD : 5.100",
        "AFT : -",
        "",
        "*=====MASTER JETTY=====*",
        "*(PT. SEN)*",
        "HERYANSYAH",
      ].join("\n"),
    );
  });

  it("shows HCI & IDS as one combined line, never as two", () => {
    expect(text).toContain("16:55 HCI & IDS");
    expect(text).not.toMatch(/HCI\s*$/m);
    expect(text.match(/HCI/g)).toHaveLength(1);
  });

  it("keeps the number formats exactly as typed", () => {
    expect(text).toContain("COB : 5.051,552 MT");
    expect(text).toContain("FWD : 4,900.418");
  });

  it("follows every static line of docs/jettflow/report-formats.md, in order", () => {
    const doc = readFileSync(
      path.resolve(__dirname, "../../docs/jettflow/report-formats.md"),
      "utf8",
    );
    const block = /## 1\. Daily Activity[\s\S]*?```text\n([\s\S]*?)```/.exec(doc)?.[1] ?? "";
    expect(block).not.toBe("");
    const outputLines = text.split("\n");
    let cursor = 0;
    for (const templateLine of block.split("\n")) {
      if (templateLine.trim() === "") continue;
      const prefix = templateLine.split(/<|\.\.\.|jj:mm/)[0] ?? "";
      if (prefix.trim() === "") continue;
      const at = outputLines.findIndex(
        (line, i) => i >= cursor && line.startsWith(prefix.trimEnd()),
      );
      expect(
        at,
        `template line "${templateLine}" is missing or out of order`,
      ).toBeGreaterThanOrEqual(0);
      cursor = at + 1;
    }
  });

  it("leaves parts without data empty and writes an empty draft as '-'", () => {
    const empty = buildDailyReport({
      ...input,
      berthingCode: null,
      jettyNumber: null,
      cob: null,
      shift: null,
      tbName: null,
      events: [events[0]!],
      remarks: [],
      temperatures: [],
      draft: null,
      masterJettyName: null,
    });
    expect(empty).toContain("BARGE\nJETTY\nCOB :\n");
    expect(empty).toContain("SHIFT :\n");
    expect(empty).toContain("*-A/S : *");
    expect(empty).toContain("FWD : -\nMD : -\nAFT : -");
    expect(empty).toContain("TEMPERATURE :\nDRAFT");
  });

  it("treats a stored CAST_OFF as CSOF", () => {
    const old = events.map((e) =>
      e.event_type === "CSOF" ? { ...e, event_type: "CAST_OFF" as const } : e,
    );
    expect(buildDailyReport({ ...input, events: old })).toContain("*-CSOF : 02:30 / 20-12-2026*");
  });
});

describe("remark lines", () => {
  it("groups by day, sorts by time and prints repeated stops and continues", () => {
    const groups = buildRemarkLines(
      [
        ev("STOP_LOADING", "2026-12-19T23:50", { reason: "Heavy rain" }),
        ev("CONTINUE_LOADING", "2026-12-20T00:20", { gunung: 3 }),
        ev("STOP_LOADING", "2026-12-19T07:50", { reason: "Barge Shifting" }),
        ev("CONTINUE_LOADING", "2026-12-19T08:00", { gunung: 2 }),
      ],
      [],
    );
    expect(groups).toEqual([
      {
        dayLabel: "Sabtu, 19-12-2026",
        lines: [
          "07:50 Stop Loading Barge Shifting",
          "08:00 Continue Loading Gunung ke 2",
          "23:50 Stop Loading Heavy rain",
        ],
      },
      { dayLabel: "Minggu, 20-12-2026", lines: ["00:20 Continue Loading Gunung ke 3"] },
    ]);
  });

  it("does not print a remark twice when it repeats an event line", () => {
    const groups = buildRemarkLines(
      [ev("HCI_IDS", "2026-12-19T16:55")],
      [
        {
          occurred_at: new Date("2026-12-19T16:55:00+08:00").toISOString(),
          line_text: "HCI & IDS",
          line_order: 0,
        },
      ],
    );
    expect(groups[0]?.lines).toEqual(["16:55 HCI & IDS"]);
  });

  it("never invents a Gunung number", () => {
    const groups = buildRemarkLines([ev("CONTINUE_LOADING", "2026-12-19T08:00")], []);
    expect(groups[0]?.lines).toEqual(["08:00 Continue Loading"]);
  });

  it("keeps remarks without a time after the timed ones", () => {
    const groups = buildRemarkLines(
      [ev("HCI_IDS", "2026-12-19T16:55")],
      [{ occurred_at: null, line_text: "Catatan umum", line_order: 0 }],
    );
    expect(groups[0]?.lines).toEqual(["16:55 HCI & IDS", "Catatan umum"]);
  });
});

describe("report readiness and date", () => {
  it("is ready only from ARV to CSOF with no stop left open", () => {
    expect(reportReadiness(events)).toEqual({ ready: true, missing: [] });
    expect(reportReadiness(events.slice(0, 4)).missing).toEqual(["COMP", "CSOF"]);
    const open = [...events, ev("STOP_LOADING", "2026-12-20T03:00", { reason: "x" })];
    expect(reportReadiness(open).ready).toBe(false);
  });
  it("defaults DATE to the CSOF day, else the latest event, else the fallback", () => {
    expect(defaultReportDate(events, "2020-01-01T00:00:00Z")).toBe(events[8]!.occurred_at);
    expect(defaultReportDate(events.slice(0, 2), "2020-01-01T00:00:00Z")).toBe(
      events[1]!.occurred_at,
    );
    expect(defaultReportDate([], "2020-01-01T00:00:00Z")).toBe("2020-01-01T00:00:00Z");
  });
});
