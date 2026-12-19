import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ClipboardCheck } from "lucide-react";

import { EmptyState } from "@/components/data-states";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { eventTypeLabel } from "@/lib/intake/display";
import { openReviewsQuery, type ReviewRow } from "@/lib/intake/intake-api";
import { reasonLabel } from "@/lib/intake/types";
import { formatWitaDateTime } from "@/lib/wita";

// Read-only for now: shows what the system did not dare to record and why. Deciding an item
// (link to an activity, correct and record, or reject) is the next step and will go through the
// same database rules, never a direct table edit.
export function ReviewQueuePage() {
  const { data: reviews } = useSuspenseQuery(openReviewsQuery());
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Operasional"
        title="Review Queue"
        description="Pesan yang tidak cukup jelas untuk dicatat otomatis. Tidak ada data yang diubah sampai ada keputusan."
      />
      {reviews.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="Tidak ada yang perlu direview" />
      ) : (
        <ul className="space-y-3">
          {reviews.map((review) => (
            <ReviewCard key={review.id} review={review} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewCard({ review }: { review: ReviewRow }) {
  const proposed = review.proposed_item ?? {};
  const read = [
    proposed.time ? `jam ${proposed.time}` : null,
    proposed.date ? `tanggal ${proposed.date}` : null,
    proposed.bg ? `BG ${proposed.bg}` : null,
    proposed.jetty ? `Jetty ${proposed.jetty}` : null,
    proposed.reason ? `alasan ${proposed.reason}` : null,
    proposed.gunung ? `Gunung ${proposed.gunung}` : null,
  ].filter(Boolean);
  return (
    <li className="space-y-2 rounded-lg border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone="attention">Perlu review</StatusBadge>
        {review.message?.is_test ? <StatusBadge tone="inactive">UJI</StatusBadge> : null}
        <span className="font-medium">{eventTypeLabel(proposed.event_type)}</span>
        <span className="font-mono text-xs text-muted-foreground">
          masuk {formatWitaDateTime(review.created_at)}
        </span>
      </div>
      {read.length ? <p className="text-sm">Terbaca: {read.join(", ")}</p> : null}
      <ul className="list-disc pl-5 text-sm text-muted-foreground">
        {review.reasons.map((reason, index) => (
          <li key={`${reason.code}-${index}`}>{reasonLabel(reason)}</li>
        ))}
      </ul>
      {proposed.evidence ? (
        <p className="text-sm">
          Bagian pesan: <span className="font-mono">“{proposed.evidence}”</span>
        </p>
      ) : null}
      {review.message ? (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Pesan asli</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-xs">
            {review.message.raw_text}
          </pre>
        </details>
      ) : null}
      {review.candidate_activity_ids.length ? (
        <p className="flex flex-wrap gap-x-3 text-sm">
          <span className="text-muted-foreground">Kemungkinan aktivitas:</span>
          {review.candidate_activity_ids.map((id, index) => (
            <Link
              key={id}
              to="/activities/$activityId"
              params={{ activityId: id }}
              className="text-primary underline-offset-4 hover:underline"
            >
              Aktivitas {index + 1}
            </Link>
          ))}
        </p>
      ) : null}
    </li>
  );
}
