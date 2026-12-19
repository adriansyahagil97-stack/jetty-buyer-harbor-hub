import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EVENT_LABELS, type EventType } from "@/lib/activities";
import type { ActivityRow, CompanyOption, JettyOption } from "@/lib/activity-api";
import { eventTypeLabel, itemSummary } from "@/lib/intake/display";
import { resolveReview, type ReviewDecision, type ReviewRow } from "@/lib/intake/intake-api";

const DECIDABLE_TYPES = Object.keys(EVENT_LABELS).filter(
  (type) => type !== "CAST_OFF",
) as EventType[];

const TITLES: Record<ReviewDecision, string> = {
  APPROVE: "Setujui dan catat",
  EDIT: "Ubah lalu catat",
  REJECT: "Tolak",
};

const DESCRIPTIONS: Record<ReviewDecision, string> = {
  APPROVE:
    "Kejadian dicatat persis seperti terbaca, lewat aturan JETTYFLOW yang sama. Kalau aturan menolak, tidak ada yang berubah.",
  EDIT: "Perbaiki nilai yang salah atau kurang, lalu catat. Pesan asli tetap menjadi bukti. Alasan perubahan wajib diisi.",
  REJECT: "Tidak ada data yang dicatat atau diubah. Alasan penolakan wajib diisi.",
};

