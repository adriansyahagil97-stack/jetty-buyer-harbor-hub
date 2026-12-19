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

export function firstLine(text: string, max = 80): string {
  const line =
    text
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find((part) => part !== "" && !/^\[(?:uji|test)\]$/i.test(part)) ?? "";
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
