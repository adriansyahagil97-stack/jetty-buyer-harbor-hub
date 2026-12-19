// All times in JETTYFLOW are Berau local time (UTC+08:00), whatever the device's time zone.
// "Asia/Makassar" is the valid IANA zone for it and is internal only: the screen always says WITA (BERAU).
export const WITA_LABEL = "WITA (BERAU)";

const numeric = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Makassar",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const weekday = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Makassar", weekday: "long" });

function parts(value: Date | string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of numeric.formatToParts(new Date(value))) out[part.type] = part.value;
  return out;
}

// DD-MM-YYYY
export function formatWitaDate(value: Date | string): string {
  const p = parts(value);
  return `${p["day"] ?? ""}-${p["month"] ?? ""}-${p["year"] ?? ""}`;
}

// DD-MM-YYYY HH:mm (24-hour)
export function formatWitaDateTime(value: Date | string): string {
  const p = parts(value);
  return `${formatWitaDate(value)} ${p["hour"] ?? ""}:${p["minute"] ?? ""}`;
}

// Header clock: "Kamis, 17-12-2026 · 00:15 WITA (BERAU)"
export function formatWita(value: Date | string): string {
  const p = parts(value);
  return `${weekday.format(new Date(value))}, ${formatWitaDate(value)} · ${p["hour"] ?? ""}:${p["minute"] ?? ""} ${WITA_LABEL}`;
}

// ---- Input and report helpers (added for the Daily Activity module) ----
const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;

// "2026-12-19T16:50" typed in a datetime-local field is Berau time, whatever the device zone is.
// Returns the UTC instant as ISO text, or null when the text is not a real date and time.
export function parseWitaInput(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(wall);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  )
    return null;
  return new Date(wall - WITA_OFFSET_MS).toISOString();
}

// The inverse: an instant shown in a datetime-local field as Berau time.
export function toWitaInputValue(value: Date | string): string {
  return new Date(new Date(value).getTime() + WITA_OFFSET_MS).toISOString().slice(0, 16);
}

// HH:mm (24-hour)
export function formatWitaTime(value: Date | string): string {
  const p = parts(value);
  return `${p["hour"] ?? ""}:${p["minute"] ?? ""}`;
}

// "Kamis, 17-12-2026"
export function formatWitaWeekdayDate(value: Date | string): string {
  return `${weekday.format(new Date(value))}, ${formatWitaDate(value)}`;
}

export function addMinutes(value: Date | string, minutes: number): string {
  return new Date(new Date(value).getTime() + minutes * 60_000).toISOString();
}
