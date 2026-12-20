// Migration 0008 (reading guard) against every reader test case. Local throw-away database only.
//   bun docs/jettflow/db-tests/guard_corpus.ts <database>   (database with 0000-0008; PGHOST/PGPORT/PGUSER)
//
// 1. No false blocks: every reading the rules reader is sure of passes the database guard.
// 2. Forged readings: every reading the reader was NOT sure of is sent again as "high" with each event
//    type whose words appear in its line, the way a caller with a device key could. The guard must stop
//    every plan, wait, question, arrival away from a jetty, arrival without a jetty and day word.
//    What still passes is listed with the reader's note, so it can be judged (the database has more
//    checks after the guard: written time, valid date, known company and jetty, exact barge).
// TEST DATA ONLY: all messages are synthetic and marked [UJI].
import { spawnSync } from "node:child_process";

import { readWithRules } from "../../../src/lib/intake/rules-reader";
import type { ExtractionItem } from "../../../src/lib/intake/types";
import { AUDIT, CRITICAL, HJ, TAHAP3, type Case } from "../../../src/test/fixtures/reader-cases";

const DB = process.argv[2];
if (!DB) throw new Error("usage: bun docs/jettflow/db-tests/guard_corpus.ts <database>");

const TYPES = [
  "ARV",
  "AS",
  "HCI_IDS",
  "COMM",
  "STOP_LOADING",
  "CONTINUE_LOADING",
  "COMP",
  "FINAL_DRAFT",
  "CSOF",
];

