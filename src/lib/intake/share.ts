// Messages that arrive through the Android share sheet (Web Share Target, see public/manifest.webmanifest).
// The shared text is kept exactly as received; nothing here rewrites it. This module only works out what
// the text itself says about when and by whom it was sent, and holds the text while the user signs in.

export type SharePayload = { title?: string | null; text?: string | null; url?: string | null };

// WhatsApp puts title, text and link in different fields depending on the app version; join what is there
// without repeating a field that is already part of another.
export function sharedText({ title, text, url }: SharePayload): string {
  const values = [title, text, url]
    .map((part) => (part ?? "").replace(/\r\n/g, "\n").trim())
    .filter((value, index, all) => value !== "" && all.indexOf(value) === index);
  return values
    .filter((value) => !values.some((other) => other !== value && other.includes(value)))
    .join("\n");
}

// ---------- WhatsApp line prefixes ----------
// Copying or sharing several messages adds a prefix per message, depending on phone settings:
//   [19/12/26 10.05] Agil: ...      [10.05, 19/12/2026] Agil: ...      19/12/26 10.05 - Agil: ...
// The prefix time is when the message was SENT, never the time of the event written after it.
const DATE = String.raw`(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})`;
const TIME = String.raw`(\d{1,2})[.:](\d{2})(?:[.:]\d{2})?\s?([AaPp]\.?\s?[Mm]\.?)?`;
const NAME = String.raw`([^:\n\]]{1,60}?)`;
const HEADERS: ReadonlyArray<{ re: RegExp; order: "dt" | "td" }> = [
  { re: new RegExp(String.raw`^\[${DATE},?\s+${TIME}\]\s*${NAME}:\s?`), order: "dt" },
  { re: new RegExp(String.raw`^\[${TIME},\s*${DATE}\]\s*${NAME}:\s?`), order: "td" },
  { re: new RegExp(String.raw`^${DATE},?\s+${TIME}\s+-\s+${NAME}:\s?`), order: "dt" },
];

export type WhatsAppHeader = {
  prefix: string;
  sender: string;
  day: number;
  month: number;
  year: number;
  hour: number;
  minute: number;
};

export function parseWhatsAppHeader(line: string): WhatsAppHeader | null {
  for (const { re, order } of HEADERS) {
    const m = re.exec(line);
    if (!m) continue;
    const [d1, d2, y, h, min, ampm, name] =
      order === "dt"
        ? [m[1], m[2], m[3], m[4], m[5], m[6], m[7]]
        : [m[4], m[5], m[6], m[1], m[2], m[3], m[7]];
    let hour = Number(h);
    const marker = (ampm ?? "").replace(/[\s.]/g, "").toLowerCase();
    if (marker === "pm" && hour < 12) hour += 12;
    if (marker === "am" && hour === 12) hour = 0;
    const year = Number(y) < 100 ? 2000 + Number(y) : Number(y);
    if (hour > 23 || Number(min) > 59) return null;
    return {
      prefix: m[0],
      sender: (name ?? "").trim(),
      day: Number(d1),
      month: Number(d2),
      year,
      hour,
      minute: Number(min),
    };
  }
  return null;
}

export function stripWhatsAppHeader(line: string): string {
  const header = parseWhatsAppHeader(line);
  return header ? line.slice(header.prefix.length) : line;
}

const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;
const WINDOW_MS = 45 * 24 * 60 * 60 * 1000;

function instant(year: number, month: number, day: number, hour: number, minute: number) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(wall);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return wall - WITA_OFFSET_MS;
}

// The send time of a prefix. Phones write day/month or month/day depending on settings; a date is used
// only when exactly one reading falls within the last 45 days (and not in the future). Otherwise null:
// the date is then unknown, and undated events go to review instead of being guessed.
export function headerInstant(header: WhatsAppHeader, now: Date): string | null {
  const { year, day, month, hour, minute } = header;
  const readings = new Set<number>();
  for (const [d, m] of [
    [day, month],
    [month, day],
  ] as const) {
    const at = instant(year, m, d, hour, minute);
    if (at !== null && at <= now.getTime() + 5 * 60 * 1000 && at >= now.getTime() - WINDOW_MS)
      readings.add(at);
  }
  return readings.size === 1 ? new Date([...readings][0] as number).toISOString() : null;
}

export type ShareFacts = { sentAt: string | null; senderLabel: string | null; isTest: boolean };

// What the shared text itself tells: the latest send time in its prefixes (only when every prefix can be
// read), who sent it, and whether it is marked as test data ([UJI] / [TEST]).
export function shareFacts(text: string, now: Date): ShareFacts {
  const lines = text.split(/\r?\n/);
  const headers = lines.map(parseWhatsAppHeader).filter((h): h is WhatsAppHeader => h !== null);
  const times = headers.map((h) => headerInstant(h, now));
  const sentAt =
    headers.length > 0 && times.every((t) => t !== null)
      ? (times as string[]).reduce((latest, t) => (t > latest ? t : latest))
      : null;
  const senders = [...new Set(headers.map((h) => h.sender).filter(Boolean))];
  const isTest = lines.some((line) =>
    /^\s*[*_~]*\[(?:uji|test)\]/i.test(stripWhatsAppHeader(line.trim())),
  );
  return {
    sentAt,
    senderLabel: senders.length ? senders.slice(0, 3).join(", ").slice(0, 120) : null,
    isTest,
  };
}

// ---------- holding a share while the user signs in ----------
const PENDING_KEY = "jettyflow.pending-share";
const PENDING_MAX_AGE_MS = 60 * 60 * 1000;

type Pending = { text: string; at: number };

export function savePendingShare(text: string, storage: Storage = localStorage): void {
  storage.setItem(PENDING_KEY, JSON.stringify({ text, at: Date.now() } satisfies Pending));
}

export function hasPendingShare(storage: Storage = localStorage): boolean {
  return storage.getItem(PENDING_KEY) !== null;
}

// Returns the shared text once and forgets it, so a reload cannot send it again.
export function takePendingShare(storage: Storage = localStorage): string | null {
  const raw = storage.getItem(PENDING_KEY);
  storage.removeItem(PENDING_KEY);
  if (!raw) return null;
  try {
    const pending = JSON.parse(raw) as Pending;
    if (typeof pending.text !== "string" || Date.now() - pending.at > PENDING_MAX_AGE_MS)
      return null;
    return pending.text;
  } catch {
    return null;
  }
}
