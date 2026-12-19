import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { ActivityListPage } from "@/components/activity/activity-list";
import { PageError, PageNotFound } from "@/components/data-states";
import { Skeleton } from "@/components/ui/skeleton";
import { accountQuery } from "@/lib/account";
import { activitiesQuery, referenceQuery } from "@/lib/activity-api";
import { validateActivitySearch } from "@/lib/activity-filters";
import { canCreateActivity } from "@/lib/activity-permissions";

export const Route = createFileRoute("/_authenticated/activities/")({
  validateSearch: validateActivitySearch,
  head: () => ({
    meta: [
      { title: "Aktivitas — JETTYFLOW" },
      { name: "description", content: "Daftar aktivitas tongkang di jetty." },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(activitiesQuery()),
      context.queryClient.ensureQueryData(referenceQuery()),
    ]),
  component: Page,
  pendingComponent: () => <Skeleton className="mx-auto h-64 max-w-6xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  return (
    <ActivityListPage
      search={search}
      onSearchChange={(next) => void navigate({ to: ".", search: next, replace: true })}
      canCreate={canCreateActivity(account.roles)}
    />
  );
}
