import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import {
  MasterDataError,
  MasterDataNotFound,
  MasterDataPage,
  MasterDataPending,
} from "@/components/master-data-page";
import { accountQuery } from "@/lib/account";
import { masterQuery, validateMasterSearch } from "@/lib/master-data";

export const Route = createFileRoute("/_authenticated/master/jetties")({
  validateSearch: validateMasterSearch,
  head: () => ({
    meta: [
      { title: "Jetty — JETTYFLOW" },
      { name: "description", content: "Kelola daftar Jetty yang digunakan dalam operasional tongkang." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Jetty — JETTYFLOW" },
      { property: "og:description", content: "Kelola daftar Jetty yang digunakan dalam operasional tongkang." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(masterQuery("jetty")),
  component: Page,
  pendingComponent: MasterDataPending,
  errorComponent: MasterDataError,
  notFoundComponent: MasterDataNotFound,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));

  return (
    <MasterDataPage
      kind="jetty"
      description="Kelola daftar Jetty yang digunakan dalam operasional tongkang."
      isAdmin={account.roles.includes("admin")}
      search={search}
      onSearchChange={(next) => void navigate({ to: ".", search: next, replace: true })}
    />
  );
}
