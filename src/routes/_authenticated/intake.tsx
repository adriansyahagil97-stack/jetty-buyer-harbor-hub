import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { PageError, PageNotFound } from "@/components/data-states";
import { IntakePage } from "@/components/intake/intake-page";
import { Skeleton } from "@/components/ui/skeleton";
import { accountQuery } from "@/lib/account";
import { MAX_MESSAGE_LENGTH } from "@/lib/intake/types";
import { can } from "@/lib/permissions";

// `?text=` fills the box: used by the Android share button (Web Share Target) in the next step.
type IntakeSearch = { text?: string };

export const Route = createFileRoute("/_authenticated/intake")({
  validateSearch: (search: Record<string, unknown>): IntakeSearch => {
    const parts = [search["title"], search["text"]].filter(
      (part): part is string => typeof part === "string" && part.trim() !== "",
    );
    return parts.length ? { text: parts.join("\n").slice(0, MAX_MESSAGE_LENGTH) } : {};
  },
  head: () => ({
    meta: [
      { title: "Pesan Masuk — JETTYFLOW" },
      {
        name: "description",
        content: "Masukkan pesan laporan operasional untuk dicatat otomatis.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
  pendingComponent: () => <Skeleton className="mx-auto h-96 max-w-3xl" />,
  errorComponent: PageError,
  notFoundComponent: PageNotFound,
});

function Page() {
  const { text } = Route.useSearch();
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  return (
    <IntakePage
      initialText={text ?? ""}
      canOperate={can(account.roles, "operate")}
      canReview={can(account.roles, "review")}
    />
  );
}
