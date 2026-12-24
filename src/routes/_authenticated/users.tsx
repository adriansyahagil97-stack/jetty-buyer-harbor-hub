import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { PageError, PageNotFound } from "@/components/data-states";
import { UsersPage } from "@/components/users/users-page";
import { Skeleton } from "@/components/ui/skeleton";
import { accountQuery } from "@/lib/account";
import { can } from "@/lib/permissions";
import { roleHistoryQuery, usersQuery } from "@/lib/users-api";

export const Route = createFileRoute("/_authenticated/users")({
  head: () => ({
    meta: [
      { title: "Users & Permissions — JETTYFLOW" },
      { name: "description", content: "Peran pengguna JETTYFLOW dan riwayat perubahannya." },
      { name: "robots", content: "noindex" },
    ],
  }),
  // The account list is only asked for by an Administrator; the database refuses everyone else anyway.
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery(context.user.id));
    if (can(account.roles, "administer")) {
      await Promise.all([
        context.queryClient.ensureQueryData(usersQuery()),
        context.queryClient.ensureQueryData(roleHistoryQuery()),
      ]);
    }
  },
  component: Page,
  pendingComponent: () => <Skeleton className="mx-auto h-64 max-w-3xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  return <UsersPage canAdminister={can(account.roles, "administer")} />;
}
