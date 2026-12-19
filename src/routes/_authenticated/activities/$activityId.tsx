import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { ActivityDetailPage } from "@/components/activity/activity-detail";
import { PageError, PageNotFound } from "@/components/data-states";
import { Skeleton } from "@/components/ui/skeleton";
import { accountQuery } from "@/lib/account";
import { activityDetailQuery, referenceQuery } from "@/lib/activity-api";

export const Route = createFileRoute("/_authenticated/activities/$activityId")({
  head: () => ({
    meta: [
      { title: "Detail Aktivitas — JETTYFLOW" },
      { name: "description", content: "Linimasa operasional dan laporan Daily Activity." },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(activityDetailQuery(params.activityId)),
      context.queryClient.ensureQueryData(referenceQuery()),
    ]),
  component: Page,
  pendingComponent: () => <Skeleton className="mx-auto h-96 max-w-5xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const { activityId } = Route.useParams();
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  return <ActivityDetailPage activityId={activityId} userId={user.id} roles={account.roles} />;
}
