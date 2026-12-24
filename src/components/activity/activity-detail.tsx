import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ActivityStatusBadge, CompletenessBadge } from "@/components/activity/activity-ui";
import {
  CargoDraftDialog,
  CorrectionDialog,
  EventDialog,
  RemarkDialog,
  TbDialog,
  TemperatureDialog,
} from "@/components/activity/activity-dialogs";
import { ReportPanel } from "@/components/activity/report-panel";
import { EmptyState } from "@/components/data-states";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AppRole } from "@/lib/account";
import {
  EVENT_LABELS,
  STATUS_LABELS,
  currentGunung,
  deriveLoadingPauses,
  formatDowntime,
  sortEvents,
  type ActivityEvent,
  type ActivityStatus,
  describeEvent,
} from "@/lib/activities";
import {
  activityDetailQuery,
  changeLogQuery,
  deleteEvent,
  deleteRemark,
  deleteTemperature,
  setStatus,
  type RemarkRow,
  type TemperatureRow,
} from "@/lib/activity-api";
import {
  canChangeStatus,
  canCorrectActivity,
  canCorrectRemarkOrTemperature,
  canEditActivity,
  canEditEvents,
  canReadChangeLog,
} from "@/lib/activity-permissions";
import { WITA_LABEL, formatWitaDateTime, formatWitaTime } from "@/lib/wita";

type Confirm = { title: string; description: string; run: () => Promise<unknown> } | null;

