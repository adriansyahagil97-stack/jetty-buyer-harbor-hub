import { describe, expect, it } from "vitest";

import { readWithRules } from "@/lib/intake/rules-reader";
import type { ExtractionItem } from "@/lib/intake/types";

// Phase 4 classification corpus. Expectations come from the business rules
// (docs/JETTYFLOW_BUSINESS_RULES.md on branch docs/business-rules), not from what the reader happens to do:
//   BR-O-05  ETA, plans, queues and questions never become actual events
//   BR-O-06  ambiguous messages go to review (here: never "high")
//   BR-O-08  dates, times, Gunung, names are never invented
//   BR-L-02/03/04  every Stop/Continue is its own record; reasons as written; Gunung only when written
// "high" is the only confidence the database may apply without a person; everything else is reviewed.
// All names are test data ("UJI ...").

const HEADER = "BBA\nJETTY 1\nTB UJI TB 41\nBG UJI BG 41\n19-12-2026\n";
// Sent late on the same day, so no event time below is "in the future".
const SENT = "2026-12-19T23:30:00+08:00";

const read = (text: string) => readWithRules(text, { sentAt: SENT });
const lineItems = (body: string) => read(HEADER + body).filter((item) => item.evidence === body);

type Known = [string, ExtractionItem["event_type"], string];

// 1. Known operational messages: spelling, case, abbreviations and layout variations.
const OPERATIONAL: Known[] = [
  ["08:00 Arrival at Jetty", "ARV", "08:00"],
  ["08:00 ARV", "ARV", "08:00"],
  ["arv 08.00", "ARV", "08:00"],
  ["Tiba di jetty 08:00", "ARV", "08:00"],
  ["0800 arrived jetty 1", "ARV", "08:00"],
  ["08:30 Alongside", "AS", "08:30"],
  ["A/S 08:30", "AS", "08:30"],
  ["a / s 08.30", "AS", "08:30"],
  ["ALL FAST 08:30", "AS", "08:30"],
  ["sandar 08.30", "AS", "08:30"],
  ["08:35 HCI", "HCI_IDS", "08:35"],
  ["08:35 IDS", "HCI_IDS", "08:35"],
  ["08:35 HCI & IDS", "HCI_IDS", "08:35"],
  ["08:40 Commenced Loading", "COMM", "08:40"],
  ["COMM 08:40", "COMM", "08:40"],
  ["mulai muat 08:40", "COMM", "08:40"],
  ["10:00 Stop Loading heavy rain", "STOP_LOADING", "10:00"],
  ["10:00 STOP LOADING DUE TO BARGE SHIFTING", "STOP_LOADING", "10:00"],
  ["10:00 stop loading A2B cleaning", "STOP_LOADING", "10:00"],
  ["10:30 Continue Loading gunung 5", "CONTINUE_LOADING", "10:30"],
  ["10:30 cont loading gn 12", "CONTINUE_LOADING", "10:30"],
  ["13:00 Completed Loading", "COMP", "13:00"],
  ["COMP 13:00", "COMP", "13:00"],
  ["selesai muat 13.00", "COMP", "13:00"],
  ["13:05 Final Draft", "FINAL_DRAFT", "13:05"],
  ["final draft survey 13:05", "FINAL_DRAFT", "13:05"],
  ["14:00 CSOF", "CSOF", "14:00"],
  ["14:00 Cast Off", "CSOF", "14:00"],
  ["cast of 14:00", "CSOF", "14:00"],
  ["lepas sandar jetty 14:00", "CSOF", "14:00"],
];

