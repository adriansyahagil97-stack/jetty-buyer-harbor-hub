import { EVENT_LABELS, type EventType } from "@/lib/activities";
import type { IntakeResult, ItemOutcome } from "@/lib/intake/types";

// Words shown on the Pesan Masuk and Review Queue pages.

export const OUTCOME_LABELS: Record<ItemOutcome["status"], string> = {
  APPLIED: "Tercatat",
  DUPLICATE: "Sudah tercatat (duplikat)",
  REVIEW: "Perlu review",
};

export const MESSAGE_STATUS_LABELS: Record<string, string> = {
  RECEIVED: "Diterima",
  PENDING: "Menunggu",
  PROCESSED: "Selesai diproses",
  NEEDS_REVIEW: "Ada yang perlu review",
  FAILED: "Gagal dibaca",
};

export function eventTypeLabel(type: string | null | undefined): string {
  if (!type) return "Kejadian tidak dikenali";
  if (type === "UNKNOWN") return "Kejadian tidak dikenali";
  return EVENT_LABELS[type as EventType] ?? type;
}

// "2 tercatat · 1 duplikat · 1 perlu review"
export function resultSummary(
  result: Pick<IntakeResult, "applied" | "duplicates" | "reviews">,
): string {
  const parts: string[] = [];
  if (result.applied) parts.push(`${result.applied} tercatat`);
  if (result.duplicates) parts.push(`${result.duplicates} duplikat`);
  if (result.reviews) parts.push(`${result.reviews} perlu review`);
  return parts.length ? parts.join(" · ") : "Tidak ada kejadian";
}

/** Label for a processed message in which no operational event was found (chat, "ok siap", a photo
 * caption). It stays stored as evidence, but it is not an event and it does not go to review. */
export const NON_OPERATIONAL_LABEL = "Bukan laporan operasional";

export function isNonOperational(
  status: string,
  result: Pick<IntakeResult, "applied" | "duplicates" | "reviews"> | null | undefined,
): boolean {
  return (
    status === "PROCESSED" && !!result && !result.applied && !result.duplicates && !result.reviews
  );
}

export function firstLine(text: string, max = 80): string {
  const line =
    text
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find((part) => part !== "" && !/^\[(?:uji|test)\]$/i.test(part)) ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

// ---------- Review Queue ----------
export const DECISION_LABELS: Record<string, string> = {
  APPROVE: "Disetujui",
  EDIT: "Diubah lalu dicatat",
  REJECT: "Ditolak",
};

// Same normalisation as the database (norm_name): upper case, no leading BG/TB, letters and digits only.
export function normName(value: string | null | undefined): string {
  return (value ?? "")
    .toUpperCase()
    .replace(/^\s*(BG|TB)\b\.?\s*/, "")
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}

type ItemLike = {
  event_type?: string | null;
  time?: string | null;
  date?: string | null;
  bg?: string | null;
  jetty?: string | null;
  reason?: string | null;
  gunung?: number | null;
};

// "jam 10:15, tanggal 19-12-2026, BG UJI BG 01, alasan hujan"
export function itemSummary(item: ItemLike | null | undefined): string {
  if (!item) return "";
  const date =
    item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date.split("-").reverse().join("-")
      : item.date;
  return [
    item.time ? `jam ${item.time}` : null,
    date ? `tanggal ${date}` : "tanggal tidak tertulis",
    item.bg ? `BG ${item.bg}` : null,
    item.jetty ? `Jetty ${item.jetty}` : null,
    item.reason ? `alasan ${item.reason}` : null,
    item.gunung ? `Gunung ${item.gunung}` : null,
  ]
    .filter(Boolean)
    .join(", ");
}

type ActivityOption = { id: string; bg_name: string; status: string };

// The activity the item most likely belongs to: the one the database linked, the only candidate, or the
// active activity with exactly the barge name that was read. Otherwise none: the reviewer chooses.
export function suggestedActivityId(
  review: {
    activity_id: string | null;
    candidate_activity_ids: string[];
    proposed_item: ItemLike | null;
  },
  activities: readonly ActivityOption[],
): string | null {
  if (review.activity_id) return review.activity_id;
  if (review.candidate_activity_ids.length === 1) return review.candidate_activity_ids[0] ?? null;
  const bg = normName(review.proposed_item?.bg);
  if (!bg) return null;
  const matches = activities.filter((a) => a.status === "ACTIVE" && normName(a.bg_name) === bg);
  return matches.length === 1 ? (matches[0]?.id ?? null) : null;
}
