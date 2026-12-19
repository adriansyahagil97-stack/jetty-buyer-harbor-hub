import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { PageError, PageNotFound } from "@/components/data-states";
import { MasterDataPage, MasterDataPending } from "@/components/master-data-page";
import { accountQuery } from "@/lib/account";
import { masterQuery, validateMasterSearch } from "@/lib/master-data";
import { can } from "@/lib/permissions";

export const Route = createFileRoute("/_authenticated/master/buyers")({
  validateSearch: validateMasterSearch,
  head: () => ({
    meta: [
      { title: "Perusahaan — JETTYFLOW" },
      { name: "description", content: "Kelola daftar Perusahaan yang dilayani dalam operasional jetty dan tongkang." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Perusahaan — JETTYFLOW" },
      { property: "og:description", content: "Kelola daftar Perusahaan yang dilayani dalam operasional jetty dan tongkang." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(masterQuery("buyer")),
  component: Page,
  pendingComponent: MasterDataPending,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));

  return (
    <MasterDataPage
      kind="buyer"
      description="Kelola daftar Perusahaan yang dilayani dalam operasional jetty dan tongkang."
      isAdmin={can(account.roles, "manageMaster")}
      search={search}
      onSearchChange={(next) => void navigate({ to: ".", search: next, replace: true })}
    />
  );
}
