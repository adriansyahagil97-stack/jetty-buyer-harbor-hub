import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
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
import type { ActivityRow } from "@/lib/activity-api";
import { eventTypeLabel, itemSummary, suggestedActivityId } from "@/lib/intake/display";
import {
  resolveMessageReview,
  type MessageReviewGroup,
  type ReviewDecision,
} from "@/lib/intake/intake-api";
import {
  buildMessageDecisions,
  initialChoice,
  isArrival,
  needsActivityChoice,
  type LineChoice,
} from "@/lib/intake/message-review";
import { reasonLabel } from "@/lib/intake/types";
import { formatWitaDateTime } from "@/lib/wita";

// Event types a reading can be changed to here; a held arrival can only be approved or rejected (its
// company, jetty and barge are corrected through Tolak and the activity form).
const EDITABLE_TYPES = Object.keys(EVENT_LABELS).filter(
  (type) => type !== "CAST_OFF" && type !== "ARV",
) as EventType[];

const DECISION_BUTTONS: { value: ReviewDecision; label: string }[] = [
  { value: "APPROVE", label: "Setujui" },
  { value: "EDIT", label: "Ubah" },
  { value: "REJECT", label: "Tolak" },
];

// One WhatsApp message held as a whole (migration 0015, rule BR-T-15): every reading gets a decision, then
// one save records all approved readings together, or nothing if one of them is refused by the rules.
export function MessageReviewCard({
  group,
  activities,
  canDecide,
}: {
  group: MessageReviewGroup;
  activities: readonly ActivityRow[];
  canDecide: boolean;
}) {
  const queryClient = useQueryClient();
  const first = group.tasks[0];
  const [choices, setChoices] = useState<Record<string, LineChoice>>(() =>
    Object.fromEntries(group.tasks.map((task) => [task.id, initialChoice(task)])),
  );
  const [activityId, setActivityId] = useState(() => {
    const needing = group.tasks.find((t) => !isArrival(t) && !t.activity_id);
    return needing ? (suggestedActivityId(needing, activities) ?? "") : "";
  });
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const setChoice = (id: string, patch: Partial<LineChoice>) =>
    setChoices((current) => ({ ...current, [id]: { ...current[id]!, ...patch } }));

  const allDecided = group.tasks.every((task) => choices[task.id]?.decision);
  const needsNote = group.tasks.some((task) => {
    const d = choices[task.id]?.decision;
    return d === "EDIT" || d === "REJECT";
  });
  const showActivity = needsActivityChoice(group.tasks, choices);

  const decide = useMutation({
    mutationFn: resolveMessageReview,
    onSuccess: async () => {
      await Promise.all(
        [["review"], ["activities"], ["activity"], ["intake"]].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      toast.success("Keputusan pesan disimpan.");
    },
    onError: (err) => setError(err.message),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!allDecided) {
      setError("Tentukan keputusan untuk setiap baris pesan.");
      return;
    }
    decide.mutate({
      messageId: group.messageId,
      decisions: buildMessageDecisions(
        group.tasks,
        choices,
        showActivity ? activityId || null : null,
      ),
      note: note.trim() || null,
    });
  };

  const options = activities.filter(
    (a) =>
      a.status === "ACTIVE" ||
      group.tasks.some((t) => t.candidate_activity_ids.includes(a.id)) ||
      a.id === activityId,
  );

  return (
    <li className="space-y-3 rounded-lg border border-signal bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone="attention">Pesan utuh</StatusBadge>
        {first?.message?.is_test ? <StatusBadge tone="inactive">UJI</StatusBadge> : null}
        <span className="font-medium">{group.tasks.length} baris kejadian</span>
        {first ? (
          <span className="font-mono text-xs text-muted-foreground">
            masuk {formatWitaDateTime(first.created_at)}
          </span>
        ) : null}
      </div>
      <p className="text-sm">
        Urutan waktu di pesan ini bertentangan setelah pembulatan, jadi <b>tidak ada</b> yang
        dicatat. Putuskan setiap baris, lalu simpan sekali. Baris yang disetujui dicatat
        bersama-sama; kalau satu saja ditolak aturan, tidak ada yang dicatat.
      </p>
      {first?.message ? (
        <details open>
          <summary className="cursor-pointer text-sm text-muted-foreground">Pesan asli</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-muted p-3 font-mono text-xs">
            {first.message.raw_text}
          </pre>
        </details>
      ) : null}

      <form onSubmit={submit} className="space-y-3">
        <ol className="space-y-3">
          {group.tasks.map((task) => {
            const read = task.proposed_item ?? {};
            const choice = choices[task.id]!;
            return (
              <li key={task.id} className="space-y-2 rounded-md border p-3">
                <p className="text-sm font-medium">
                  Baris {(task.item_index ?? 0) + 1}: {eventTypeLabel(read.event_type)}
                </p>
                <p className="text-sm">Terbaca: {itemSummary(read)}</p>
                <ul className="list-disc pl-5 text-sm text-muted-foreground">
                  {task.reasons.map((reason, index) => (
                    <li key={`${reason.code}-${index}`}>{reasonLabel(reason)}</li>
                  ))}
                </ul>
                {canDecide ? (
                  <div
                    className="grid grid-cols-3 gap-2"
                    role="group"
                    aria-label={`Keputusan baris ${(task.item_index ?? 0) + 1}`}
                  >
                    {DECISION_BUTTONS.filter((b) => !(b.value === "EDIT" && isArrival(task))).map(
                      (b) => (
                        <Button
                          key={b.value}
                          type="button"
                          size="sm"
                          variant={choice.decision === b.value ? "default" : "outline"}
                          aria-pressed={choice.decision === b.value}
                          onClick={() => setChoice(task.id, { decision: b.value })}
                        >
                          {b.label}
                        </Button>
                      ),
                    )}
                  </div>
                ) : null}
                {choice.decision === "EDIT" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2 space-y-1">
                      <Label htmlFor={`${task.id}-type`}>Jenis kejadian</Label>
                      <Select
                        value={choice.type}
                        onValueChange={(value) => setChoice(task.id, { type: value })}
                      >
                        <SelectTrigger id={`${task.id}-type`}>
                          <SelectValue placeholder="Pilih" />
                        </SelectTrigger>
                        <SelectContent>
                          {EDITABLE_TYPES.map((value) => (
                            <SelectItem key={value} value={value}>
                              {EVENT_LABELS[value]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${task.id}-date`}>Tanggal (WITA)</Label>
                      <Input
                        id={`${task.id}-date`}
                        type="date"
                        value={choice.date}
                        onChange={(e) => setChoice(task.id, { date: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor={`${task.id}-time`}>Jam (WITA)</Label>
                      <Input
                        id={`${task.id}-time`}
                        type="time"
                        value={choice.time}
                        onChange={(e) => setChoice(task.id, { time: e.target.value })}
                      />
                    </div>
                    {choice.type === "STOP_LOADING" ? (
                      <div className="col-span-2 space-y-1">
                        <Label htmlFor={`${task.id}-reason`}>Alasan berhenti</Label>
                        <Input
                          id={`${task.id}-reason`}
                          value={choice.reason}
                          onChange={(e) => setChoice(task.id, { reason: e.target.value })}
                        />
                      </div>
                    ) : null}
                    {choice.type === "CONTINUE_LOADING" ? (
                      <div className="col-span-2 space-y-1">
                        <Label htmlFor={`${task.id}-gunung`}>Gunung ke</Label>
                        <Input
                          id={`${task.id}-gunung`}
                          inputMode="numeric"
                          value={choice.gunung}
                          onChange={(e) =>
                            setChoice(task.id, {
                              gunung: e.target.value.replace(/\D/g, "").slice(0, 2),
                            })
                          }
                        />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>

        {canDecide ? (
          <>
            {showActivity ? (
              <div className="space-y-1">
                <Label htmlFor={`${group.group}-activity`}>Aktivitas tongkang</Label>
                <Select value={activityId} onValueChange={setActivityId}>
                  <SelectTrigger id={`${group.group}-activity`}>
                    <SelectValue placeholder="Pilih aktivitas" />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((activity) => (
                      <SelectItem key={activity.id} value={activity.id}>
                        {activity.bg_name} · {activity.berthing_code ?? "belum sandar"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor={`${group.group}-note`}>
                {needsNote ? "Alasan (wajib)" : "Catatan (opsional)"}
              </Label>
              <Textarea
                id={`${group.group}-note`}
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={decide.isPending}>
              {decide.isPending ? "Menyimpan…" : "Simpan keputusan pesan"}
            </Button>
          </>
        ) : null}
      </form>
    </li>
  );
}
