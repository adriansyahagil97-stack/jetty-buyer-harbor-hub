// Permanent regression tests for the rule reader (Tahap 1, parser hardening).
// TEST DATA ONLY: every message is synthetic and marked [UJI]. Phrases taken from the owner's
// specification documents are marked "spek"; none of these are real WhatsApp messages.
// The cases come from the reader audit of 20-12-2026 (docs/jettflow/audit-pembaca-pesan-2026-12-20.md)
// plus the 24 critical cases of the Tahap 1 instruction.
import { describe, expect, it } from "vitest";

import { readWithRules } from "@/lib/intake/rules-reader";
import { exactBargeKey, looseBargeKey, markLookAlikeBarges } from "@/lib/intake/pipeline";
import type { ExtractionItem } from "@/lib/intake/types";

type Exp = Partial<
  Pick<ExtractionItem, "date" | "bg" | "tb" | "buyer" | "jetty" | "reason" | "gunung">
> & { type: string; time: string | null };
type Case =
  | { id: string; text: string; sentAt?: string; ok: Exp[] }
  | { id: string; text: string; sentAt?: string; review: string | true }
  | { id: string; text: string; sentAt?: string; nothing: true };

const H = "[UJI] BG UJI BG 01\n";
const HJ = "[UJI] JETTY 1 BBA\nBG UJI BG 01\n19-12-2026\n";
const ok = (id: string, text: string, ...expect: Exp[]): Case => ({ id, text, ok: expect });
const one = (id: string, line: string, type: string, time: string, extra: Partial<Exp> = {}) =>
  ok(id, H + line, { type, time, ...extra });
const review = (id: string, text: string, note: string | true = true): Case => ({
  id,
  text,
  review: note,
});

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

