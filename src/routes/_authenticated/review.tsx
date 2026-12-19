import { createFileRoute } from "@tanstack/react-router";

import { PageError, PageNotFound } from "@/components/data-states";
import { ReviewQueuePage } from "@/components/intake/review-queue";
import { Skeleton } from "@/components/ui/skeleton";
import { openReviewsQuery } from "@/lib/intake/intake-api";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "Review Queue — JETTYFLOW" },
      { name: "description", content: "Pesan yang perlu diperiksa sebelum dicatat." },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(openReviewsQuery()),
  component: ReviewQueuePage,
  pendingComponent: () => <Skeleton className="mx-auto h-64 max-w-3xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});
