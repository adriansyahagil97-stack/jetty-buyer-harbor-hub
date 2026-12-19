import {
  deriveLoadingPauses,
  findEvent,
  normalizeEventType,
  sortEvents,
  type ActivityEvent,
} from "@/lib/activities";
import { formatWitaDate, formatWitaTime, formatWitaWeekdayDate } from "@/lib/wita";

// Builds the Daily Activity report (one per barge) from stored records only.
// The layout is the approved one in docs/jettflow/report-formats.md. Nothing is invented:
// a part without data stays empty, and an empty draft is written "-".

export const SHIFT_OPTIONS = ["1 (SIANG)", "2 (MALAM)"] as const;

export type ReportRemark = { occurred_at: string | null; line_text: string; line_order: number };
export type ReportTemperature = { label: string; value_raw: string };
export type ReportInput = {
  companyName: string;
  berthingCode: string | null;
  jettyNumber: number | null;
  cob: string | null;
  reportDate: string; // any instant on the day to print as DATE (Berau time)
  shift: string | null;
  tbName: string | null;
  bgName: string;
  events: readonly ActivityEvent[];
  remarks: readonly ReportRemark[];
  temperatures: readonly ReportTemperature[];
  draft: { fwd: string | null; md: string | null; aft: string | null } | null;
  masterJettyName: string | null;
};

const RULE_LONG = "--------------------------------------------";
const RULE_SHORT = "-------------------------------------";

function stamp(event: ActivityEvent | undefined): string {
  return event ? `${formatWitaTime(event.occurred_at)} / ${formatWitaDate(event.occurred_at)}` : "";
}

type Line = { at: number | null; text: string };

// The words used in the timed Remark section for the structured events.
export function remarkTextForEvent(event: ActivityEvent): string | null {
  switch (normalizeEventType(event.event_type)) {
    case "HCI_IDS":
      return "HCI & IDS";
    case "STOP_LOADING":
      return `Stop Loading ${event.reason ?? ""}`.trim();
    case "CONTINUE_LOADING":
      return event.gunung !== null
        ? `Continue Loading Gunung ke ${event.gunung}`
        : "Continue Loading";
    default:
      return null;
  }
}

const compact = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function buildRemarkLines(
  events: readonly ActivityEvent[],
  remarks: readonly ReportRemark[],
): { dayLabel: string; lines: string[] }[] {
  const lines: Line[] = [];
  const seen = new Set<string>();
  const dayOf = (iso: string) => formatWitaDate(iso);

  for (const event of sortEvents(events)) {
    const text = remarkTextForEvent(event);
    if (!text) continue;
    lines.push({
      at: new Date(event.occurred_at).getTime(),
      text: `${formatWitaTime(event.occurred_at)} ${text}`,
    });
    seen.add(`${formatWitaTime(event.occurred_at)}|${dayOf(event.occurred_at)}|${compact(text)}`);
  }
  const untimed: ReportRemark[] = [];
  for (const remark of [...remarks].sort((a, b) => a.line_order - b.line_order)) {
    if (!remark.occurred_at) {
      untimed.push(remark);
      continue;
    }
    // A remark that repeats an event line (same minute, same words) is printed once.
    const key = `${formatWitaTime(remark.occurred_at)}|${dayOf(remark.occurred_at)}|${compact(remark.line_text)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({
      at: new Date(remark.occurred_at).getTime(),
      text: `${formatWitaTime(remark.occurred_at)} ${remark.line_text.trim()}`,
    });
  }
  lines.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));

  const groups: { dayLabel: string; lines: string[] }[] = [];
  for (const line of lines) {
    const iso = new Date(line.at ?? 0).toISOString();
    const dayLabel = formatWitaWeekdayDate(iso);
    const last = groups.at(-1);
    if (last && last.dayLabel === dayLabel) last.lines.push(line.text);
    else groups.push({ dayLabel, lines: [line.text] });
  }
  if (untimed.length > 0) {
    const tail = groups.at(-1);
    const texts = untimed.map((remark) => remark.line_text.trim());
    if (tail) tail.lines.push(...texts);
    else groups.push({ dayLabel: "", lines: texts });
  }
  return groups;
}

export function buildDailyReport(input: ReportInput): string {
  const stage = (type: Parameters<typeof findEvent>[1]) => findEvent(input.events, type);
  const out: string[] = [];

  out.push(`DAILY ACTIVITY  ${input.companyName}`);
  out.push(RULE_LONG);
  out.push(`BARGE ${input.berthingCode ?? ""}`.trimEnd());
  out.push(`JETTY ${input.jettyNumber ?? ""}`.trimEnd());
  out.push(`COB : ${input.cob ? `${input.cob} MT` : ""}`.trimEnd());
  out.push(RULE_SHORT);
  out.push(`DATE : ${formatWitaDate(input.reportDate)}`);
  out.push(`SHIFT : ${input.shift ?? ""}`.trimEnd());
  out.push(RULE_SHORT);
  out.push(`TB : ${input.tbName ?? ""}`.trimEnd());
  out.push(`BG : ${input.bgName}`);
  out.push(RULE_SHORT);
  out.push(`*-ARV : ${stamp(stage("ARV"))}*`);
  out.push(`*-A/S : ${stamp(stage("AS"))}*`);
  out.push(`*-COMM : ${stamp(stage("COMM"))}*`);
  out.push(`*-COMP : ${stamp(stage("COMP"))}*`);
  out.push(`*-FINAL DRAFT : ${stamp(stage("FINAL_DRAFT"))}*`);
  out.push(`*-CSOF : ${stamp(stage("CSOF"))}*`);
  out.push("");
  out.push("*=====REMARK=====*");
  for (const group of buildRemarkLines(input.events, input.remarks)) {
    if (group.dayLabel) out.push(group.dayLabel);
    out.push(...group.lines);
  }
  out.push("");
  out.push("TEMPERATURE :");
  for (const temperature of input.temperatures)
    out.push(`${temperature.label} : ${temperature.value_raw}`);
  out.push("DRAFT");
  out.push(`FWD : ${input.draft?.fwd?.trim() || "-"}`);
  out.push(`MD : ${input.draft?.md?.trim() || "-"}`);
  out.push(`AFT : ${input.draft?.aft?.trim() || "-"}`);
  out.push("");
  out.push("*=====MASTER JETTY=====*");
  out.push("*(PT. SEN)*");
  out.push(input.masterJettyName ?? "");
  return out.join("\n");
}

// The date printed as DATE when nobody picked one: the day of the CSOF, else the latest event.
export function defaultReportDate(events: readonly ActivityEvent[], fallback: string): string {
  const closing = findEvent(events, "CSOF");
  if (closing) return closing.occurred_at;
  const last = sortEvents(events).at(-1);
  return last ? last.occurred_at : fallback;
}

export type ReportReadiness = { ready: boolean; missing: string[] };

// "Ready" means the stored timeline runs from ARV to CSOF, with no Stop Loading left open.
export function reportReadiness(events: readonly ActivityEvent[]): ReportReadiness {
  const missing: string[] = [];
  if (!findEvent(events, "ARV")) missing.push("ARV");
  if (!findEvent(events, "AS")) missing.push("A/S");
  if (!findEvent(events, "COMP")) missing.push("COMP");
  if (!findEvent(events, "CSOF")) missing.push("CSOF");
  if (deriveLoadingPauses(events).some((pause) => pause.status === "ONGOING"))
    missing.push("Continue Loading (Stop Loading masih berjalan)");
  return { ready: missing.length === 0, missing };
}