// ---------------------------------------------------------------------------
// 1. The 90 checks of the reader audit, with the Tahap 1 rules
// ---------------------------------------------------------------------------
const AUDIT: Case[] = [
  // English event words (spek / sintetis)
  review("E01", H + "07:00 Arrival at Jetty", "Jetty tidak disebut"),
  review("E02", H + "22:55 Arrival At Jetty Area", "Jetty tidak disebut"),
  one("E03", "07:30 Alongside", "AS", "07:30"),
  one("E04", "07:30 Along side", "AS", "07:30"),
  one("E05", "07:30 A/S", "AS", "07:30"),
  one("E06", "07:30 All fast", "AS", "07:30"),
  one("E07", "16:55 HCI & IDS", "HCI_IDS", "16:55"),
  one("E08", "16:55 HCI/IDS", "HCI_IDS", "16:55"),
  one("E09", "16:55 IDS", "HCI_IDS", "16:55"),
  one("E10", "07:40 Commenced Loading", "COMM", "07:40"),
  one("E11", "07:40 COMM", "COMM", "07:40"),
  one("E12", "07:40 Start Loading", "COMM", "07:40"),
  // The remark is kept as written, connective words included.
  one("E13", "10:00 Stop loading due to heavy rain", "STOP_LOADING", "10:00", {
    reason: "due to heavy rain",
  }),
  one("E14", "10:00 Stop loading due to crew overshift", "STOP_LOADING", "10:00", {
    reason: "due to crew overshift",
  }),
  one("E15", "07:50 Stop Loading Barge Shifting", "STOP_LOADING", "07:50", {
    reason: "Barge Shifting",
  }),
  one("E16", "10:00 Stop loading due to material out of stock", "STOP_LOADING", "10:00", {
    reason: "due to material out of stock",
  }),
  one("E17", "10:00 Stop loading due to foggy weather", "STOP_LOADING", "10:00", {
    reason: "due to foggy weather",
  }),
  one("E18", "10:00 Stop loading due to conveyor problem", "STOP_LOADING", "10:00", {
    reason: "due to conveyor problem",
  }),
  one("E19", "10:30 Continue loading Gunung ke 4", "CONTINUE_LOADING", "10:30", { gunung: 4 }),
  one("E20", "10:30 Continue loading", "CONTINUE_LOADING", "10:30", { gunung: null }),
  one("E21", "13:00 Completed Loading", "COMP", "13:00"),
  one("E22", "13:00 COMP", "COMP", "13:00"),
  one("E23", "13:30 Final Draft", "FINAL_DRAFT", "13:30"),
  one("E24", "14:00 CSOF", "CSOF", "14:00"),
  one("E25", "14:00 Cast Off", "CSOF", "14:00"),
  one("E26", "14:00 Casted Off", "CSOF", "14:00"),
  // Indonesian
  review("I01", H + "07:00 Tiba di jetty", "Jetty tidak disebut"),
  one("I02", "07:30 Sudah sandar", "AS", "07:30"),
  one("I03", "07:40 Mulai muat", "COMM", "07:40"),
  one("I04", "10:00 Berhenti muat karena hujan", "STOP_LOADING", "10:00", {
    reason: "karena hujan",
  }),
  one("I05", "10:00 Stop muat hujan deras", "STOP_LOADING", "10:00", { reason: "hujan deras" }),
  one("I06", "10:30 Lanjut muat gunung 3", "CONTINUE_LOADING", "10:30", { gunung: 3 }),
  one("I07", "13:00 Selesai muat", "COMP", "13:00"),
  review("I08", H + "14:00 Lepas tali", "tanpa keterangan lepas dari Jetty"),
  review("I09", H + "14:00 Lepas sandar", "tanpa keterangan lepas dari Jetty"),
  one("I10", "10:30 Muat lagi gunung 2", "CONTINUE_LOADING", "10:30", { gunung: 2 }),
  // Typing errors and shorthand
  one("T01", "07:30 Alongsite", "AS", "07:30"),
  review("T02", H + "07:30 Alongsde"), // unknown word: review, never a guess
  one("T03", "07:40 Commance Loading", "COMM", "07:40"),
  one("T04", "13:00 Compleate loading", "COMP", "13:00"),
  one("T05", "10:00 Stop Loding hujan", "STOP_LOADING", "10:00", { reason: "hujan" }),
  one("T06", "10:30 Cont loading gunung 3", "CONTINUE_LOADING", "10:30", { gunung: 3 }),
  one("T07", "10:30 Continue Loading Gn 3", "CONTINUE_LOADING", "10:30", { gunung: 3 }),
  review("T08", H + "07:00 Arival", "Jetty tidak disebut"),
  one("T09", "14:00 Cast of", "CSOF", "14:00"),
  one("T10", "14:00 C/O", "CSOF", "14:00"),
  one("T11", "07.30 alongside", "AS", "07:30"),
  one("T12", "07:30 ALONGSIDE", "AS", "07:30"),
  // ETA, plans and negations never become events
  review("N01", H + "ETA 18:00"),
  review("N02", H + "ETA arrival 18:00", "ETA"),
  review("N03", H + "Estimated arrival 18:00", "Estimated"),
  review("N04", H + "Perkiraan tiba jam 18:00", "Perkiraan"),
  review("N05", H + "ETA tiba 20-12-2026 06:00", "ETA"),
  review("N06", H + "Rencana sandar 15:00", "Rencana"),
  review("N07", H + "Akan sandar jam 15:00", "Akan"),
  review("N08", H + "Next alongside 15:00", "Next"),
  review("N09", H + "Estimasi selesai muat 18:00", "Estimasi"),
  review("N10", H + "ETC completed loading 18:00", "ETC"),
  review("N11", H + "Belum sandar 09:00, antri", "Belum"),
  review("N12", H + "Tunggu sandar 09:00", "Tunggu"),
  review("N13", H + "09:00 belum tiba", "belum"),
  review("N14", H + "Arrival at anchorage 05:00", "anchorage"),
  // Numbers that are not times
  review("U01", H + "Final Draft : FWD 4.50 / MD 4.60 / AFT 4.70", "Jam kejadian tidak tertulis"),
  { id: "U02", text: H + "Draft depan 4.50", nothing: true },
  { id: "U03", text: H + "COB : 7.500 MT", nothing: true },
  { id: "U04", text: H + "Temp 12.40", nothing: true },
  // Time formats
  one("W01", "Alongside jam 7.30 malam", "AS", "19:30"),
  one("W02", "7:30 PM Alongside", "AS", "19:30"),
  one("W03", "0730 Alongside", "AS", "07:30"),
  one("W04", "07:30 WITA Alongside", "AS", "07:30"),
  one("W05", "Pkl 07.30 sandar", "AS", "07:30"),
  // Context: company, jetty, barge, tug, dates
  ok(
    "C01",
    "[UJI]\n*JETTY 2*\n*Barge BBA-12-22,*\n*15-12-2026*\n16:35 Arrival at Jetty\n16:50 Along side\n16:55 HCI & IDS\n17:00 COMM\nTB UJI TB 22\nBG UJI BG 22",
    {
      type: "ARV",
      time: "16:35",
      date: "2026-12-15",
      bg: "UJI BG 22",
      tb: "UJI TB 22",
      buyer: "BBA",
      jetty: "2",
    },
    { type: "AS", time: "16:50", date: "2026-12-15", bg: "UJI BG 22" },
    { type: "HCI_IDS", time: "16:55", date: "2026-12-15", bg: "UJI BG 22" },
    { type: "COMM", time: "17:00", date: "2026-12-15", bg: "UJI BG 22" },
  ),
  ok(
    "C02",
    "[UJI] DAILY ACTIVITY BC\nJETTY 1\nTB : UJI TB 02\nBG : UJI BG 02\n19-12-2026\n08:00 Arrival at Jetty",
    {
      type: "ARV",
      time: "08:00",
      date: "2026-12-19",
      bg: "UJI BG 02",
      tb: "UJI TB 02",
      buyer: "BC",
      jetty: "1",
    },
  ),
  ok("C03", "[UJI] Jetty 1 BBA\nBG UJI BG 03 / TB UJI TB 03\n19/12/2026\n08:00 tiba", {
    type: "ARV",
    time: "08:00",
    date: "2026-12-19",
    bg: "UJI BG 03",
    tb: "UJI TB 03",
    buyer: "BBA",
    jetty: "1",
  }),
  ok("C04", "[UJI] J2 - BC\nBG UJI BG 04\n19-12-2026\n08:00 Arrival", {
    type: "ARV",
    time: "08:00",
    date: "2026-12-19",
    bg: "UJI BG 04",
    buyer: "BC",
    jetty: "2",
  }),
  ok(
    "C05",
    "[UJI] Jetty II\nPerusahaan: bba\nTongkang UJI BG 05\nTugboat UJI TB 05\n19-12-2026\n08:00 Arrival",
    {
      type: "ARV",
      time: "08:00",
      date: "2026-12-19",
      bg: "UJI BG 05",
      tb: "UJI TB 05",
      buyer: "BBA",
      jetty: "2",
    },
  ),
  ok("C06", "[UJI] BG UJI BG 01\n19.12.2026\n08:30 Alongside", {
    type: "AS",
    time: "08:30",
    date: "2026-12-19",
    bg: "UJI BG 01",
  }),
  ok("C07", "[UJI] BG UJI BG 01\nSabtu, 19 Desember 2026\n08:30 Alongside", {
    type: "AS",
    time: "08:30",
    date: "2026-12-19",
    bg: "UJI BG 01",
  }),
  review("C08", "[UJI] BG UJI BG 01\n19-12-26\n08:30 Alongside", "Tanggal tertulis"),
  review("C09", "[UJI] BG UJI BG 01\nKemarin 23:10 Stop loading hujan", "Tanggal tertulis"),
  ok(
    "C10",
    "[UJI] BG UJI BG 01\n19-12-2026\n23:10 Stop loading hujan\n20-12-2026\n00:40 Continue loading gunung 2",
    { type: "STOP_LOADING", time: "23:10", date: "2026-12-19", reason: "hujan" },
    { type: "CONTINUE_LOADING", time: "00:40", date: "2026-12-20", gunung: 2 },
  ),
  // Several events, several barges, follow-ups
  ok(
    "M01",
    "[UJI] JETTY 2\nBG UJI BG 01\n19-12-2026\n07:50 Stop Loading Barge Shifting\n08:00 Continue Loading Gunung ke 2",
    { type: "STOP_LOADING", time: "07:50", reason: "Barge Shifting", jetty: "2" },
    { type: "CONTINUE_LOADING", time: "08:00", gunung: 2, jetty: "2" },
  ),
  ok(
    "M02",
    "[UJI] BG UJI BG 01 07:30 alongside, 07:35 HCI",
    { type: "AS", time: "07:30", bg: "UJI BG 01" },
    { type: "HCI_IDS", time: "07:35", bg: "UJI BG 01" },
  ),
  ok(
    "M03",
    "[UJI] JETTY 1\nBBA\nBG UJI BG 06 TB UJI TB 06\n08:00 Arrival\nBC\nBG UJI BG 07 TB UJI TB 07\n09:00 Arrival",
    { type: "ARV", time: "08:00", bg: "UJI BG 06", tb: "UJI TB 06", buyer: "BBA", jetty: "1" },
    { type: "ARV", time: "09:00", bg: "UJI BG 07", tb: "UJI TB 07", buyer: "BC", jetty: "1" },
  ),
  ok("M04", "[UJI] BBA\nJETTY 1\nHUJAN\nBG UJI BG 01\n10:00 Stop loading", {
    type: "STOP_LOADING",
    time: "10:00",
    bg: "UJI BG 01",
    buyer: "BBA",
  }),
  ok("F01", "[UJI] Update: 10:30 continue loading gunung 3", {
    type: "CONTINUE_LOADING",
    time: "10:30",
    bg: null,
    gunung: 3,
  }),
  review("F02", "[UJI] 10:00-10:45 stop loading hujan", "Rentang waktu"),
  review("F03", "[UJI] Koreksi: BG UJI BG 01 A/S 08:35 bukan 08:30", "Koreksi"),
  ok("W10", "19/12/26, 10.05 - UJI Operator: BG UJI BG 01 sandar 08:30", {
    type: "AS",
    time: "08:30",
    bg: "UJI BG 01",
  }),
  ok("W11", "[19/12/26 10.05] UJI Operator: BG UJI BG 01 sandar 08:30", {
    type: "AS",
    time: "08:30",
    bg: "UJI BG 01",
  }),
];

