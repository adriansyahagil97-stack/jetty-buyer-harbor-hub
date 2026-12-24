import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ClipboardCheck, History } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/data-states";
import { MessageReviewCard } from "@/components/intake/message-review-card";
import { ReviewDecisionDialog } from "@/components/intake/review-decision-dialog";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import type { AppRole } from "@/lib/account";
import { activitiesQuery, referenceQuery, type ActivityRow } from "@/lib/activity-api";
import {
  DECISION_LABELS,
  eventTypeLabel,
  itemSummary,
  suggestedActivityId,
} from "@/lib/intake/display";
import {
  decidedReviewsQuery,
  openReviewsQuery,
  splitReviews,
  type DecidedRow,
  type ReviewDecision,
  type ReviewRow,
} from "@/lib/intake/intake-api";
import { reasonLabel } from "@/lib/intake/types";
import { can } from "@/lib/permissions";
import { formatWitaDateTime } from "@/lib/wita";

// Shown instead of the queue to Staff and Activity Creators: since migration 0009 the database
// returns no review items to them, so an empty list would look like "nothing to review".
export function ReviewAccessRestricted() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Operasional" title="Review Queue" />
      <div role="status" className="rounded-lg border bg-card p-4 text-sm">
        <p className="font-medium">Akses terbatas</p>
        <p className="mt-1 text-muted-foreground">
          Review Queue hanya dapat dibuka oleh Administrator dan Coordinator. Pesan yang perlu
          diperiksa tetap ditangani oleh mereka; tidak ada data yang hilang.
        </p>
      </div>
    </div>
  );
}

// What /review shows for the signed-in person's roles.
export function ReviewCenter({ roles }: { roles: AppRole[] }) {
  if (!can(roles, "review")) return <ReviewAccessRestricted />;
  return <ReviewQueuePage canDecide />;
}

// Doubtful items from incoming messages. Nothing is recorded until an Administrator or Coordinator
// decides; every decision goes through resolve_review_task (migration 0006) and the same rules as
// everything else, and is kept in the audit log.
export function ReviewQueuePage({ canDecide }: { canDecide: boolean }) {
  const { data: reviews } = useSuspenseQuery(openReviewsQuery());
  const { data: decided } = useSuspenseQuery(decidedReviewsQuery());
  const { data: activities } = useSuspenseQuery(activitiesQuery());
  const { data: reference } = useSuspenseQuery(referenceQuery());
  const [open, setOpen] = useState<{ review: ReviewRow; decision: ReviewDecision } | null>(null);
  const { entries } = splitReviews(reviews);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Operasional"
        title="Review Queue"
        description="Pesan yang tidak cukup jelas untuk dicatat otomatis. Tidak ada data yang berubah sampai ada keputusan."
      />
      {!canDecide ? (
        <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">
          Keputusan hanya dapat diambil oleh Administrator atau Coordinator.
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Perlu keputusan ({reviews.length})</h2>
        {reviews.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title="Tidak ada yang perlu direview" />
        ) : (
          <ul className="space-y-3">
            {entries.map((entry) =>
              entry.kind === "group" ? (
                // Migration 0015: a message held as a whole is decided as a whole.
                <MessageReviewCard
                  key={entry.group.group}
                  group={entry.group}
                  activities={activities}
                  canDecide={canDecide}
                />
              ) : (
                <ReviewCard
                  key={entry.review.id}
                  review={entry.review}
                  activities={activities}
                  onDecide={
                    canDecide ? (decision) => setOpen({ review: entry.review, decision }) : null
                  }
                />
              ),
            )}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Sudah diputuskan</h2>
        {decided.length === 0 ? (
          <EmptyState icon={History} title="Belum ada keputusan" />
        ) : (
          <ul className="space-y-2">
            {decided.map((row) => (
              <DecidedCard key={row.id} row={row} />
            ))}
          </ul>
        )}
      </section>

      {open ? (
        <ReviewDecisionDialog
          review={open.review}
          decision={open.decision}
          activities={activities}
          companies={reference.companies}
          jetties={reference.jetties}
          suggestedActivity={suggestedActivityId(open.review, activities)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}

function ReviewCard({
  review,
  activities,
  onDecide,
}: {
  review: ReviewRow;
  activities: readonly ActivityRow[];
  onDecide: ((decision: ReviewDecision) => void) | null;
}) {
  const proposed = review.proposed_item ?? {};
  const candidates = review.candidate_activity_ids
    .map((id) => activities.find((activity) => activity.id === id))
    .filter((activity): activity is ActivityRow => activity !== undefined);
  return (
    <li className="space-y-2 rounded-lg border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone="attention">Perlu review</StatusBadge>
        {review.message?.is_test ? <StatusBadge tone="inactive">UJI</StatusBadge> : null}
        {review.message?.channel === "SHARE" ? (
          <StatusBadge tone="inactive">Bagikan</StatusBadge>
        ) : null}
        {review.message?.channel === "ANDROID" ? (
          <StatusBadge tone="inactive">HP Penerima</StatusBadge>
        ) : null}
        <span className="font-medium">{eventTypeLabel(proposed.event_type)}</span>
        <span className="font-mono text-xs text-muted-foreground">
          masuk {formatWitaDateTime(review.created_at)}
        </span>
      </div>
      <p className="text-sm">Terbaca: {itemSummary(proposed)}</p>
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
      {candidates.length ? (
        <p className="flex flex-wrap gap-x-3 text-sm">
          <span className="text-muted-foreground">Kemungkinan aktivitas:</span>
          {candidates.map((activity) => (
            <Link
              key={activity.id}
              to="/activities/$activityId"
              params={{ activityId: activity.id }}
              className="text-primary underline-offset-4 hover:underline"
            >
              {activity.bg_name}
            </Link>
          ))}
        </p>
      ) : null}
      {onDecide ? (
        <div className="grid grid-cols-3 gap-2 pt-1">
          <Button type="button" size="sm" onClick={() => onDecide("APPROVE")}>
            Setujui
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onDecide("EDIT")}>
            Ubah
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onDecide("REJECT")}>
            Tolak
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function DecidedCard({ row }: { row: DecidedRow }) {
  const edited = row.decision === "EDIT";
  return (
    <li className="space-y-1 rounded-lg border bg-card px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={row.status === "REJECTED" ? "inactive" : "active"}>
          {DECISION_LABELS[row.decision ?? ""] ?? row.status}
        </StatusBadge>
        <span className="font-medium">
          {eventTypeLabel((row.final_item ?? row.proposed_item)?.event_type)}
        </span>
      </div>
      <p className="text-muted-foreground">
        {row.decided_by_name ?? "—"} · {row.resolved_at ? formatWitaDateTime(row.resolved_at) : ""}
      </p>
      <p>Terbaca: {itemSummary(row.proposed_item)}</p>
      {edited ? <p>Dicatat: {itemSummary(row.final_item)}</p> : null}
      {row.resolution_note ? <p>Alasan: {row.resolution_note}</p> : null}
      {row.resolved_activity_id ? (
        <Link
          to="/activities/$activityId"
          params={{ activityId: row.resolved_activity_id }}
          className="text-primary underline-offset-4 hover:underline"
        >
          Buka aktivitas
        </Link>
      ) : null}
    </li>
  );
}