describe("Phase 4 — operational classification", () => {
  it.each(OPERATIONAL)(
    "%s → %s at %s, with company, jetty and barge from the message",
    (line, type, time) => {
      const items = lineItems(line);
      expect(items).toHaveLength(1);
      const item = items[0]!;
      expect(item.event_type).toBe(type);
      expect(item.confidence).toBe("high");
      expect(item.time).toBe(time);
      expect(item.date).toBe("2026-12-19");
      expect(item.buyer).toBe("BBA");
      expect(item.jetty).toBe("1");
      expect(item.bg).toBe("UJI BG 41");
      expect(item.tb).toBe("UJI TB 41");
      // Source trace (BR-O-03): the exact line of the original message.
      expect(item.evidence).toBe(line);
    },
  );

  it("CSOF and Cast Off are the same event type (stored as CSOF)", () => {
    expect(lineItems("14:00 Cast Off")[0]?.event_type).toBe("CSOF");
    expect(lineItems("14:00 CSOF")[0]?.event_type).toBe("CSOF");
  });

  it("company, jetty and barge are never filled in when the message does not state them", () => {
    const [item] = read("08:30 Alongside");
    expect(item?.event_type).toBe("AS");
    expect(item?.buyer).toBeNull();
    expect(item?.jetty).toBeNull();
    expect(item?.bg).toBeNull();
    expect(item?.tb).toBeNull();
    expect(item?.date).toBeNull();
  });

  it("a full report gives one item per event, in message order, no event twice", () => {
    const items = read(
      HEADER +
        "08:00 Arrival at Jetty\n08:30 Alongside\n08:40 Commenced Loading\n13:00 Completed Loading\n13:05 Final Draft\n14:00 Cast Off",
    );
    expect(items.map((item) => item.event_type)).toEqual([
      "ARV",
      "AS",
      "COMM",
      "COMP",
      "FINAL_DRAFT",
      "CSOF",
    ]);
    expect(items.every((item) => item.confidence === "high")).toBe(true);
  });

  it("an arrival somewhere other than a jetty is not an ARV that can be applied", () => {
    for (const line of [
      "08:00 Arrival at anchorage",
      "08:00 tiba di muara",
      "08:00 arrived buoy",
    ]) {
      expect(
        lineItems(line).every((item) => item.confidence === "low"),
        line,
      ).toBe(true);
    }
  });
});

// 2. Non-operational messages.
const NON_OPERATIONAL = [
  "TEST JETTYFLOW",
  "Selamat pagi pak",
  "Terima kasih banyak",
  "ok siap",
  "Nomor HP saya 081234567890",
  "Makan siang dulu 12:00",
  "Besok jam 10.30 rapat di kantor",
  "Selamat ulang tahun pak Budi",
  "📷 Foto",
  "Pesan ini telah dihapus",
];

describe("Phase 4 — non-operational classification", () => {
  it.each(NON_OPERATIONAL)("%s: no event type, nothing that can be applied", (text) => {
    for (const item of read(text)) {
      expect(item.event_type).toBe("UNKNOWN");
      expect(item.confidence).toBe("low");
    }
  });

  it("chat without any time or event word gives no item at all (stored as not operational)", () => {
    for (const text of ["TEST JETTYFLOW", "Selamat pagi pak", "Terima kasih banyak", "ok siap"]) {
      expect(read(text), text).toEqual([]);
    }
  });
});

// 3. Ambiguous and incomplete messages.
describe("Phase 4 — ambiguous and incomplete messages", () => {
  it("an event without a barge keeps the barge empty (the database sends it to review)", () => {
    const [item] = read("BBA JETTY 1\n19-12-2026\n10:00 Stop Loading hujan");
    expect(item?.event_type).toBe("STOP_LOADING");
    expect(item?.bg).toBeNull();
  });

  it.each([
    ["Stop loading", "STOP_LOADING"],
    ["Continue loading gunung 3", "CONTINUE_LOADING"],
    ["Alongside", "AS"],
    ["HCI", "HCI_IDS"],
    ["IDS", "HCI_IDS"],
  ])("%s without a time: no time invented, low", (body) => {
    const items = lineItems(body);
    expect(items).toHaveLength(1);
    expect(items[0]?.time).toBeNull();
    expect(items[0]?.confidence).toBe("low");
    expect(items[0]?.note).toContain("Jam kejadian tidak tertulis");
  });

  it.each([
    "08:30 Alongside 08:35",
    "08:30 alongside 08:45 comm",
    "COMP 13:00 / Final Draft 13:05",
    "07:30 - 08:00 stop loading hujan",
    "Alongside?",
    "Sudah sandar belum?",
    "08:30 alongside jetty 1 jetty 2",
    "BBA BC 08:30 alongside",
    "8.30 alongside",
    // "08:30 malam" is 20:30 under the agreed time rule (6–11 malam → evening): not ambiguous. "1.30 malam" is.
    "1.30 malam alongside",
    "08:30 alongside 18-12-2026 19-12-2026",
  ])("%s: two readings possible, or unclear: never high", (body) => {
    const items = lineItems(body);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.confidence).toBe("low");
      expect(item.note).toBeTruthy();
    }
  });

  it("an unknown remark with a time is offered to review as an unknown event, not guessed", () => {
    for (const body of [
      "10:00 Heavy Rain",
      "10:00 Barge Shifting",
      "10:00 A2B Cleaning",
      "10:00 genset mati",
    ]) {
      const items = lineItems(body);
      expect(items).toHaveLength(1);
      expect(items[0]?.event_type, body).toBe("UNKNOWN");
      expect(items[0]?.confidence).toBe("low");
    }
  });

  it("a jetty number is never read from the hour of a time behind it", () => {
    for (const body of [
      "Tiba di jetty 08:00",
      "lepas sandar jetty 14:00",
      "alongside dermaga 09.30",
    ]) {
      expect(read("BG UJI BG 41\n" + body)[0]?.jetty, body).toBeNull();
    }
    expect(read("BG UJI BG 41\nalongside jetty 2 09:30")[0]?.jetty).toBe("2");
    expect(read("BG UJI BG 41\nalongside J1 09:30")[0]?.jetty).toBe("1");
  });

  it("a two-digit year is not guessed", () => {
    const [item] = read("BG UJI BG 41\n19-12-26\n08:30 alongside");
    expect(item?.date).toBeNull();
    expect(item?.confidence).toBe("low");
  });
});