describe("reader audit cases (90 checks) under the Tahap 1 rules", () => {
  it("has every audit case", () => {
    expect(AUDIT.length).toBe(90);
  });
  for (const c of AUDIT) it(c.id, () => check(c));
});

// ---------------------------------------------------------------------------
// 2. The 24 critical cases of the Tahap 1 instruction (reader side)
// ---------------------------------------------------------------------------
// Sent 19-12-2026 10:00 WITA.
const SENT = "2026-12-19T02:00:00.000Z";

const CRITICAL: Case[] = [
  review("K01 ETA arrival", HJ + "ETA arrival 18:00", "ETA"),
  review("K02 perkiraan tiba", HJ + "Perkiraan tiba jam 18:00", "Perkiraan"),
  review("K03 rencana sandar", HJ + "Rencana sandar 15:00", "Rencana"),
  review("K04 next alongside", HJ + "Next alongside 15:00", "Next"),
  review("K05 belum sandar antre", HJ + "Belum sandar 09:00, antre", "Belum"),
  {
    id: "K06 ETA processed late",
    text: "[UJI] JETTY 1 BBA\nBG UJI BG 01\nETA tiba 19-12-2026 18:00",
    sentAt: SENT,
    review: "ETA",
  },
  {
    id: "K06b written time after the send time",
    text: "[UJI] JETTY 1 BBA\nBG UJI BG 01\nTiba 19-12-2026 18:00",
    sentAt: SENT,
    review: "lebih lambat dari waktu pesan dikirim",
  },
  review(
    "K08 final draft numbers",
    HJ + "Final Draft FWD 4.50 / MD 4.60",
    "Jam kejadian tidak tertulis",
  ),
  ok("K08b final draft with its time", HJ + "13:30 Final Draft FWD 4.50 / MD 4.60", {
    type: "FINAL_DRAFT",
    time: "13:30",
  }),
  ok("K09 jam 7.30 malam", HJ + "Alongside jam 7.30 malam", { type: "AS", time: "19:30" }),
  ok("K10 19.12.2026", "[UJI] BG UJI BG 01\n19.12.2026\n08:30 Alongside", {
    type: "AS",
    time: "08:30",
    date: "2026-12-19",
  }),
  ok("K11 19 Desember 2026", "[UJI] BG UJI BG 01\n19 Desember 2026\n08:30 Alongside", {
    type: "AS",
    time: "08:30",
    date: "2026-12-19",
  }),
  review("K12 lepas sandar", H + "14:00 Lepas sandar", "tanpa keterangan lepas dari Jetty"),
  ok("K12b lepas sandar dari jetty", H + "14:00 Lepas sandar dari Jetty 1", {
    type: "CSOF",
    time: "14:00",
    jetty: "1",
  }),
  review("K13 arrival at anchorage", HJ + "05:00 Arrival at anchorage", "anchorage"),
  review("K14 tiba di muara", HJ + "05:00 Tiba di muara", "muara"),
  ok("K15 Jetty 1 BBA", "[UJI] Jetty 1 BBA\nBG UJI BG 15\n19-12-2026\n08:00 Arrival", {
    type: "ARV",
    time: "08:00",
    jetty: "1",
    buyer: "BBA",
  }),
  ok("K16 J2 - BC", "[UJI] J2 - BC\nBG UJI BG 16\n19-12-2026\n08:00 Arrival", {
    type: "ARV",
    time: "08:00",
    jetty: "2",
    buyer: "BC",
  }),
  ok("K17 HUJAN is a remark", "[UJI] JETTY 1\nHUJAN\nBG UJI BG 01\n10:00 Stop loading HUJAN", {
    type: "STOP_LOADING",
    time: "10:00",
    buyer: null,
    reason: "HUJAN",
  }),
  ok("K18 Jetty II", "[UJI] Jetty II BC\nBG UJI BG 18\n19-12-2026\n08:00 Arrival", {
    type: "ARV",
    time: "08:00",
    jetty: "2",
  }),
  ok("K19 Gn 3", HJ + "10:30 Continue Loading Gn 3", {
    type: "CONTINUE_LOADING",
    time: "10:30",
    gunung: 3,
  }),
  review(
    "K20 ARV without jetty",
    "[UJI] BBA\nBG UJI BG 20\n19-12-2026\n08:00 Arrival",
    "Jetty tidak disebut",
  ),
  // K21: the reader reads "no Gunung" as null; the database rule decides when it is required.
  ok("K21 continue without Gunung", HJ + "10:30 Continue Loading", {
    type: "CONTINUE_LOADING",
    time: "10:30",
    gunung: null,
  }),
  ok("K23 stop reason keeps its letters", HJ + "10:00 Stop Loading HUJAN DERAS", {
    type: "STOP_LOADING",
    time: "10:00",
    reason: "HUJAN DERAS",
  }),
  review("K24a time without pagi/malam", HJ + "Alongside 7.30", "tanpa keterangan pagi/malam"),
  review(
    "K24b invalid date",
    "[UJI] BG UJI BG 01\n19-13-2026\n08:30 Alongside",
    "Tanggal tertulis",
  ),
  review(
    "K24c two dates on one line",
    H + "19-12-2026 / 20-12-2026 08:30 Alongside",
    "Tanggal tertulis",
  ),
  review("K24d am/pm conflict", HJ + "19:30 pagi Alongside", "tidak cocok"),
  review(
    "K24e two jetties",
    "[UJI] Jetty 1 / Jetty 2\nBG UJI BG 01\n19-12-2026\n08:00 Arrival",
    "Lebih dari satu Jetty",
  ),
  review("K24f question", HJ + "Sudah sandar jam 08:30?", "Kalimat tanya"),
  review("K24g tidak jadi", HJ + "Tidak jadi sandar 08:30", "Tidak jadi"),
  review("K24h batal", HJ + "08:30 Sandar batal", "batal"),
  review("K24i plan heading", HJ + "Rencana besok:\n08:30 Alongside\n09:00 HCI", "judul rencana"),
  review("K24j event without time", HJ + "Alongside", "Jam kejadian tidak tertulis"),
];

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
