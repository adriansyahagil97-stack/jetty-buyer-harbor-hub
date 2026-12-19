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
// A line with a time but no recognised event becomes UNKNOWN (low confidence), which the database
// sends to review instead of guessing.

export const RULES_READER_NAME = "rules-v1";

// "07:50", "7.50" — but not digits inside numbers such as 5.051,552 or 4,900.418.
const TIME_RE = /(?<![\d.,:])([01]?\d|2[0-3])[:.]([0-5]\d)(?![\d])/;
const DATE_RE = /(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/;
const BERTHING_RE = /\b([A-Z]{2,5})\s*-\s*(\d{1,2})\s*-\s*(\d{1,3})\b/;
// Lines that hold numbers but never an event time.
const NUMBER_LINES = /^(fwd|md|aft|cob|draft|temperature|suhu|gunung\s*\d+\s*:)/i;
// Short all-capital lines that are report headings, not company codes.
const HEADINGS = new Set([
  "DATE",
  "DRAFT",
  "SHIFT",
  "REMARK",
  "JETTY",
  "BARGE",
  "COB",
  "FWD",
  "MD",
  "AFT",
]);

const EVENT_PATTERNS: ReadonlyArray<[Exclude<IntakeEventType, "UNKNOWN">, RegExp]> = [
  ["FINAL_DRAFT", /\bfinal\s*draft\b/i],
  ["CSOF", /\b(csof|cast\s*-?\s*off|casted\s+off)\b/i],
  ["STOP_LOADING", /\bstop(?:ped)?\s+(?:loading|muat)\b|\bberhenti\s+muat\b/i],
  ["CONTINUE_LOADING", /\b(?:continue|cont|lanjut)\s+(?:loading|muat)\b|\bresume\s+loading\b/i],
  ["COMP", /\b(?:complete|completed)\s+loading\b|\bcomp\b|\bselesai\s+muat\b/i],
  ["COMM", /\b(?:commence|commenced)\s+loading\b|\bcomm\b|\bmulai\s+muat\b/i],
  ["HCI_IDS", /\bhci\b/i],
  ["AS", /\b(?:alongside|all\s*fast)\b|\ba\s*\/\s*s\b|\bsandar\b/i],
  ["ARV", /\b(?:arrival|arrived|arv|tiba)\b/i],
];

type Located = { line: number; value: string };
type Context = Record<"bg" | "tb" | "jetty" | "buyer" | "code" | "date", Located[]>;

// A name ends where a time or an event word starts ("BG PRIMA 31 sandar 08:30" -> "PRIMA 31").
const beforeTime = (value: string) => {
  let end = value.length;
  const time = TIME_RE.exec(value);
  if (time) end = time.index;
  for (const [, pattern] of EVENT_PATTERNS) {
    const word = pattern.exec(value);
    if (word && word.index > 0 && word.index < end) end = word.index;
  }
  return value.slice(0, end);
};

const tidy = (value: string) =>
  value
    .replace(/[*_~]/g, "")
    .replace(/[\s,;.]+$/, "")
    .trim();

function isoDate(match: RegExpMatchArray): string | null {
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function nearest(list: Located[], line: number): string | null {
  let before: Located | undefined;
  for (const entry of list) if (entry.line <= line) before = entry;
  if (before) return before.value;
  return list.find((entry) => entry.line > line)?.value ?? null;
}

// Value after a leading BG/TB label, up to the other label or a time.
function labelled(clean: string, label: "BG" | "TB"): string | null {
  const other = label === "BG" ? "TB" : "BG";
  const start = new RegExp(`^${label}\\b\\.?\\s*[:\\-]?\\s*`, "i").exec(clean);
  if (!start) return null;
  let rest = clean.slice(start[0].length);
  const cut = new RegExp(`\\s+${other}\\b`, "i").exec(rest);
  if (cut) rest = rest.slice(0, cut.index);
  const value = tidy(beforeTime(rest));
  return value === "" ? null : value;
}

function classify(text: string): {
  type: IntakeEventType;
  match: RegExpExecArray | null;
  ambiguous: boolean;
} {
  const found: { type: Exclude<IntakeEventType, "UNKNOWN">; match: RegExpExecArray }[] = [];
  for (const [type, pattern] of EVENT_PATTERNS) {
    const match = pattern.exec(text);
    if (match) found.push({ type, match });
  }
  const first = found[0];
  if (!first) return { type: "UNKNOWN", match: null, ambiguous: false };
  return { type: first.type, match: first.match, ambiguous: found.length > 1 };
}

export function readWithRules(text: string): ExtractionItem[] {
  const lines = text.split(/\r?\n/);
  const ctx: Context = { bg: [], tb: [], jetty: [], buyer: [], code: [], date: [] };
  const candidates: { line: number; raw: string; clean: string }[] = [];

  lines.forEach((rawLine, index) => {
    const raw = rawLine.trim();
    if (!raw) return;
    // A WhatsApp prefix ("[19/12/26 10.05] Agil: ") holds the send time, not the event time.
    const clean = stripWhatsAppHeader(raw)
      .replace(/[*_~]/g, "")
      .replace(/^\[(?:uji|test)\]\s*/i, "")
      .replace(/^[-•>\s]+/, "")
      .trim();
    if (!clean) return;

    const jetty = /^jetty\s*[:-]?\s*(\d{1,2})\b/i.exec(clean);
    if (jetty) ctx.jetty.push({ line: index, value: jetty[1] ?? "" });
    const bg = labelled(clean, "BG");
    if (bg) ctx.bg.push({ line: index, value: bg });
    const tb = labelled(clean, "TB");
    if (tb) ctx.tb.push({ line: index, value: tb });
    // "BG <name> TB <name>" or "TB <name> BG <name>" on one line.
    const second = bg && !tb ? "TB" : tb && !bg ? "BG" : null;
    if (second) {
      const inside = new RegExp(`\\s+${second}\\b\\.?\\s*[:\\-]?\\s*(.+)$`, "i").exec(clean);
      const value = inside ? tidy(beforeTime(inside[1] ?? "")) : "";
      if (value) ctx[second === "TB" ? "tb" : "bg"].push({ line: index, value });
    }
    const code = BERTHING_RE.exec(clean.toUpperCase());
    if (code) {
      ctx.code.push({ line: index, value: `${code[1]}-${code[2]}-${code[3]}` });
      ctx.buyer.push({ line: index, value: code[1] ?? "" });
    }
    const company = /^(?:daily\s+activity|buyer|perusahaan)\s*[:-]?\s*(.+)$/i.exec(clean);
    const companyValue = company
      ? tidy(company[1] ?? "")
      : /^[A-Z]{2,5}$/.test(clean) && !HEADINGS.has(clean)
        ? clean
        : "";
    if (companyValue) ctx.buyer.push({ line: index, value: companyValue });
    const time = TIME_RE.exec(clean);
    const date = DATE_RE.exec(clean);
    if (date && !time) {
      const iso = isoDate(date);
      if (iso) ctx.date.push({ line: index, value: iso });
    }
    if (time && !NUMBER_LINES.test(clean)) candidates.push({ line: index, raw, clean });
  });

  return candidates.map(({ line, raw, clean }) => {
    const time = TIME_RE.exec(clean) as RegExpExecArray;
    const hhmm = `${(time[1] ?? "").padStart(2, "0")}:${time[2] ?? ""}`;
    const withoutTime = clean.replace(time[0], " ");
    const { type, match, ambiguous } = classify(withoutTime);
    const lineDate = DATE_RE.exec(clean);
    const date = (lineDate && isoDate(lineDate)) || nearest(ctx.date, line);

    let reason: string | null = null;
    let gunung: number | null = null;
    if (type === "STOP_LOADING" && match) {
      const after = withoutTime.slice(match.index + match[0].length);
      reason =
        tidy(
          after.replace(/^\s*(?:due\s+to|karena|krn|because|[:\-,])\s*/i, "").replace(/\s+/g, " "),
        ) || null;
    }
    if (type === "CONTINUE_LOADING") {
      const found = /gunung\s*(?:ke\s*-?\s*)?(\d{1,2})\b/i.exec(withoutTime);
      gunung = found ? Number(found[1]) : null;
    }

    const confident = type !== "UNKNOWN" && !ambiguous;
    return {
      event_type: confident ? type : "UNKNOWN",
      time: hhmm,
      date,
      bg: nearest(ctx.bg, line),
      tb: nearest(ctx.tb, line),
      buyer: nearest(ctx.buyer, line),
      jetty: nearest(ctx.jetty, line),
      berthing_code: nearest(ctx.code, line),
      reason,
      gunung,
      confidence: confident ? "high" : "low",
      evidence: raw,
      note: ambiguous ? "Lebih dari satu jenis kejadian dalam satu baris" : null,
    };
  });
}

export const rulesReader: MessageReader = {
  name: RULES_READER_NAME,
  read: async (message: InboundMessage) => readWithRules(message.text),
};
