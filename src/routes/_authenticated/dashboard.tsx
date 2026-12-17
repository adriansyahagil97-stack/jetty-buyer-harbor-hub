import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS, accountQuery } from "@/lib/account";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Beranda — JETTYFLOW" },
      { name: "description", content: "Beranda JETTYFLOW untuk operasional jetty dan tongkang." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Beranda — JETTYFLOW" },
      { property: "og:description", content: "Beranda JETTYFLOW untuk operasional jetty dan tongkang." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  const name = account.fullName || account.email || user.email;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">Beranda</p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-wide sm:text-4xl">
          Selamat datang, {name}
        </h1>
      </div>

      {account.roles.length === 0 ? (
        <Alert>
          <ShieldAlert />
          <AlertTitle>Akun Anda belum memiliki peran</AlertTitle>
          <AlertDescription>
            Anda sudah masuk, tetapi belum dapat melihat data operasional. Minta Administrator untuk
            memberikan peran kepada akun ini.
          </AlertDescription>
        </Alert>
      ) : null}

      <section className="rounded-lg border bg-card">
        <h2 className="border-b px-5 py-3 font-display text-lg font-semibold tracking-wide">Akun Anda</h2>
        <dl className="grid gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <dt className="text-sm text-muted-foreground">Nama</dt>
          <dd className="min-w-0 truncate text-sm">{account.fullName || "—"}</dd>
          <dt className="text-sm text-muted-foreground">Email</dt>
          <dd className="min-w-0 truncate font-mono text-sm">{account.email || user.email}</dd>
          <dt className="text-sm text-muted-foreground">Peran</dt>
          <dd className="flex flex-wrap gap-1.5">
            {account.roles.length === 0 ? (
              <span className="text-sm">Belum ada</span>
            ) : (
              account.roles.map((role) => (
                <Badge key={role} variant="secondary">
                  {ROLE_LABELS[role]}
                </Badge>
              ))
            )}
          </dd>
        </dl>
      </section>

      <p className="text-sm text-muted-foreground">
        Menu bertanda <span className="font-mono text-xs uppercase tracking-wider">Segera</span> belum
        tersedia dan akan ditambahkan pada tahap berikutnya.
      </p>
    </div>
  );
}