export function ActivityDetailPage({
  activityId,
  userId,
  roles,
}: {
  activityId: string;
  userId: string;
  roles: AppRole[];
}) {
  const { data: detail } = useSuspenseQuery(activityDetailQuery(activityId));
  const queryClient = useQueryClient();
  const [eventDialog, setEventDialog] = useState<{ event: ActivityEvent | null } | null>(null);
  const [correction, setCorrection] = useState(false);
  const [tbOpen, setTbOpen] = useState(false);
  const [cargoOpen, setCargoOpen] = useState(false);
  const [remarkDialog, setRemarkDialog] = useState<{ remark: RemarkRow | null } | null>(null);
  const [tempDialog, setTempDialog] = useState<{ temperature: TemperatureRow | null } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["activity", activityId] }),
      queryClient.invalidateQueries({ queryKey: ["activities"] }),
      queryClient.invalidateQueries({ queryKey: ["activity-log", activityId] }),
    ]);
  };
  const run = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await refresh();
      toast.success("Perubahan disimpan.");
      setConfirm(null);
    },
    onError: (error) => {
      toast.error(error.message);
      setConfirm(null);
    },
  });

  if (!detail) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <h1 className="font-display text-2xl font-semibold">Aktivitas tidak ditemukan</h1>
        <Button asChild className="mt-5">
          <Link to="/activities">Ke daftar aktivitas</Link>
        </Button>
      </div>
    );
  }

  const { activity, events, remarks, temperatures, jettyHistory } = detail;
  const owner = { userId, createdBy: activity.created_by };
  const editEvents = canEditEvents(roles, owner, activity.status);
  const editData = canEditActivity(roles, owner);
  const correctRemarks = canCorrectRemarkOrTemperature(roles);
  const sorted = sortEvents(events);
  const pauses = deriveLoadingPauses(events);
  const gunung = currentGunung(events);
  const nextStatuses = (["COMPLETED", "CANCELLED", "ACTIVE"] as ActivityStatus[]).filter((to) =>
    canChangeStatus(roles, activity.status, to),
  );

  const askStatus = (to: ActivityStatus) =>
    setConfirm({
      title:
        to === "ACTIVE"
          ? "Buka kembali aktivitas?"
          : to === "COMPLETED"
            ? "Tandai aktivitas selesai?"
            : "Batalkan aktivitas?",
      description:
        to === "CANCELLED"
          ? "Nomor sandar yang sudah diberikan tidak akan dipakai ulang."
          : `Status akan menjadi “${STATUS_LABELS[to]}”. Perubahan tercatat di riwayat.`,
      run: () => setStatus(activityId, to),
    });

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-24 md:pb-0">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/activities">
          <ArrowLeft aria-hidden="true" /> Aktivitas
        </Link>
      </Button>
      <PageHeader
        eyebrow={activity.berthing_code ?? "Belum A/S — nomor sandar diberikan saat A/S"}
        title={activity.bg_name}
        description={`${activity.buyer?.name ?? ""} · ${activity.jetty ? `Jetty ${activity.jetty.number}` : "Jetty belum ada"} · TB ${activity.tb_name ?? "belum diisi"}`}
        action={
          editEvents ? (
            <Button
              className="hidden md:inline-flex"
              onClick={() => setEventDialog({ event: null })}
            >
              <Plus aria-hidden="true" /> Tambah Event
            </Button>
          ) : null
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <ActivityStatusBadge status={activity.status} />
        <CompletenessBadge status={activity.data_status} />
        {pauses.some((p) => p.status === "ONGOING") ? (
          <StatusBadge tone="attention">Loading berhenti</StatusBadge>
        ) : null}
        {gunung ? <StatusBadge tone="active">Gunung ke {gunung}</StatusBadge> : null}
        <span className="font-mono text-xs text-muted-foreground">{activity.reference_code}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {nextStatuses.map((to) => (
          <Button
            key={to}
            variant={to === "CANCELLED" ? "outline" : "default"}
            className="min-h-11"
            onClick={() => askStatus(to)}
          >
            {to === "ACTIVE" ? "Buka kembali" : to === "COMPLETED" ? "Tandai selesai" : "Batalkan"}
          </Button>
        ))}
        {canCorrectActivity(roles) ? (
          <Button variant="outline" className="min-h-11" onClick={() => setCorrection(true)}>
            <Pencil aria-hidden="true" /> Koreksi BG / ARV
          </Button>
        ) : null}
        {editData && !activity.tb_name ? (
          <Button variant="outline" className="min-h-11" onClick={() => setTbOpen(true)}>
            Isi TB
          </Button>
        ) : null}
      </div>

      <Tabs defaultValue="timeline">
        <TabsList className="h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="timeline">Linimasa</TabsTrigger>
          <TabsTrigger value="cargo">Muatan &amp; Draft</TabsTrigger>
          <TabsTrigger value="remarks">Remark &amp; Suhu</TabsTrigger>
          <TabsTrigger value="report">Laporan</TabsTrigger>
          <TabsTrigger value="history">Riwayat</TabsTrigger>
        </TabsList>

        <TabsContent value="timeline" className="space-y-4">
          <p className="text-sm text-muted-foreground">Semua waktu dalam {WITA_LABEL}.</p>
          {sorted.length === 0 ? (
            <div className="rounded-lg border bg-card">
              <EmptyState title="Belum ada event" />
            </div>
          ) : (
            <ol className="space-y-2" aria-label="Linimasa event">
              {sorted.map((event) => {
                const pause = pauses.find((p) => p.stopId === event.id);
                const protectedEvent = event.event_type === "ARV" || event.event_type === "AS";
                return (
                  <li key={event.id} className="rounded-lg border bg-card px-4 py-3">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-sm text-muted-foreground">
                          {formatWitaDateTime(event.occurred_at)}
                          {event.source_occurred_at &&
                          Date.parse(event.source_occurred_at) !== Date.parse(event.occurred_at) ? (
                            <span className="ml-2 font-sans text-xs">
                              (dilaporkan {formatWitaTime(event.source_occurred_at)})
                            </span>
                          ) : null}
                        </p>
                        <p className="font-medium">
                          {event.event_type === "HCI_IDS" ? "HCI & IDS" : describeEvent(event)}
                        </p>
                        {event.source === "AUTO" ? (
                          <p className="text-xs text-muted-foreground">
                            {event.source_occurred_at
                              ? "Dihitung otomatis dari A/S, sesuai laporan pesan"
                              : "Dihitung otomatis dari A/S"}
                          </p>
                        ) : null}
                        {event.source === "AI" ? (
                          <p className="text-xs text-muted-foreground">Dari pesan masuk</p>
                        ) : null}
                        {event.source_text ? (
                          <p className="text-sm text-muted-foreground">{event.source_text}</p>
                        ) : null}
                        {pause ? (
                          <p className="mt-1 text-sm">
                            {pause.status === "ONGOING"
                              ? "Belum dilanjutkan"
                              : `Dilanjutkan ${formatWitaDateTime(pause.resumeAt ?? "")} · henti ${formatDowntime(pause.downtimeMinutes ?? 0)}`}
                          </p>
                        ) : null}
                      </div>
                      {editEvents && event.event_type !== "ARV" ? (
                        <div className="flex shrink-0 gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-11"
                            aria-label={`Ubah ${EVENT_LABELS[event.event_type]}`}
                            onClick={() => setEventDialog({ event })}
                          >
                            <Pencil aria-hidden="true" />
                          </Button>
                          {!protectedEvent ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-11"
                              aria-label={`Hapus ${EVENT_LABELS[event.event_type]}`}
                              onClick={() =>
                                setConfirm({
                                  title: "Hapus event?",
                                  description: `${EVENT_LABELS[event.event_type]} · ${formatWitaDateTime(event.occurred_at)}. Perubahan tercatat di riwayat.`,
                                  run: () => deleteEvent(event.id),
                                })
                              }
                            >
                              <Trash2 aria-hidden="true" />
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </TabsContent>

        <TabsContent value="cargo" className="space-y-4">
          <div className="rounded-lg border bg-card p-4">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
              <dt className="text-muted-foreground">COB</dt>
              <dd className="font-mono">{detail.cob ? `${detail.cob} MT` : "—"}</dd>
              <dt className="text-muted-foreground">Draft FWD</dt>
              <dd className="font-mono">{detail.draft?.fwd || "—"}</dd>
              <dt className="text-muted-foreground">Draft MD</dt>
              <dd className="font-mono">{detail.draft?.md || "—"}</dd>
              <dt className="text-muted-foreground">Draft AFT</dt>
              <dd className="font-mono">{detail.draft?.aft || "—"}</dd>
            </dl>
          </div>
          {editData ? (
            <Button className="min-h-11" onClick={() => setCargoOpen(true)}>
              Ubah muatan &amp; draft
            </Button>
          ) : null}
        </TabsContent>

        <TabsContent value="remarks" className="space-y-6">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold">Remark</h2>
              {editData ? (
                <Button
                  size="sm"
                  className="min-h-11"
                  onClick={() => setRemarkDialog({ remark: null })}
                >
                  <Plus aria-hidden="true" /> Tambah
                </Button>
              ) : null}
            </div>
            {remarks.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada remark.</p>
            ) : (
              <ul className="space-y-2">
                {remarks.map((remark) => (
                  <li
                    key={remark.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border bg-card px-4 py-2"
                  >
                    <div className="min-w-0 break-words text-sm">
                      <span className="font-mono text-muted-foreground">
                        {remark.occurred_at ? formatWitaDateTime(remark.occurred_at) : "—"}
                      </span>{" "}
                      {remark.line_text}
                    </div>
                    {correctRemarks ? (
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-11"
                          aria-label="Koreksi remark"
                          onClick={() => setRemarkDialog({ remark })}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-11"
                          aria-label="Hapus remark"
                          onClick={() =>
                            setConfirm({
                              title: "Hapus remark?",
                              description: remark.line_text,
                              run: () => deleteRemark(remark.id),
                            })
                          }
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold">Suhu</h2>
              {editData ? (
                <Button
                  size="sm"
                  className="min-h-11"
                  onClick={() => setTempDialog({ temperature: null })}
                >
                  <Plus aria-hidden="true" /> Tambah
                </Button>
              ) : null}
            </div>
            {temperatures.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada data suhu.</p>
            ) : (
              <ul className="space-y-2">
                {temperatures.map((temperature) => (
                  <li
                    key={temperature.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border bg-card px-4 py-2"
                  >
                    <div className="text-sm">
                      <span className="font-medium">{temperature.label}</span> :{" "}
                      <span className="font-mono">{temperature.value_raw}</span>
                    </div>
                    {correctRemarks ? (
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-11"
                          aria-label="Koreksi suhu"
                          onClick={() => setTempDialog({ temperature })}
                        >
                          <Pencil aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-11"
                          aria-label="Hapus suhu"
                          onClick={() =>
                            setConfirm({
                              title: "Hapus data suhu?",
                              description: `${temperature.label} : ${temperature.value_raw}`,
                              run: () => deleteTemperature(temperature.id),
                            })
                          }
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {!correctRemarks && editData ? (
            <p className="text-sm text-muted-foreground">
              Koreksi remark dan suhu dilakukan oleh Administrator atau Coordinator.
            </p>
          ) : null}
        </TabsContent>

        <TabsContent value="report">
          <ReportPanel detail={detail} />
        </TabsContent>

        <TabsContent value="history" className="space-y-6">
          <section className="space-y-2">
            <h2 className="font-display text-lg font-semibold">Riwayat Jetty</h2>
            <ul className="space-y-1 text-sm">
              {jettyHistory.map((row) => (
                <li key={row.id} className="rounded-lg border bg-card px-4 py-2">
                  <span className="font-mono text-muted-foreground">
                    {formatWitaDateTime(row.moved_at)}
                  </span>{" "}
                  · Jetty {row.jetty?.number ?? "?"}
                </li>
              ))}
              {jettyHistory.length === 0 ? (
                <li className="text-muted-foreground">Belum ada riwayat.</li>
              ) : null}
            </ul>
          </section>
          {canReadChangeLog(roles) ? <ChangeLog activityId={activityId} /> : null}
        </TabsContent>
      </Tabs>

      {editEvents ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background/95 p-3 backdrop-blur md:hidden">
          <Button className="min-h-12 w-full" onClick={() => setEventDialog({ event: null })}>
            <Plus aria-hidden="true" /> Tambah Event
          </Button>
        </div>
      ) : null}

      <EventDialog
        open={eventDialog !== null}
        onOpenChange={(open) => !open && setEventDialog(null)}
        activityId={activityId}
        events={events}
        event={eventDialog?.event ?? null}
      />
      <CorrectionDialog
        open={correction}
        onOpenChange={setCorrection}
        activityId={activityId}
        bgName={activity.bg_name}
        arrivalAt={activity.arrival_at}
      />
      <TbDialog open={tbOpen} onOpenChange={setTbOpen} activityId={activityId} />
      <CargoDraftDialog
        open={cargoOpen}
        onOpenChange={setCargoOpen}
        activityId={activityId}
        cob={detail.cob}
        draft={detail.draft}
      />
      <RemarkDialog
        open={remarkDialog !== null}
        onOpenChange={(open) => !open && setRemarkDialog(null)}
        activityId={activityId}
        userId={userId}
        remark={remarkDialog?.remark ?? null}
      />
      <TemperatureDialog
        open={tempDialog !== null}
        onOpenChange={(open) => !open && setTempDialog(null)}
        activityId={activityId}
        temperature={tempDialog?.temperature ?? null}
      />

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (confirm) run.mutate(confirm.run);
              }}
            >
              Lanjutkan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ChangeLog({ activityId }: { activityId: string }) {
  const { data: rows } = useSuspenseQuery(changeLogQuery(activityId));
  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-semibold">Riwayat perubahan</h2>
      <p className="text-sm text-muted-foreground">
        Hanya terlihat oleh Administrator dan Coordinator.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada perubahan tercatat.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {rows.map((row) => (
            <li key={row.id} className="rounded-lg border bg-card px-4 py-2">
              <span className="font-mono text-muted-foreground">
                {formatWitaDateTime(row.created_at)}
              </span>{" "}
              · {row.action} · {row.table_name}
              {typeof row.new_data?.["reason"] === "string" ? (
                <span className="block text-muted-foreground">
                  Alasan: {String(row.new_data["reason"])}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