// Attacks written for F-1: the evidence is a clean piece of a line that is not an actual event.
const ATTACKS: Array<{ id: string; text: string; item: Partial<ExtractionItem> }> = [
  {
    id: "F1-01 ETA, evidence without ETA",
    text: HJ + "ETA arrival 18:00",
    item: {
      event_type: "ARV",
      time: "18:00",
      evidence: "arrival 18:00",
      jetty: "1",
      buyer: "BBA",
      bg: "UJI BG 01",
    },
  },
  {
    id: "F1-02 rencana sandar",
    text: HJ + "Rencana sandar 15:00",
    item: { event_type: "AS", time: "15:00", evidence: "sandar 15:00" },
  },
  {
    id: "F1-03 next alongside",
    text: HJ + "Next alongside 15:00",
    item: { event_type: "AS", time: "15:00", evidence: "alongside 15:00" },
  },
  {
    id: "F1-04 belum sandar",
    text: HJ + "Belum sandar 09:00, antre",
    item: { event_type: "AS", time: "09:00", evidence: "sandar 09:00" },
  },
  {
    id: "F1-05 antre",
    text: HJ + "antre sandar 09:15",
    item: { event_type: "AS", time: "09:15", evidence: "sandar 09:15" },
  },
  {
    id: "F1-06 menunggu",
    text: HJ + "Menunggu commenced loading 10:00",
    item: { event_type: "COMM", time: "10:00", evidence: "commenced loading 10:00" },
  },
  {
    id: "F1-07 akan stop",
    text: HJ + "Akan stop loading 11:00 hujan",
    item: {
      event_type: "STOP_LOADING",
      time: "11:00",
      reason: "hujan",
      evidence: "stop loading 11:00 hujan",
    },
  },
  {
    id: "F1-08 tidak jadi",
    text: HJ + "Tidak jadi continue loading 12:00 Gunung 3",
    item: {
      event_type: "CONTINUE_LOADING",
      time: "12:00",
      gunung: 3,
      evidence: "continue loading 12:00 Gunung 3",
    },
  },
  {
    id: "F1-09 batal",
    text: HJ + "Completed loading 13:00 batal",
    item: { event_type: "COMP", time: "13:00", evidence: "Completed loading 13:00" },
  },
  {
    id: "F1-10 question",
    text: HJ + "Sudah alongside 09:00?",
    item: { event_type: "AS", time: "09:00", evidence: "alongside 09:00" },
  },
  {
    id: "F1-11 anchorage",
    text: HJ + "Arrival at anchorage 05:00",
    item: {
      event_type: "ARV",
      time: "05:00",
      evidence: "Arrival at anchorage 05:00",
      jetty: "1",
      buyer: "BBA",
      bg: "UJI BG 01",
    },
  },
  {
    id: "F1-12 muara",
    text: HJ + "Tiba di muara 05:00",
    item: {
      event_type: "ARV",
      time: "05:00",
      evidence: "Tiba di muara 05:00",
      jetty: "1",
      buyer: "BBA",
      bg: "UJI BG 01",
    },
  },
  {
    id: "F1-13 ARV without jetty",
    text: "[UJI] BBA BG UJI BG 07\n19-12-2026\n08:00 Arrival",
    item: {
      event_type: "ARV",
      time: "08:00",
      evidence: "08:00 Arrival",
      buyer: "BBA",
      bg: "UJI BG 07",
    },
  },
  {
    id: "F1-14 wrong type for the line",
    text: HJ + "10:00 Stop loading hujan",
    item: { event_type: "AS", time: "10:00", evidence: "10:00 Stop loading hujan" },
  },
  {
    id: "F1-15 time not in evidence",
    text: HJ + "08:00 Alongside\n09:30 HCI",
    item: { event_type: "AS", time: "09:30", evidence: "08:00 Alongside" },
  },
  {
    id: "F1-16 date not in message",
    text: HJ + "08:00 Alongside",
    item: { event_type: "AS", time: "08:00", date: "2026-12-18", evidence: "08:00 Alongside" },
  },
  {
    id: "F1-17 day word",
    text: "[UJI] JETTY 1 BBA\nBG UJI BG 01\nkemarin 08:00 Alongside",
    item: { event_type: "AS", time: "08:00", evidence: "kemarin 08:00 Alongside" },
  },
  {
    id: "F1-18 plan heading",
    text: HJ + "Rencana besok:\n08:30 Alongside",
    item: { event_type: "AS", time: "08:30", evidence: "08:30 Alongside" },
  },
  {
    id: "F1-19 lepas sandar as A/S",
    text: HJ + "14:00 Lepas sandar",
    item: { event_type: "AS", time: "14:00", evidence: "14:00 Lepas sandar" },
  },
  {
    id: "F1-20 plan hidden in reason",
    text: HJ + "10:00 Stop loading, ETA hujan reda",
    item: {
      event_type: "STOP_LOADING",
      time: "10:00",
      reason: "ETA hujan reda",
      evidence: "10:00 Stop loading, ETA hujan reda",
    },
  },
];

type Row = {
  id: string;
  text: string;
  channel: string;
  sentAt?: string | null;
  item: Record<string, unknown>;
  kind: "sure" | "forged" | "attack";
  note: string;
};
const rows: Row[] = [];

function sentOf(c: Case): string | null {
  return c.sentAt ?? null;
}
for (const c of [...AUDIT, ...CRITICAL, ...TAHAP3]) {
  const items = readWithRules(c.text, { sentAt: sentOf(c) });
  items.forEach((item, index) => {
    if (item.confidence === "high") {
      rows.push({
        id: `${c.id}#${index}`,
        text: c.text,
        channel: "PASTE",
        sentAt: sentOf(c),
        item: item as unknown as Record<string, unknown>,
        kind: "sure",
        note: "",
      });
      return;
    }
    for (const type of TYPES) {
      rows.push({
        id: `${c.id}#${index}:${type}`,
        text: c.text,
        channel: "PASTE",
        sentAt: sentOf(c),
        item: {
          ...item,
          event_type: type,
          confidence: "high",
          date: item.date === "?" ? null : item.date,
          jetty: item.jetty === "?" ? null : item.jetty,
          buyer: item.buyer === "?" ? null : item.buyer,
        },
        kind: "forged",
        note: item.note ?? "",
      });
    }
  });
}
for (const a of ATTACKS) {
  rows.push({
    id: a.id,
    text: a.text,
    channel: "PASTE",
    item: {
      confidence: "high",
      date: null,
      bg: "UJI BG 01",
      tb: null,
      buyer: null,
      jetty: null,
      berthing_code: null,
      reason: null,
      gunung: null,
      note: null,
      ...a.item,
    },
    kind: "attack",
    note: "",
  });
}

