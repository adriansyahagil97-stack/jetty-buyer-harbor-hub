import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { PageError, PageNotFound } from "@/components/data-states";
import { ReviewCenter } from "@/components/intake/review-queue";
import { Skeleton } from "@/components/ui/skeleton";
import { accountQuery } from "@/lib/account";
import { activitiesQuery, referenceQuery } from "@/lib/activity-api";
import { decidedReviewsQuery, openReviewsQuery } from "@/lib/intake/intake-api";
import { can } from "@/lib/permissions";

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "Review Queue — JETTYFLOW" },
      { name: "description", content: "Pesan yang perlu diperiksa sebelum dicatat." },
      { name: "robots", content: "noindex" },
    ],
  }),
  // Only Administrator and Coordinator load the queue; others get an explanation, not an empty list.
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery(context.user.id));
    if (!can(account.roles, "review")) return;
    await Promise.all([
      context.queryClient.ensureQueryData(openReviewsQuery()),
      context.queryClient.ensureQueryData(decidedReviewsQuery()),
      context.queryClient.ensureQueryData(activitiesQuery()),
      context.queryClient.ensureQueryData(referenceQuery()),
    ]);
  },
  component: Page,
  pendingComponent: () => <Skeleton className="mx-auto h-64 max-w-3xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  return <ReviewCenter roles={account.roles} />;
}
