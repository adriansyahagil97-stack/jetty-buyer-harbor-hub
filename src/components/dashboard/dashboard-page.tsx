import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  ShieldAlert,
  Ship,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/data-states";
import { StatusBadge } from "@/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AppRole } from "@/lib/account";
import { activitiesQuery, referenceQuery } from "@/lib/activity-api";
import {
  EVENT_SHORT,
  DASHBOARD_ACTIVITY_LIMIT,
  lastMessageQuery,
  summarizeDashboard,
  type JettyOccupant,
  type JettyStatus,
} from "@/lib/dashboard";
import { can } from "@/lib/permissions";
import { openReviewCountQuery } from "@/lib/review";
import { WITA_LABEL, formatWitaDateTime, formatWitaTime, formatWitaWeekdayDate } from "@/lib/wita";

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border bg-card">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        <h2 className="font-display text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  hint,
  tone = "default",
}: {
  icon: LucideIcon;
  label: string;
  value: number | string;
  hint: string;
  tone?: "default" | "attention";
}) {
  return (
    <div className="rounded-lg border bg-card px-4 py-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Icon
          className={`size-4 ${tone === "attention" ? "text-signal-foreground" : "text-primary"}`}
          aria-hidden="true"
        />
        {label}
      </div>
      <p className="mt-2 font-display text-3xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function OccupantRow({ item }: { item: JettyOccupant }) {
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <Link
          to="/activities/$activityId"
          params={{ activityId: item.activityId }}
          className="block truncate font-medium hover:underline"
        >
          {item.bgName}
        </Link>
        <p className="truncate text-xs text-muted-foreground">
          {[item.companyCode, item.berthingCode, item.tbName].filter(Boolean).join(" · ") || "—"}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <StatusBadge tone={item.phase === "Stop Loading" ? "attention" : "active"}>
          {item.phase}
        </StatusBadge>
        <p className="mt-1 font-mono text-xs text-muted-foreground">
          {formatWitaDateTime(item.since)}
        </p>
      </div>
    </li>
  );
}

