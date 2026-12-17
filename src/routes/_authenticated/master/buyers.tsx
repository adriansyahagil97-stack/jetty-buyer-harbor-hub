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

export const Route = createFileRoute("/_authenticated/master/buyers")({
  validateSearch: validateMasterSearch,
  head: () => ({
    meta: [
      { title: "Buyer — JETTYFLOW" },
      { name: "description", content: "Kelola daftar Buyer yang digunakan dalam operasional jetty dan tongkang." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Buyer — JETTYFLOW" },
      { property: "og:description", content: "Kelola daftar Buyer yang digunakan dalam operasional jetty dan tongkang." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(masterQuery("buyer")),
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
      kind="buyer"
      description="Kelola daftar Buyer yang digunakan dalam operasional jetty dan tongkang."
      isAdmin={account.roles.includes("admin")}
      search={search}
      onSearchChange={(next) => void navigate({ to: ".", search: next, replace: true })}
    />
  );
}
