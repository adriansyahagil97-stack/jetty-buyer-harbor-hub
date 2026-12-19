import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { PageError, PageNotFound } from "@/components/data-states";
import { DevicesPage } from "@/components/device/devices-page";
import { Skeleton } from "@/components/ui/skeleton";
import { accountQuery } from "@/lib/account";
import { devicesQuery } from "@/lib/device/device-api";
import { can } from "@/lib/permissions";

export const Route = createFileRoute("/_authenticated/devices")({
  head: () => ({
    meta: [
      { title: "Perangkat Penerima — JETTYFLOW" },
      {
        name: "description",
        content: "HP uji yang meneruskan notifikasi grup WhatsApp yang diizinkan.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery(context.user.id));
    if (can(account.roles, "administer")) await context.queryClient.ensureQueryData(devicesQuery());
  },
  component: Page,
  pendingComponent: () => <Skeleton className="mx-auto h-64 max-w-3xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  return <DevicesPage canAdminister={can(account.roles, "administer")} />;
}