function JettyCard({ jetty }: { jetty: JettyStatus }) {
  const empty = jetty.alongside.length === 0 && jetty.waiting.length === 0;
  return (
    <div className="rounded-md border px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          <Anchor className="size-4 text-primary" aria-hidden="true" />
          Jetty {jetty.number}
        </p>
        <StatusBadge tone={jetty.alongside.length > 0 ? "active" : "inactive"}>
          {jetty.alongside.length > 0
            ? `${jetty.alongside.length} sandar`
            : jetty.waiting.length > 0
              ? "Menunggu sandar"
              : "Kosong"}
        </StatusBadge>
      </div>
      {empty ? (
        <p className="mt-2 text-sm text-muted-foreground">Tidak ada tongkang aktif tercatat.</p>
      ) : (
        <>
          {jetty.alongside.length > 0 ? (
            <ul className="mt-1 divide-y">
              {jetty.alongside.map((item) => (
                <OccupantRow key={item.activityId} item={item} />
              ))}
            </ul>
          ) : null}
          {jetty.waiting.length > 0 ? (
            <div className="mt-2">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Tiba, belum sandar
              </p>
              <ul className="divide-y">
                {jetty.waiting.map((item) => (
                  <OccupantRow key={item.activityId} item={item} />
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Memuat data dashboard">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-56 rounded-lg" />
      <Skeleton className="h-56 rounded-lg" />
    </div>
  );
}

// Operational command centre: every figure comes from the database; nothing is estimated.
export function DashboardPage({ name, roles }: { name: string; roles: AppRole[] }) {
  const canView = can(roles, "view");
  const canReview = can(roles, "review");
  const activities = useQuery({ ...activitiesQuery(), enabled: canView });
  const reference = useQuery({ ...referenceQuery(), enabled: canView });
  const reviews = useQuery({ ...openReviewCountQuery, enabled: canReview });
  const lastMessage = useQuery({ ...lastMessageQuery, enabled: canView });

  const refresh = () => {
    void activities.refetch();
    void reference.refetch();
    if (canReview) void reviews.refetch();
    void lastMessage.refetch();
  };

  const loading = activities.isPending || reference.isPending;
  const failed = activities.isError || reference.isError;
  const summary =
    activities.data && reference.data
      ? summarizeDashboard(activities.data, reference.data, new Date())
      : null;
  const updatedAt = activities.dataUpdatedAt ? new Date(activities.dataUpdatedAt) : null;
  const openReviews = reviews.data ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{formatWitaWeekdayDate(new Date())}</p>
          <h1 className="mt-1 font-display text-2xl font-semibold sm:text-3xl">Dashboard</h1>
          <p className="mt-1 truncate text-sm text-muted-foreground">Selamat datang, {name}</p>
        </div>
        {canView ? (
          <div className="flex items-center gap-3">
            {updatedAt ? (
              <span className="text-xs text-muted-foreground">
                Diperbarui {formatWitaTime(updatedAt)} {WITA_LABEL}
              </span>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={refresh}
              disabled={activities.isFetching}
              aria-label="Muat ulang data dashboard"
            >
              <RefreshCw
                className={activities.isFetching ? "animate-spin" : ""}
                aria-hidden="true"
              />
              Muat ulang
            </Button>
          </div>
        ) : null}
      </div>

      {roles.length === 0 ? (
        <Alert>
          <ShieldAlert />
          <AlertTitle>Akun Anda belum memiliki peran</AlertTitle>
          <AlertDescription>
            Anda sudah masuk, tetapi belum dapat melihat data operasional. Minta Administrator untuk
            memberikan peran kepada akun ini.
          </AlertDescription>
        </Alert>
      ) : null}

      {!canView ? null : loading ? (
        <DashboardSkeleton />
      ) : failed || !summary ? (
        <Alert variant="destructive">
          <WifiOff />
          <AlertTitle>Data operasional gagal dimuat</AlertTitle>
          <AlertDescription>
            <p>
              Periksa koneksi internet, lalu coba lagi. Data yang tampil sebelumnya tidak diubah.
            </p>
            <Button className="mt-3" size="sm" variant="outline" onClick={refresh}>
              Coba lagi
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {summary.truncated ? (
            <p className="rounded-md border border-signal bg-signal/40 px-3 py-2 text-sm text-signal-foreground">
              Angka dihitung dari {DASHBOARD_ACTIVITY_LIMIT} aktivitas terbaru.
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              icon={Ship}
              label="Tongkang aktif"
              value={summary.activeCount}
              hint="Status Aktif"
            />
            <Stat
              icon={Anchor}
              label="Aktivitas hari ini"
              value={summary.todayCount}
              hint="Tiba atau ada event hari ini"
            />
            <Stat
              icon={CheckCircle2}
              label="Selesai hari ini"
              value={summary.completedTodayCount}
              hint="CSOF tercatat hari ini"
            />
            <Stat
              icon={AlertTriangle}
              label="Perlu perhatian"
              value={(canReview ? openReviews : 0) + summary.incompleteActiveCount}
              hint={canReview ? "Review terbuka + data belum lengkap" : "Data belum lengkap"}
              tone={
                (canReview ? openReviews : 0) + summary.incompleteActiveCount > 0
                  ? "attention"
                  : "default"
              }
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Section
              title="Status Jetty"
              action={<span className="text-xs text-muted-foreground">Dari event tercatat</span>}
            >
              <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">
                {summary.jetties.map((jetty) => (
                  <JettyCard key={jetty.number} jetty={jetty} />
                ))}
              </div>
            </Section>

            <Section title="Perusahaan">
              <ul className="divide-y">
                {summary.companies.map((company) => (
                  <li
                    key={company.code}
                    className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{company.code}</p>
                      <p className="truncate text-xs text-muted-foreground">{company.name}</p>
                    </div>
                    <dl className="grid shrink-0 grid-cols-2 gap-x-5 text-right">
                      <dt className="text-xs text-muted-foreground">Aktif</dt>
                      <dt className="text-xs text-muted-foreground">Hari ini</dt>
                      <dd className="font-display text-lg font-semibold tabular-nums">
                        {company.active}
                      </dd>
                      <dd className="font-display text-lg font-semibold tabular-nums">
                        {company.today}
                      </dd>
                    </dl>
                  </li>
                ))}
              </ul>
            </Section>
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <Section
              title="Event terbaru"
              action={
                <Button asChild variant="ghost" size="sm">
                  <Link to="/activities">Semua aktivitas</Link>
                </Button>
              }
            >
              {summary.recentEvents.length === 0 ? (
                <EmptyState title="Belum ada event tercatat" />
              ) : (
                <ol className="divide-y">
                  {summary.recentEvents.map((event) => (
                    <li
                      key={event.id}
                      className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 px-4 py-2.5 sm:px-5"
                    >
                      <span className="font-mono text-xs leading-5 text-muted-foreground">
                        {formatWitaDateTime(event.occurredAt).replace(" ", "\n")}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm">
                          <span className="font-medium">{EVENT_SHORT[event.eventType]}</span>{" "}
                          <Link
                            to="/activities/$activityId"
                            params={{ activityId: event.activityId }}
                            className="hover:underline"
                          >
                            {event.bgName}
                          </Link>
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[
                            event.companyCode,
                            event.jettyNumber ? `Jetty ${event.jettyNumber}` : null,
                            event.gunung !== null ? `Gunung ${event.gunung}` : null,
                            event.reason,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Section>

            <div className="space-y-4">
              <Section title="Perlu perhatian">
                <ul className="divide-y text-sm">
                  {canReview ? (
                    <li className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                      <span className="flex items-center gap-2">
                        <ClipboardCheck
                          className="size-4 text-muted-foreground"
                          aria-hidden="true"
                        />
                        {reviews.isError
                          ? "Jumlah Review gagal dimuat"
                          : `${openReviews} pesan menunggu Review`}
                      </span>
                      <Button asChild variant="outline" size="sm">
                        <Link to="/review">Buka</Link>
                      </Button>
                    </li>
                  ) : null}
                  <li className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                    <span className="flex items-center gap-2">
                      <AlertTriangle className="size-4 text-muted-foreground" aria-hidden="true" />
                      {summary.incompleteActiveCount} aktivitas aktif belum lengkap
                    </span>
                    <Button asChild variant="outline" size="sm">
                      <Link to="/activities" search={{ status: "ACTIVE" }}>
                        Lihat
                      </Link>
                    </Button>
                  </li>
                </ul>
              </Section>

              <Section title="Kesehatan sistem">
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 px-4 py-3 text-sm sm:px-5">
                  <dt className="text-muted-foreground">Pesan terakhir diterima</dt>
                  <dd className="text-right font-mono text-xs leading-5">
                    {lastMessage.isError
                      ? "Gagal dimuat"
                      : lastMessage.isPending
                        ? "…"
                        : lastMessage.data
                          ? formatWitaDateTime(lastMessage.data.receivedAt)
                          : "Belum ada"}
                  </dd>
                  <dt className="text-muted-foreground">Data dashboard</dt>
                  <dd className="text-right font-mono text-xs leading-5">
                    {updatedAt ? formatWitaTime(updatedAt) : "—"}
                  </dd>
                  <dt className="text-muted-foreground">Cara pembaruan</dt>
                  <dd className="text-right text-xs leading-5">Manual (Muat ulang)</dd>
                </dl>
              </Section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
