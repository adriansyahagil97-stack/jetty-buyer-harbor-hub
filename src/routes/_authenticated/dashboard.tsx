import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { DashboardPage } from "@/components/dashboard/dashboard-page";
import { accountQuery } from "@/lib/account";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — JETTYFLOW" },
      {
        name: "description",
        content:
          "Dashboard operasional JETTYFLOW: tongkang aktif, status jetty, dan event terbaru.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Dashboard — JETTYFLOW" },
      {
        property: "og:description",
        content:
          "Dashboard operasional JETTYFLOW: tongkang aktif, status jetty, dan event terbaru.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  return (
    <DashboardPage name={account.fullName || account.email || user.email} roles={account.roles} />
  );
}
