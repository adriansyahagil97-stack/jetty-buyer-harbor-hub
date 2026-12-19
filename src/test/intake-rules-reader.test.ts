import { describe, expect, it } from "vitest";

import { readWithRules } from "@/lib/intake/rules-reader";
import { SAMPLE_MESSAGES } from "@/lib/intake/sample-messages";

const sample = (key: string) => {
  const found = SAMPLE_MESSAGES.find((message) => message.key === key);
  if (!found) throw new Error(key);
  return found.text;
};

describe("rule reader on the [UJI] test messages", () => {
  it("every sample is marked as test data", () => {
    for (const message of SAMPLE_MESSAGES) {
      expect(message.text.startsWith("[UJI]")).toBe(true);
      expect(message.text).not.toMatch(/PRIMA SAKTI|ROYAL TB/);
    }
  });

  it("reads an arrival with its context lines", () => {
    expect(readWithRules(sample("arrival"))).toEqual([
      {
        event_type: "ARV",
        time: "08:00",
        date: "2026-12-19",
        bg: "UJI BG 01",
        tb: "UJI TB 01",
        buyer: "BBA",
        jetty: "1",
        berthing_code: null,
        reason: null,
        gunung: null,
        confidence: "high",
        evidence: "08:00 Arrival at Jetty",
        note: null,
      },
    ]);
  });

  it("reads WhatsApp bold lines", () => {
    const [item] = readWithRules(sample("alongside"));
    expect(item).toMatchObject({
      event_type: "AS",
      time: "08:30",
      date: "2026-12-19",
      bg: "UJI BG 01",
      jetty: "1",
      confidence: "high",
      evidence: "08:30 Alongside",
    });
  });

  it("ends the barge name where the event word starts", () => {
    const [item] = readWithRules(sample("alongside-again"));
    expect(item).toMatchObject({ event_type: "AS", time: "08:30", bg: "UJI BG 01" });
  });

  it("copies the stop reason and the Gunung number", () => {
    const items = readWithRules(sample("stop-continue"));
    expect(items.map((item) => [item.event_type, item.time, item.reason, item.gunung])).toEqual([
      ["STOP_LOADING", "10:15", "Hujan Deras", null],
      ["CONTINUE_LOADING", "10:50", null, 2],
    ]);
  });

  it("leaves the barge empty when the message does not name it", () => {
    const [item] = readWithRules(sample("no-barge"));
    expect(item).toMatchObject({
      event_type: "STOP_LOADING",
      bg: null,
      jetty: "1",
      reason: "conveyor",
    });
  });

  it("reads several events of one barge", () => {
    expect(readWithRules(sample("finish")).map((item) => item.event_type)).toEqual([
      "COMP",
      "FINAL_DRAFT",
      "CSOF",
    ]);
  });

  it("evidence is always copied from the message", () => {
    for (const message of SAMPLE_MESSAGES) {
      for (const item of readWithRules(message.text)) {
        expect(message.text.includes(item.evidence)).toBe(true);
      }
    }
  });
});

describe("rule reader on the Daily Activity layout", () => {
  const report = [
    "DAILY ACTIVITY  PT. BERAU BARA ABADI",
    "--------------------------------------------",
    "BARGE BBA-12-22",
    "JETTY 2",
    "COB : 5.051,552 MT",
    "-------------------------------------",
    "DATE : 15-12-2026",
    "SHIFT : 2 (MALAM)",
    "-------------------------------------",
    "TB : UJI TB 09",
    "BG : UJI BG 09",
    "-------------------------------------",
    "*-ARV : 16:35 / 15-12-2026*",
    "*-A/S : 17:10 / 15-12-2026*",
    "*-COMM : 17:20 / 15-12-2026*",
    "*-COMP : *",
    "*-FINAL DRAFT : *",
    "*-CSOF : *",
    "",
    "*=====REMARK=====*",
    "Selasa, 15-12-2026",
    "17:15 HCI & IDS",
    "21:00 Stop Loading Barge Shifting",
    "21:30 Continue Loading Gunung ke 3",
    "",
    "TEMPERATURE :",
    "Gunung 1 : 45",
    "DRAFT",
    "FWD : 2.10",
    "MD : -",
    "AFT : -",
  ].join("\n");

  it("reads stamped and remark lines, and ignores numbers that are not times", () => {
    const items = readWithRules(report);
    expect(items.map((item) => [item.event_type, item.time, item.date])).toEqual([
      ["ARV", "16:35", "2026-12-15"],
      ["AS", "17:10", "2026-12-15"],
      ["COMM", "17:20", "2026-12-15"],
      ["HCI_IDS", "17:15", "2026-12-15"],
      ["STOP_LOADING", "21:00", "2026-12-15"],
      ["CONTINUE_LOADING", "21:30", "2026-12-15"],
    ]);
    expect(items[0]).toMatchObject({
      bg: "UJI BG 09",
      tb: "UJI TB 09",
      jetty: "2",
      berthing_code: "BBA-12-22",
    });
    expect(items[4]?.reason).toBe("Barge Shifting");
    expect(items[5]?.gunung).toBe(3);
  });

  it("does not take headings such as DRAFT for a company code", () => {
    for (const item of readWithRules(report)) expect(item.buyer).not.toBe("DRAFT");
  });
});

describe("rule reader stays unsure instead of guessing", () => {
  it("marks a line with two kinds of event as UNKNOWN / low", () => {
    const [item] = readWithRules("[UJI] BG UJI BG 05\n08:00 Arrival & Alongside");
    expect(item).toMatchObject({ event_type: "UNKNOWN", confidence: "low" });
  });

  it("marks a timed line without a known event as UNKNOWN / low", () => {
    const [item] = readWithRules("[UJI] BG UJI BG 05\n08:15 ganti operator");
    expect(item).toMatchObject({ event_type: "UNKNOWN", confidence: "low", time: "08:15" });
  });

  it("returns nothing for a message without times", () => {
    expect(readWithRules("[UJI] selamat pagi semua")).toEqual([]);
  });

  it("never invents a date", () => {
    const [item] = readWithRules("[UJI] BG UJI BG 05\n08:30 Alongside");
    expect(item?.date).toBeNull();
  });
});
