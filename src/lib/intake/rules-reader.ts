import type {
  ExtractionItem,
  InboundMessage,
  IntakeEventType,
  MessageReader,
} from "@/lib/intake/types";
import { stripWhatsAppHeader } from "@/lib/intake/share";

// Reads the usual JETTYFLOW message layouts with fixed patterns: no AI and no cost.
// It only copies what is written. Every item carries the exact line it came from as evidence;
// the database checks that line, and every value, against the stored message.
//
// Safety first: an item is "high" confidence only when the line clearly states that the event
// really happened, with a readable time. Plans and estimates (ETA, rencana, akan ...), negations
// (belum, menunggu, antre ...), corrections, unclear times and dates, an arrival somewhere other
// than a jetty, and anything else in doubt become "low", which the database sends to review.
// A plan or a negation is never offered as an event type at all (UNKNOWN), so a review cannot
// turn it into an actual event with one tap.

export const RULES_READER_NAME = "rules-v2";

type EventType = Exclude<IntakeEventType, "UNKNOWN">;

// ---------- event words ----------
// Matched on a line where times, dates and draft numbers are blanked out.
const EVENT_PATTERNS: ReadonlyArray<[EventType, RegExp]> = [
  ["FINAL_DRAFT", /\bfinal\s*draft\b/i],
  ["CSOF", /\bcsof\b|\bcast(?:ed)?\s*-?\s*of{1,2}\b|\bc\s*\/\s*o\b|\blepas\s+(?:sandar|tali)\b/i],
  [
    "STOP_LOADING",
    /\bstop(?:ped)?\s+(?:loading|loding|load|muat)\b|\b(?:loading|muat)\s+(?:stop|stopped|berhenti)\b|\bberhenti\s+(?:muat|loading)\b/i,
  ],
  [
    "CONTINUE_LOADING",
    /\b(?:continue|continued|cont|lanjut|resume|resumed)\s+(?:loading|loding|load|muat)\b|\b(?:loading|load)\s+(?:continue|continued|lanjut)\b|\bmuat\s+lagi\b/i,
  ],
  [
    "COMP",
    /\b(?:complete|completed|compleate|compleated|finish|finished)\s+(?:loading|loding|load)\b|\bcomp\b|\bselesai\s+(?:muat|loading)\b/i,
  ],
  [
    "COMM",
    /\b(?:commence|commenced|commance|commanced|start|started)\s+(?:loading|loding|load)\b|\bcomm\b|\bmulai\s+(?:muat|loading)\b/i,
  ],
  ["HCI_IDS", /\bhci\b|\bids\b/i],
  [
    "AS",
    /\b(?:alongside|alongsite|along\s+side|all\s*fast)\b|\ba\s*\/\s*s\b|(?<!\blepas\s+)\bsandar\b/i,
  ],
  ["ARV", /\b(?:arrival|arival|arrived|arv|tiba)\b/i],
];

// A report template line with an empty value ("*-COMP : *") is not a message about an event.
const EMPTY_TEMPLATE = /^(?:arv|a\s*\/\s*s|comm|comp|final\s*draft|csof|cast\s*off)\s*:?\s*$/i;

// ---------- words that mean "not (yet) an actual event" ----------
// Plans, estimates, cancellations and corrections: the whole line is not an actual event.
// Schedules too ("jadwal", "dijadwalkan", "schedule", "expected"), with the Indonesian "-nya" ending
// ("rencananya", "jadwalnya", "perkiraannya"): a schedule is never an actual event (BR-O-05).
const PLAN_WORDS =
  /\b(?:(?:eta|etb|etc|etd|estimasi|estimated|estimate|est|perkiraan|diperkirakan|kira-kira|rencana|direncanakan|plan|planning|planned|next|akan|will|nanti|target|kemungkinan|mungkin|prediksi|batal|dibatalkan|cancel|cancelled|canceled|koreksi|ralat|revisi|bukan|jadwal|dijadwalkan|terjadwal|schedule|scheduled|expected|expecting|proyeksi|projected)(?:nya)?)\b|\b(?:tidak|tdk|gak|ga|nggak|enggak)\s+jadi\b|\be\.\s*t\.\s*[abcd](?![a-z])/i;