function activityLabel(activity: ActivityRow): string {
  const jetty = activity.jetty ? `Jetty ${activity.jetty.number}` : "jetty ?";
  const status = activity.status === "ACTIVE" ? "aktif" : activity.status.toLowerCase();
  return `${activity.bg_name} · ${jetty} · ${activity.berthing_code ?? "belum sandar"} · ${status}`;
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function ReviewDecisionDialog({
  review,
  decision,
  activities,
  companies,
  jetties,
  suggestedActivity,
  onClose,
}: {
  review: ReviewRow;
  decision: ReviewDecision;
  activities: readonly ActivityRow[];
  companies: readonly CompanyOption[];
  jetties: readonly JettyOption[];
  suggestedActivity: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const read = review.proposed_item ?? {};
  const [type, setType] = useState<string>(
    read.event_type && read.event_type !== "UNKNOWN" ? read.event_type : "",
  );
  const [date, setDate] = useState(read.date ?? "");
  const [time, setTime] = useState(read.time ?? "");
  const [reason, setReason] = useState(read.reason ?? "");
  const [gunung, setGunung] = useState(read.gunung ? String(read.gunung) : "");
  const [activityId, setActivityId] = useState(suggestedActivity ?? "");
  const [bg, setBg] = useState(read.bg ?? "");
  const [tb, setTb] = useState(read.tb ?? "");
  const [buyerId, setBuyerId] = useState(
    companies.find((c) => c.code.toUpperCase() === (read.buyer ?? "").toUpperCase())?.id ?? "",
  );
  const [jettyId, setJettyId] = useState(
    jetties.find((j) => String(j.number) === (read.jetty ?? "").replace(/\D/g, ""))?.id ?? "",
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const editing = decision === "EDIT";
  const isArrival = (editing ? type : read.event_type) === "ARV";
  const needsActivity = decision !== "REJECT" && !isArrival;
  // Closed activities are listed only when the database proposed them; active ones always.
  const options = activities.filter(
    (a) =>
      a.status === "ACTIVE" || review.candidate_activity_ids.includes(a.id) || a.id === activityId,
  );

  const decide = useMutation({
    mutationFn: resolveReview,
    onSuccess: async (result) => {
      await Promise.all(
        [["review"], ["activities"], ["activity"], ["intake"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      toast.success(result.status === "REJECTED" ? "Item ditolak." : "Kejadian dicatat.");
      onClose();
    },
    onError: (err) => setError(err.message),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    let item: Record<string, unknown> | null = null;
    if (editing) {
      item = {
        event_type: type,
        date: date || null,
        time: time || null,
        reason: type === "STOP_LOADING" ? reason.trim() || null : null,
        gunung: type === "CONTINUE_LOADING" && gunung ? Number(gunung) : null,
      };
      if (type === "ARV")
        item = {
          ...item,
          bg: bg.trim(),
          tb: tb.trim() || null,
          buyer_id: buyerId,
          jetty_id: jettyId,
        };
    }
    decide.mutate({
      taskId: review.id,
      decision,
      note: note.trim() || null,
      activityId: needsActivity ? activityId || null : null,
      item,
    });
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{TITLES[decision]}</DialogTitle>
            <DialogDescription>{DESCRIPTIONS[decision]}</DialogDescription>
          </DialogHeader>

          <div className="rounded-md bg-muted p-3 text-sm">
            <p className="font-medium">{eventTypeLabel(read.event_type)}</p>
            <p className="text-muted-foreground">{itemSummary(read)}</p>
            {read.evidence ? <p className="mt-1 font-mono text-xs">“{read.evidence}”</p> : null}
          </div>

          {editing ? (
            <>
              <Field id="rv-type" label="Jenis kejadian">
                <Select value={type} onValueChange={setType}>
                  <SelectTrigger id="rv-type">
                    <SelectValue placeholder="Pilih" />
                  </SelectTrigger>
                  <SelectContent>
                    {DECIDABLE_TYPES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {EVENT_LABELS[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field id="rv-date" label="Tanggal (WITA)">
                  <Input
                    id="rv-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </Field>
                <Field id="rv-time" label="Jam (WITA)">
                  <Input
                    id="rv-time"
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                  />
                </Field>
              </div>
              {type === "STOP_LOADING" ? (
                <Field id="rv-reason" label="Alasan berhenti">
                  <Input
                    id="rv-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Field>
              ) : null}
              {type === "CONTINUE_LOADING" ? (
                <Field id="rv-gunung" label="Gunung ke">
                  <Input
                    id="rv-gunung"
                    inputMode="numeric"
                    value={gunung}
                    onChange={(e) => setGunung(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  />
                </Field>
              ) : null}
              {type === "ARV" ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Field id="rv-bg" label="BG">
                      <Input id="rv-bg" value={bg} onChange={(e) => setBg(e.target.value)} />
                    </Field>
                    <Field id="rv-tb" label="TB">
                      <Input id="rv-tb" value={tb} onChange={(e) => setTb(e.target.value)} />
                    </Field>
                  </div>
                  <Field id="rv-buyer" label="Perusahaan">
                    <Select value={buyerId} onValueChange={setBuyerId}>
                      <SelectTrigger id="rv-buyer">
                        <SelectValue placeholder="Pilih perusahaan" />
                      </SelectTrigger>
                      <SelectContent>
                        {companies.map((company) => (
                          <SelectItem key={company.id} value={company.id}>
                            {company.code} — {company.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field id="rv-jetty" label="Jetty">
                    <Select value={jettyId} onValueChange={setJettyId}>
                      <SelectTrigger id="rv-jetty">
                        <SelectValue placeholder="Pilih jetty" />
                      </SelectTrigger>
                      <SelectContent>
                        {jetties.map((jetty) => (
                          <SelectItem key={jetty.id} value={jetty.id}>
                            {jetty.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </>
              ) : null}
            </>
          ) : null}

          {needsActivity ? (
            <Field id="rv-activity" label="Aktivitas tongkang">
              <Select value={activityId} onValueChange={setActivityId}>
                <SelectTrigger id="rv-activity">
                  <SelectValue placeholder="Pilih aktivitas" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((activity) => (
                    <SelectItem key={activity.id} value={activity.id}>
                      {activityLabel(activity)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}

          <Field
            id="rv-note"
            label={decision === "APPROVE" ? "Catatan (opsional)" : "Alasan (wajib)"}
          >
            <Textarea
              id="rv-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Batal
            </Button>
            <Button
              type="submit"
              variant={decision === "REJECT" ? "destructive" : "default"}
              disabled={decide.isPending}
            >
              {decide.isPending ? "Menyimpan…" : TITLES[decision]}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
