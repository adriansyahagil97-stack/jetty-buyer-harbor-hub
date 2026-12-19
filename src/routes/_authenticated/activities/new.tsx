import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";

import { ActivityFormPage } from "@/components/activity/activity-form";
import { PageError, PageNotFound } from "@/components/data-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { accountQuery } from "@/lib/account";
import { referenceQuery } from "@/lib/activity-api";
import { canCreateActivity } from "@/lib/activity-permissions";

export const Route = createFileRoute("/_authenticated/activities/new")({
  head: () => ({
    meta: [
      { title: "Aktivitas Baru — JETTYFLOW" },
      { name: "description", content: "Catat kedatangan tongkang di jetty." },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(referenceQuery()),
  component: Page,
  pendingComponent: () => <Skeleton className="mx-auto h-96 max-w-xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  if (!canCreateActivity(account.roles)) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="font-display text-2xl font-semibold">Tidak ada izin</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Peran Anda hanya dapat melihat aktivitas.
        </p>
        <Button asChild className="mt-5">
          <Link to="/activities">Ke daftar aktivitas</Link>
        </Button>
      </div>
    );
  }
  return <ActivityFormPage />;
}