// 4. Plans, estimates and schedules (BR-O-05): never offered as an event type, so a review cannot make
// one an actual event with one tap.
const PLANS = [
  "ETA 14:00",
  "ETA jetty 14:00 ARV",
  "ETB 15:00",
  "Akan dilakukan HCI 08:35",
  "Perkiraan selesai pukul 18:00",
  "Estimasi COMP 18:00",
  "Rencana alongside 09:00",
  "Rencananya sandar 09:00",
  "Jadwal besok ARV 08:00",
  "Jadwal ARV 08:00 tgl 20-12-2026",
  "Dijadwalkan sandar 09:00",
  "Schedule alongside 09:00",
  "Scheduled arrival 10:00",
  "Expected arrival 10:00",
  "Next alongside 09:00",
  "Barge masih antre, sandar 09:00",
  "Menunggu alongside 09:00",
  "Belum sandar 09:00",
  "Alongside batal 09:00",
  "Koreksi: alongside 08:30",
];

describe("Phase 4 — ETA and planning filters", () => {
  it.each(PLANS)("%s: not an event", (body) => {
    const items = read(HEADER + body);
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.event_type).toBe("UNKNOWN");
      expect(item.confidence).toBe("low");
    }
  });

  it("plan lines without a time give no item", () => {
    expect(read("Rencana loading malam ini")).toEqual([]);
    expect(read("Barge masih antre")).toEqual([]);
  });

  it("a plan heading makes the list under it plans too", () => {
    const items = read(HEADER + "Jadwal besok:\n08:00 ARV\n08:30 Alongside");
    expect(items).toHaveLength(2);
    expect(items.every((item) => item.event_type === "UNKNOWN")).toBe(true);
  });
});

// 5. Stop and Continue (BR-L-01..04, BR-L-06).
describe("Phase 4 — Stop / Continue", () => {
  it("several cycles in one message: each one separate, in order, reasons as written, Gunung only when written", () => {
    const items = read(
      HEADER +
        "10:00 Stop Loading heavy rain\n10:30 Continue Loading gunung 5\n11:00 Stop loading due to barge shifting\n" +
        "11:20 Continue loading gn 7\n12:00 Stop loading A2B cleaning\n12:15 Continue loading",
    );
    expect(items.map((item) => [item.event_type, item.time, item.reason, item.gunung])).toEqual([
      ["STOP_LOADING", "10:00", "heavy rain", null],
      ["CONTINUE_LOADING", "10:30", null, 5],
      ["STOP_LOADING", "11:00", "due to barge shifting", null],
      ["CONTINUE_LOADING", "11:20", null, 7],
      ["STOP_LOADING", "12:00", "A2B cleaning", null],
      ["CONTINUE_LOADING", "12:15", null, null],
    ]);
  });

  it("a Stop without a reason keeps the reason empty (not invented)", () => {
    const [item] = lineItems("10:00 Stop Loading");
    expect(item?.event_type).toBe("STOP_LOADING");
    expect(item?.reason).toBeNull();
  });

  it("a waiting reason after the Stop word is the reason, not a plan", () => {
    const [item] = lineItems("10:00 Stop loading menunggu assist tug");
    expect(item?.event_type).toBe("STOP_LOADING");
    expect(item?.confidence).toBe("high");
    expect(item?.reason).toBe("menunggu assist tug");
  });

  it("Gunung numbers are never taken from anywhere but the Continue line", () => {
    const items = read(HEADER + "Gunung 7\n10:30 Continue Loading");
    expect(items).toHaveLength(1);
    expect(items[0]?.gunung).toBeNull();
  });
});