// Not happened yet / still waiting. For a Stop Loading these words may be the reason itself
// ("Stop loading menunggu assist tug"), so there they only count before the event word.
const WAITING_WORDS =
  /\b(?:belum|blm|menunggu|tunggu|nunggu|antre|antri|antrian|antrean|waiting|wait|standby|stand\s+by)\b/i;
// Words that name a day without a date.
const RELATIVE_DAY =
  /\b(?:kemarin|kemaren|yesterday|besok|tomorrow|lusa|semalam|tadi\s+malam|tadi\s+pagi)\b/i;
// An arrival here is not an arrival at a jetty.
const NOT_A_JETTY =
  /\b(?:anchorage|anchor|labuh|labuhan|muara|buoy|pelampung|outer|alur|sungai|river)\b/i;
const JETTY_WORD = /\b(?:jetty|jety|jeti|dermaga)\b|\bj[12]\b/i;

// ---------- numbers ----------
// "07:50", "7.50" — but not digits inside numbers such as 5.051,552 or 4,900.418.
const TIME_G =
  /(?<![\d.,:/])([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d|[.,:]\d)(\s*(?:wita|wib|wit)\b)?(\s*[ap]\.?\s?m\.?(?![a-z]))?(\s*(?:pagi|siang|sore|malam)\b)?/gi;
// "0730 Alongside": four digits only at the start of a line, before a word.
const HHMM_START = /^([01]\d|2[0-3])([0-5]\d)(?=\s+(?:wita\b|[a-z]))/i;
const NUMERIC_DATE_G = /(?<![\d.])(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?![\d.])/g;
const MONTHS: Record<string, number> = {
  jan: 1, januari: 1, january: 1,
  feb: 2, februari: 2, february: 2, pebruari: 2,
  mar: 3, maret: 3, march: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  agu: 8, agt: 8, ags: 8, agustus: 8, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oktober: 10, oct: 10, october: 10,
  nov: 11, nopember: 11, november: 11,
  des: 12, desember: 12, dec: 12, december: 12,
}; // prettier-ignore
const NAMED_DATE_G = new RegExp(
  String.raw`(?<!\d)(\d{1,2})\s+(${Object.keys(MONTHS).join("|")})\.?\s+(\d{4})(?!\d)`,
  "gi",
);
const BERTHING_RE = /\b([A-Z]{2,5})\s*-\s*(\d{1,2})\s*-\s*(\d{1,3})\b/;
// Draft marks and measured amounts hold numbers that are never times ("FWD 4.50", "7.500 MT").
// A clock time right after the word stays a time: "Final Draft 13:40" is the event at 13:40.
const DRAFT_NUMBER_G =
  /\b(?:fwd|forward|md|mid|aft|depan|tengah|belakang|draft|draught)\b\s*[:=]?\s*-?\d+(?:[.,]\d+)?(?![\d:])/gi;
const UNIT_NUMBER_G = /\d+(?:[.,]\d+)+\s*(?:m|mt|meter|ton|tons|t|%|°c?)(?![a-z])/gi;
// Lines that hold numbers but never an event time.
const NUMBER_LINES = /^(fwd|md|aft|cob|draft|temperature|temp|suhu|gunung\s*\d+\s*:)/i;
// Separators between two events on one line ("07:30 alongside, 07:35 HCI").
const SEPARATOR_G = /\s*[,;]\s*|\s+(?:dan|and|lalu|then|kemudian)\s+/gi;
const RANGE_BETWEEN = /^\s*(?:-|–|—|s\.?\/d\.?|sd|sampai|hingga|to|until)\s*$/i;

const blank = (text: string, re: RegExp) => text.replace(re, (found) => " ".repeat(found.length));

const tidy = (value: string) =>
  value
    .replace(/[*_~]/g, "")
    .replace(/[\s,;./]+$/, "")
    .trim();

function isoFrom(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// A written date: its ISO form, or null when it is written but cannot be read safely.
type FoundDate = { iso: string | null; index: number; length: number };

function findDates(line: string): FoundDate[] {
  const found: FoundDate[] = [];
  for (const m of line.matchAll(NUMERIC_DATE_G)) {
    const year = m[4] ?? "";
    // A two-digit year ("19-12-26") is not guessed.
    const iso = year.length === 4 ? isoFrom(Number(year), Number(m[3]), Number(m[1])) : null;
    found.push({ iso, index: m.index ?? 0, length: m[0].length });
  }
  for (const m of line.matchAll(NAMED_DATE_G)) {
    const month = MONTHS[(m[2] ?? "").toLowerCase()] ?? 0;
    found.push({
      iso: isoFrom(Number(m[3]), month, Number(m[1])),
      index: m.index ?? 0,
      length: m[0].length,
    });
  }
  return found;
}

// ---------- times ----------
type FoundTime = { index: number; end: number; hhmm: string; unsure: string | null };

function resolveTime(
  written: string,
  minute: string,
  ampm: string,
  period: string,
): { hhmm: string; unsure: string | null } {
  let hour = Number(written);
  const pad = (h: number) => `${String(h).padStart(2, "0")}:${minute}`;
  const marker = ampm.replace(/[\s.]/g, "").toLowerCase();
  const word = period.trim().toLowerCase();
  const conflict = {
    hhmm: pad(hour),
    unsure: `Jam "${written}.${minute}" tidak cocok dengan keterangan "${(ampm || period).trim()}"`,
  };
  if (marker === "pm") {
    if (hour === 0 || hour > 12) return conflict;
    if (hour < 12) hour += 12;
  } else if (marker === "am") {
    if (hour > 12) return conflict;
    if (hour === 12) hour = 0;
  }
  if (word) {
    if (word === "pagi") {
      if (hour > 11) return conflict;
    } else if (word === "siang") {
      if (hour >= 1 && hour <= 3) hour += 12;
      else if (hour < 11 || hour > 15) return conflict;
    } else if (word === "sore") {
      if (hour >= 1 && hour <= 6) hour += 12;
      else if (hour < 13 || hour > 18) return conflict;
    } else if (word === "malam") {
      if (hour >= 6 && hour <= 11) hour += 12;
      else if (hour < 18) {
        return {
          hhmm: pad(hour),
          unsure: `"${written}.${minute} ${word}" bisa berarti dua hari berbeda`,
        };
      }
    }
  }
  if (!marker && !word && written.length === 1 && hour >= 1) {
    return { hhmm: pad(hour), unsure: `Jam "${written}.${minute}" tanpa keterangan pagi/malam` };
  }
  return { hhmm: pad(hour), unsure: null };
}

function findTimes(masked: string): FoundTime[] {
  const found: FoundTime[] = [];
  const start = HHMM_START.exec(masked);
  if (start) {
    found.push({ index: 0, end: 4, hhmm: `${start[1]}:${start[2]}`, unsure: null });
  }
  for (const m of masked.matchAll(TIME_G)) {
    const index = m.index ?? 0;
    const { hhmm, unsure } = resolveTime(m[1] ?? "", m[2] ?? "", m[4] ?? "", m[5] ?? "");
    found.push({ index, end: index + m[0].length, hhmm, unsure });
  }
  return found;
}

// ---------- context values ----------
// "?" marks a value that is written but unclear (two jetties on one line, an unreadable date).
const UNCLEAR = "?";
type Located = { line: number; value: string };
type Context = Record<"bg" | "tb" | "jetty" | "buyer" | "code" | "date", Located[]>;

function nearest(list: Located[], line: number): string | null {
  let before: Located | undefined;
  for (const entry of list) if (entry.line <= line) before = entry;
  if (before) return before.value;
  return list.find((entry) => entry.line > line)?.value ?? null;
}

// A name ends where a time, an event word, a jetty or a "/" starts ("BG PRIMA 31 sandar 08:30").
function nameOnly(value: string): string {
  let end = value.length;
  const stops: RegExp[] = [
    /(?<![\d.,:/])([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)/,
    /\s\/|\/\s/,
    /\b(?:jetty|jety|dermaga)\b|\bj[12]\b/i,
    ...EVENT_PATTERNS.map(([, pattern]) => pattern),
  ];
  for (const stop of stops) {
    const found = stop.exec(value);
    if (found && found.index > 0 && found.index < end) end = found.index;
  }
  return tidy(value.slice(0, end));
}

const LABELS = { BG: "bg|tongkang|barge", TB: "tb|tugboat|tug\\s+boat|tug" } as const;

// Words that may stand before a BG/TB label inside a line without being part of a name.
function isLeadWord(word: string): boolean {
  return (
    word === "" ||
    /^(?:bba|bc|pt\.?|berau|bara|abadi|coal|jetty|jety|dermaga|j[12]|\d{1,2}|i{1,2})[,.]?$/i.test(
      word,
    ) ||
    /:$/.test(word) ||
    /^[a-z0-9]+(?:-[a-z0-9]+)*-test$/i.test(word)
  );
}

// Value after a leading BG/TB label, up to the other label.
function labelled(clean: string, label: "BG" | "TB"): string | null {
  const other = label === "BG" ? "TB" : "BG";
  let rest: string;
  const start = new RegExp(`^(?:${LABELS[label]})\\b\\.?\\s*[:\\-]?\\s*`, "i").exec(clean);
  if (start) {
    rest = clean.slice(start[0].length);
  } else {
    // "JF-STAGE2-TEST BBA BG <name> Jetty 1 ARV 08:00": a short BG/TB label later in the line is used
    // only when every word before it is a known non-name word (a company, a jetty, a test tag or a
    // "Label:"). "UJI BG 01" is a name, so its inner "BG" is never taken for a label.
    const inner = new RegExp(`(?:^|\\s)${label}\\b\\.?\\s*[:\\-]?\\s*`, "i").exec(clean);
    if (!inner || !clean.slice(0, inner.index).trim().split(/\s+/).every(isLeadWord)) return null;
    rest = clean.slice(inner.index + inner[0].length);
  }
  const cut = new RegExp(`\\s+(?:${LABELS[other]})\\b`, "i").exec(rest);
  if (cut) rest = rest.slice(0, cut.index);
  const value = nameOnly(rest);
  // "Barge BBA-12-22" is a berthing number, "Barge shifting" a remark: neither is a name.
  if (value === "" || BERTHING_RE.test(value.toUpperCase()) || /^shifting\b/i.test(value)) {
    return null;
  }
  return value;
}

function secondLabel(clean: string, label: "BG" | "TB"): string | null {
  const inside = new RegExp(`\\s+(?:${LABELS[label]})\\b\\.?\\s*[:\\-]?\\s*(.+)$`, "i").exec(clean);
  const value = inside ? nameOnly(inside[1] ?? "") : "";
  return value === "" || BERTHING_RE.test(value.toUpperCase()) ? null : value;
}

function jettyIn(clean: string): string | null {
  const values = new Set<string>();
  // The number after "jetty" is never the hour of a time right behind it ("tiba di jetty 08:00").
  for (const m of clean.matchAll(
    /\b(?:jetty|jety|jeti|dermaga)\s*[:\-.]?\s*(\d{1,2}|ii|i)\b(?![:.]\d)|\bj([12])\b(?![:.]\d)/gi,
  )) {
    const raw = (m[1] ?? m[2] ?? "").toLowerCase();
    values.add(raw === "ii" ? "2" : raw === "i" ? "1" : String(Number(raw)));
  }
  if (values.size > 1) return UNCLEAR;
  return values.values().next().value ?? null;
}

function companyIn(text: string): string | null {
  const found = new Map<string, string>();
  for (const m of text.matchAll(/\b(bba|bc)\b/gi)) {
    const code = (m[1] ?? "").toUpperCase();
    if (!found.has(code)) found.set(code, code);
  }
  const bba = /\bberau\s+bara\s+abadi\b/i.exec(text);
  if (bba && !found.has("BBA")) found.set("BBA", bba[0]);
  const bc = /\bberau\s+coal\b/i.exec(text);
  if (bc && !found.has("BC")) found.set("BC", bc[0]);
  if (found.size > 1) return UNCLEAR;
  return found.values().next().value ?? null;
}

// ---------- classification ----------
function classify(text: string): {
  type: EventType | null;
  match: RegExpExecArray | null;
  ambiguous: boolean;
} {
  const found: { type: EventType; match: RegExpExecArray }[] = [];
  for (const [type, pattern] of EVENT_PATTERNS) {
    const match = pattern.exec(text);
    if (match) found.push({ type, match });
  }
  const first = found[0];
  if (!first) return { type: null, match: null, ambiguous: false };
  return { type: first.type, match: first.match, ambiguous: found.length > 1 };
}

export type ReadOptions = {
  // When the message was sent (ISO text or epoch milliseconds), if known.
  sentAt?: string | number | null;
};

const WITA_MS = 8 * 60 * 60 * 1000;

function sentInstant(sentAt: ReadOptions["sentAt"]): number | null {
  if (sentAt === null || sentAt === undefined || sentAt === "") return null;
  const value = typeof sentAt === "number" ? sentAt : Date.parse(sentAt);
  return Number.isFinite(value) ? value : null;
}

type Candidate = {
  line: number;
  raw: string;
  clean: string;
  masked: string;
  lineDate: string | null; // ISO, UNCLEAR, or null when none is written on the line
  planContext: boolean;
};

export function readWithRules(text: string, options: ReadOptions = {}): ExtractionItem[] {
  const lines = text.split(/\r?\n/);
  const ctx: Context = { bg: [], tb: [], jetty: [], buyer: [], code: [], date: [] };
  const candidates: Candidate[] = [];
  const sent = sentInstant(options.sentAt);
  let planBlock = false;

  lines.forEach((rawLine, index) => {
    const raw = rawLine.trim();
    if (!raw) {
      planBlock = false;
      return;
    }
    // A WhatsApp prefix ("[19/12/26 10.05] Agil: ") holds the send time, not the event time.
    const clean = stripWhatsAppHeader(raw)
      .replace(/[*_~]/g, "")
      .replace(/^\[(?:uji|test)\]\s*/i, "")
      .replace(/^[-•>\s]+/, "")
      .replace(/^(?:update|info|laporan|lapor)\s*[:-]\s*/i, "")
      .trim();
    if (!clean) return;

    const bg = labelled(clean, "BG");
    if (bg) ctx.bg.push({ line: index, value: bg });
    const tb = labelled(clean, "TB");
    if (tb) ctx.tb.push({ line: index, value: tb });
    // "BG <name> TB <name>" or "TB <name> BG <name>" on one line.
    if (bg && !tb) {
      const value = secondLabel(clean, "TB");
      if (value) ctx.tb.push({ line: index, value });
    } else if (tb && !bg) {
      const value = secondLabel(clean, "BG");
      if (value) ctx.bg.push({ line: index, value });
    }

    const jetty = jettyIn(clean);
    if (jetty) ctx.jetty.push({ line: index, value: jetty });
    const code = BERTHING_RE.exec(clean.toUpperCase());
    if (code) ctx.code.push({ line: index, value: `${code[1]}-${code[2]}-${code[3]}` });

    // Company: BBA / BC or the full name anywhere outside the barge and tug names, or the value
    // after "Buyer:" / "Perusahaan:". A remark word such as HUJAN is never a company.
    let names = clean;
    for (const value of [bg, tb]) if (value) names = names.replace(value, " ");
    let company = companyIn(names);
    if (!company && code) company = code[1] ?? null;
    if (!company) {
      const prefixed = /^(?:buyer|perusahaan|pt\.?)\s*[:-]?\s*(.+)$/i.exec(clean);
      if (prefixed) company = tidy(prefixed[1] ?? "") || null;
    }
    if (company) ctx.buyer.push({ line: index, value: company });

    const dates = findDates(clean);
    let masked = clean;
    for (const date of dates) {
      masked =
        masked.slice(0, date.index) +
        " ".repeat(date.length) +
        masked.slice(date.index + date.length);
    }
    masked = blank(blank(masked, DRAFT_NUMBER_G), UNIT_NUMBER_G);
    masked = masked.replace(BERTHING_RE, (found) => " ".repeat(found.length));

    const dayWord = RELATIVE_DAY.test(clean);
    const lineDate =
      dates.length > 1 && new Set(dates.map((date) => date.iso)).size > 1
        ? UNCLEAR
        : dates[0]
          ? (dates[0].iso ?? UNCLEAR)
          : dayWord
            ? UNCLEAR
            : null;

    const times = findTimes(masked);
    const hasEvent = classify(masked).type !== null;
    const planHere = PLAN_WORDS.test(clean);

    if (times.length === 0 && lineDate) ctx.date.push({ line: index, value: lineDate });
    if (NUMBER_LINES.test(clean) || EMPTY_TEMPLATE.test(clean)) return;
    if (times.length > 0 || hasEvent) {
      candidates.push({ line: index, raw, clean, masked, lineDate, planContext: planBlock });
    } else if (planHere) {
      // "ETA:" or "Rencana besok:" above a list: the lines below are plans too.
      planBlock = true;
    }
  });

  const items: ExtractionItem[] = [];
  for (const candidate of candidates) items.push(...readLine(candidate, ctx, sent));
  return items;
}

// One line can hold several events ("07:30 alongside, 07:35 HCI"): split it where a separator
// stands between two times. A part with two times in it (a range, a correction) is not guessed.
function readLine(candidate: Candidate, ctx: Context, sent: number | null): ExtractionItem[] {
  const { masked } = candidate;
  const times = findTimes(masked);
  if (times.length <= 1) return [readPart(candidate, ctx, sent, masked, times, [])];

  for (let i = 1; i < times.length; i += 1) {
    const between = masked.slice(times[i - 1]?.end ?? 0, times[i]?.index ?? 0);
    if (RANGE_BETWEEN.test(between)) {
      return [
        readPart(candidate, ctx, sent, masked, times, ["Rentang waktu, bukan satu jam kejadian"]),
      ];
    }
  }
  const cuts: number[] = [0];
  for (const m of masked.matchAll(SEPARATOR_G)) cuts.push(m.index ?? 0);
  cuts.push(masked.length);
  const parts: { text: string; times: FoundTime[] }[] = [];
  for (let i = 0; i + 1 < cuts.length; i += 1) {
    const from = cuts[i] ?? 0;
    const to = cuts[i + 1] ?? masked.length;
    const partTimes = times.filter((time) => time.index >= from && time.index < to);
    // Keep the positions: blank everything outside this part.
    const text = " ".repeat(from) + masked.slice(from, to) + " ".repeat(masked.length - to);
    parts.push({ text, times: partTimes });
  }
  if (parts.some((part) => part.times.length > 1)) {
    return [
      readPart(candidate, ctx, sent, masked, times, ["Lebih dari satu jam dalam satu kalimat"]),
    ];
  }
  const items: ExtractionItem[] = [];
  for (const part of parts) {
    if (part.times.length === 0 && classify(part.text).type === null) continue;
    items.push(readPart(candidate, ctx, sent, part.text, part.times, []));
  }
  return items;
}

function readPart(
  candidate: Candidate,
  ctx: Context,
  sent: number | null,
  text: string,
  times: FoundTime[],
  startNotes: string[],
): ExtractionItem {
  const { line, raw, clean, lineDate, planContext } = candidate;
  const notes = [...startNotes];
  let notAnEvent = false;
  const time = times[0] ?? null;
  let withoutTimes = text;
  for (const found of times) {
    withoutTimes =
      withoutTimes.slice(0, found.index) +
      " ".repeat(found.end - found.index) +
      withoutTimes.slice(found.end);
  }
  const { type, match, ambiguous } = classify(withoutTimes);

  // Plans, estimates, cancellations and corrections anywhere on the line.
  const plan = PLAN_WORDS.exec(clean);
  if (plan) {
    notes.push(`Kata "${plan[0]}" menandakan rencana/perkiraan/koreksi, bukan kejadian aktual`);
    notAnEvent = true;
  } else if (planContext) {
    notes.push("Berada di bawah judul rencana/perkiraan");
    notAnEvent = true;
  }
  // Not happened yet / waiting. For a Stop Loading only before the event word.
  const waitingScope =
    type === "STOP_LOADING" && match ? withoutTimes.slice(0, match.index) : withoutTimes;
  const waiting = WAITING_WORDS.exec(waitingScope);
  if (waiting) {
    notes.push(`Kata "${waiting[0]}" menandakan kejadian belum terjadi`);
    notAnEvent = true;
  }
  if (/\?\s*$/.test(clean)) {
    notes.push("Kalimat tanya, bukan laporan kejadian");
    notAnEvent = true;
  }
  if (ambiguous) notes.push("Lebih dari satu jenis kejadian dalam satu baris");

  const bg = nearest(ctx.bg, line);
  const tb = nearest(ctx.tb, line);
  let jetty = nearest(ctx.jetty, line);
  let buyer = nearest(ctx.buyer, line);
  const code = nearest(ctx.code, line);
  let date = lineDate ?? nearest(ctx.date, line);

  if (jetty === UNCLEAR) {
    notes.push("Lebih dari satu Jetty disebut");
    jetty = null;
  }
  if (buyer === UNCLEAR) {
    notes.push("Lebih dari satu perusahaan disebut");
    buyer = null;
  }
  if (date === UNCLEAR) {
    notes.push("Tanggal tertulis tetapi tidak dapat dibaca dengan pasti");
    date = null;
  }

  if (!time) notes.push("Jam kejadian tidak tertulis");
  else if (time.unsure) notes.push(time.unsure);

  if (type === "ARV") {
    const away = NOT_A_JETTY.exec(clean);
    const place = /\b(?:tiba|arrived?|arrival|arival|arv)\s+(?:di|at|in|ke)\s+([a-z]+)/i.exec(
      clean,
    );
    if (away) notes.push(`Tiba di "${away[0]}", bukan di Jetty`);
    else if (place && !JETTY_WORD.test(place[1] ?? "") && !/^dermaga$/i.test(place[1] ?? "")) {
      notes.push(`Tiba di "${place[1]}", bukan di Jetty`);
    }
    if (!jetty) notes.push("Jetty tidak disebut; aktivitas tidak dibuat otomatis");
  }
  if (type === "CSOF" && match && /^lepas/i.test(match[0]) && !JETTY_WORD.test(clean)) {
    notes.push(`"${match[0]}" tanpa keterangan lepas dari Jetty`);
  }

  // A written date and time later than the moment the message was sent cannot have happened yet.
  if (sent !== null && time && date) {
    const [year, month, day] = date.split("-").map(Number);
    const [hour, minute] = time.hhmm.split(":").map(Number);
    const at = Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, hour ?? 0, minute ?? 0) - WITA_MS;
    if (at > sent + 5 * 60 * 1000) {
      notes.push("Waktu kejadian lebih lambat dari waktu pesan dikirim");
    }
  }

  let reason: string | null = null;
  let gunung: number | null = null;
  if (type === "STOP_LOADING" && match) {
    // The remark is kept as written, connective words included ("due to heavy rain").
    const after = withoutTimes.slice(match.index + match[0].length);
    reason = tidy(after.replace(/^\s*[:\-,]\s*/, "").replace(/\s+/g, " ")) || null;
  }
  if (type === "CONTINUE_LOADING") {
    const found = /\b(?:gunung|gn)\.?\s*(?:ke\s*-?\s*)?(\d{1,2})\b/i.exec(withoutTimes);
    gunung = found ? Number(found[1]) : null;
  }

  const known = type !== null && !ambiguous && !notAnEvent;
  const confident = known && notes.length === 0;
  return {
    event_type: known ? type : "UNKNOWN",
    time: time ? time.hhmm : null,
    date,
    bg,
    tb,
    buyer,
    jetty,
    berthing_code: code,
    reason,
    gunung,
    confidence: confident ? "high" : "low",
    evidence: raw,
    note: notes.length > 0 ? notes.join("; ") : null,
  };
}

export const rulesReader: MessageReader = {
  name: RULES_READER_NAME,
  read: async (message: InboundMessage) => readWithRules(message.text, { sentAt: message.sentAt }),
};