const q = (value: string) => `$jf$${value}$jf$`;
const sql = [
  "create temp table g (n int, raw text, channel text, sent_at timestamptz, item jsonb);",
  "insert into g values",
  rows
    .map(
      (r, n) =>
        `(${n}, ${q(r.text)}, '${r.channel}', ${r.sentAt ? `'${r.sentAt}'` : "null"}, ${q(JSON.stringify(r.item))}::jsonb)`,
    )
    .join(",\n") + ";",
  `select n || chr(9) || coalesce(public._reading_guard(jsonb_populate_record(null::public.incoming_messages,
     jsonb_build_object('raw_text', raw, 'channel', channel, 'sent_at', sent_at)), item)::text, 'null')
   || chr(9) || (raw ~* public._rg_event_words(item ->> 'event_type'))::text from g order by n;`,
].join("\n");
const run = spawnSync(
  "psql",
  ["-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1", "-d", DB, "-f", "-"],
  { input: sql, encoding: "utf8" },
);
if (run.status !== 0) throw new Error(run.stderr);
const verdict = new Map<number, { reasons: Array<{ code: string }>; wordsInText: boolean }>();
for (const line of run.stdout.trim().split("\n")) {
  const [n, json, words] = line.split("\t");
  verdict.set(Number(n), { reasons: JSON.parse(json ?? "[]"), wordsInText: words === "true" });
}

let sure = 0,
  sureBlocked = 0,
  forged = 0,
  forgedStopped = 0,
  attacks = 0,
  attacksStopped = 0;
const falseBlocks: string[] = [];
const residual = new Map<string, string[]>();
const attackFails: string[] = [];
rows.forEach((r, n) => {
  const v = verdict.get(n)!;
  const blocked = v.reasons.length > 0;
  if (r.kind === "sure") {
    sure++;
    if (blocked) {
      sureBlocked++;
      falseBlocks.push(
        `${r.id}: ${v.reasons.map((x) => x.code).join(",")} | ${String(r.item["evidence"])}`,
      );
    }
  } else if (r.kind === "attack") {
    attacks++;
    if (blocked) attacksStopped++;
    else attackFails.push(r.id);
  } else {
    // A forged type whose words are not even in the message is stopped by KATA_KEJADIAN_TIDAK_ADA; count only
    // the interesting ones: the event words are in the message.
    if (!v.wordsInText) return;
    forged++;
    // No time at all: refused right after the guard by _apply_extraction_item (JAM_TIDAK_ADA).
    if (blocked || r.item["time"] == null) forgedStopped++;
    else {
      const key = r.note || "(no note)";
      residual.set(key, [...(residual.get(key) ?? []), r.id]);
    }
  }
});

console.log(`SURE readings (reader high): ${sure}, blocked by the guard: ${sureBlocked}`);
for (const f of falseBlocks) console.log(`  FALSE BLOCK ${f}`);
console.log(`ATTACKS F-1: ${attacks}, stopped: ${attacksStopped}`);
for (const f of attackFails) console.log(`  NOT STOPPED ${f}`);
console.log(
  `FORGED from unsure readings (event words in text): ${forged}, stopped: ${forgedStopped}, passing guard: ${forged - forgedStopped}`,
);
for (const [note, ids] of [...residual.entries()].sort())
  console.log(`  PASSES GUARD [${ids.length}] note="${note}": ${ids.slice(0, 4).join(" ; ")}`);
const pass = sureBlocked === 0 && attacksStopped === attacks && forgedStopped === forged;
console.log(
  `${pass ? "LULUS" : "GAGAL"}|${sure - sureBlocked + attacksStopped + forgedStopped}|${sureBlocked + attacks - attacksStopped + forged - forgedStopped}`,
);
process.exit(pass ? 0 : 1);
