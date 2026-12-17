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
