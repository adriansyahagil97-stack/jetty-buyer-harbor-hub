import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PauseCircle, Plus, Search, Ship, X } from "lucide-react";

import { ActivityStatusBadge, CompletenessBadge } from "@/components/activity/activity-ui";
import { EmptyState } from "@/components/data-states";
import { MobileCard, MobileCardList } from "@/components/mobile-card-list";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { activitiesQuery, referenceQuery, type ActivityRow } from "@/lib/activity-api";
import {
  filterActivities,
  validateActivitySearch,
  type ActivitySearch,
} from "@/lib/activity-filters";
import {
  STATUS_LABELS,
  isLoadingStopped,
  sortEvents,
  type ActivityEvent,
  type ActivityStatus,
  lastEventText,
} from "@/lib/activities";
import { formatWitaDateTime } from "@/lib/wita";

const ALL = "all";

export function ActivityListPage({
  search,
  onSearchChange,
  canCreate,
}: {
  search: ActivitySearch;
  onSearchChange: (next: ActivitySearch) => void;
  canCreate: boolean;
}) {
  const { data: rows } = useSuspenseQuery(activitiesQuery());
  const { data: reference } = useSuspenseQuery(referenceQuery());
  const visible = filterActivities(rows, search);
  const filtered = Boolean(search.q || search.company || search.jetty || search.status);
  const set = (patch: Partial<Record<keyof ActivitySearch, string | undefined>>) => {
    const next = { ...search, ...patch } as Record<string, unknown>;
    for (const key of Object.keys(next))
      if (next[key] === undefined || next[key] === ALL || next[key] === "") delete next[key];
    onSearchChange(validateActivitySearch(next));
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Operasional"
        title="Aktivitas"
        description="Catatan operasional tiap tongkang, dari ARV sampai CSOF."
        action={
          canCreate ? (
            <Button asChild>
              <Link to="/activities/new">
                <Plus aria-hidden="true" /> <span className="hidden sm:inline">Aktivitas Baru</span>
                <span className="sm:hidden">Baru</span>
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_12rem_10rem_10rem_auto]">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label="Cari aktivitas"
            placeholder="Cari BG, TB, nomor sandar, kode referensi"
            className="pl-9"
            value={search.q ?? ""}
            onChange={(event) => set({ q: event.target.value })}
          />
        </div>
        <Select value={search.company ?? ALL} onValueChange={(value) => set({ company: value })}>
          <SelectTrigger aria-label="Filter Perusahaan">
            <SelectValue placeholder="Perusahaan" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua Perusahaan</SelectItem>
            {reference.companies.map((company) => (
              <SelectItem key={company.id} value={company.code}>
                {company.code}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={search.jetty ?? ALL} onValueChange={(value) => set({ jetty: value })}>
          <SelectTrigger aria-label="Filter Jetty">
            <SelectValue placeholder="Jetty" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua Jetty</SelectItem>
            {reference.jetties.map((jetty) => (
              <SelectItem key={jetty.id} value={String(jetty.number)}>
                Jetty {jetty.number}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={search.status ?? ALL} onValueChange={(value) => set({ status: value })}>
          <SelectTrigger aria-label="Filter status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua status</SelectItem>
            {(Object.keys(STATUS_LABELS) as ActivityStatus[]).map((status) => (
              <SelectItem key={status} value={status}>
                {STATUS_LABELS[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {filtered ? (
          <Button variant="ghost" onClick={() => onSearchChange({})}>
            <X aria-hidden="true" /> Reset
          </Button>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-lg border bg-card">
          <EmptyState
            icon={Ship}
            title={filtered ? "Tidak ada aktivitas yang cocok" : "Belum ada aktivitas"}
            {...(filtered
              ? { description: "Ubah pencarian atau filter." }
              : canCreate
                ? { description: "Buat aktivitas pertama dengan tombol Aktivitas Baru." }
                : {})}
          />
        </div>
      ) : (
        <>
          <div className="hidden rounded-lg border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nomor sandar</TableHead>
                  <TableHead>BG / TB</TableHead>
                  <TableHead>Perusahaan</TableHead>
                  <TableHead>Jetty</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Event terakhir</TableHead>
                  <TableHead>Data</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono">
                      <Link
                        to="/activities/$activityId"
                        params={{ activityId: row.id }}
                        className="font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {row.berthing_code ?? "Belum A/S"}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{row.bg_name}</div>
                      <div className="text-sm text-muted-foreground">
                        {row.tb_name ?? "TB belum diisi"}
                      </div>
                    </TableCell>
                    <TableCell>{row.buyer?.code ?? "—"}</TableCell>
                    <TableCell>{row.jetty ? `Jetty ${row.jetty.number}` : "—"}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ActivityStatusBadge status={row.status} />
                        <StoppedBadge events={row.events} />
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">{lastEventText(row.events)}</TableCell>
                    <TableCell>
                      <CompletenessBadge status={row.data_status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="md:hidden">
            <MobileCardList label="Daftar aktivitas">
              {visible.map((row) => (
                <MobileCard
                  key={row.id}
                  code={row.berthing_code ?? "Belum A/S"}
                  title={row.bg_name}
                  badge={<ActivityStatusBadge status={row.status} />}
                  fields={[
                    { label: "TB", value: row.tb_name ?? "—" },
                    { label: "Perusahaan", value: row.buyer?.code ?? "—" },
                    { label: "Jetty", value: row.jetty ? `Jetty ${row.jetty.number}` : "—" },
                    { label: "ARV", value: formatWitaDateTime(row.arrival_at) },
                    { label: "Terakhir", value: lastEventText(row.events) },
                  ]}
                  actions={
                    <>
                      <Button asChild size="sm" className="min-h-11 flex-1">
                        <Link to="/activities/$activityId" params={{ activityId: row.id }}>
                          Buka
                        </Link>
                      </Button>
                      <StoppedBadge events={row.events} />
                    </>
                  }
                />
              ))}
            </MobileCardList>
          </div>
        </>
      )}
    </div>
  );
}

function StoppedBadge({ events }: { events: ActivityRow["events"] }) {
  const typed = sortEvents(events) as unknown as ActivityEvent[];
  if (!isLoadingStopped(typed)) return null;
  return (
    <StatusBadge tone="attention">
      <PauseCircle className="mr-1 size-3" aria-hidden="true" /> Berhenti
    </StatusBadge>
  );
}
