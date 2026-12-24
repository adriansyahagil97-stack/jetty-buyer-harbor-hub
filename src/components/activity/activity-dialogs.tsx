import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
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
import {
  addEvent,
  addRemark,
  addTemperature,
  correctActivity,
  fillTb,
  saveCargo,
  saveDraft,
  updateEvent,
  updateRemark,
  updateTemperature,
  type RemarkRow,
  type TemperatureRow,
} from "@/lib/activity-api";
import {
  ADDABLE_EVENT_TYPES,
  EVENT_LABELS,
  SINGLE_EVENT_TYPES,
  autoTimes,
  eventWarnings,
  eventBlockers,
  asCorrectionPreview,
  roundEventTime,
  roundingNote,
  findEvent,
  normalizeEventType,
  parseEventForm,
  type ActivityEvent,
  type EventFormErrors,
  type EventType,
} from "@/lib/activities";
import { WITA_LABEL, formatWitaTime, parseWitaInput, toWitaInputValue } from "@/lib/wita";

function useRefresh(activityId: string) {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["activity", activityId] }),
      queryClient.invalidateQueries({ queryKey: ["activities"] }),
      queryClient.invalidateQueries({ queryKey: ["activity-log", activityId] }),
    ]);
  };
}

function Row({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Shell({
  open,
  onOpenChange,
  title,
  description,
  onSubmit,
  pending,
  submitLabel,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  onSubmit: (event: FormEvent) => void;
  pending: boolean;
  submitLabel: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription>{description}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">{title}</DialogDescription>
          )}
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          {children}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => onOpenChange(false)}
            >
              Batal
            </Button>
            <Button type="submit" className="min-h-11" disabled={pending}>
              {pending ? "Menyimpan…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- add / edit an event ----------
export function EventDialog({
  open,
  onOpenChange,
  activityId,
  events,
  event,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityId: string;
  events: readonly ActivityEvent[];
  event: ActivityEvent | null;
}) {
  const refresh = useRefresh(activityId);
  const editing = event !== null;
  const available = ADDABLE_EVENT_TYPES.filter(
    (type) => !(SINGLE_EVENT_TYPES.includes(type) && findEvent(events, type)),
  );
  const [type, setType] = useState<EventType>("STOP_LOADING");
  const [occurredAt, setOccurredAt] = useState("");
  const [reason, setReason] = useState("");
  const [gunung, setGunung] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<EventFormErrors>({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (event) {
      setType(normalizeEventType(event.event_type));
      setOccurredAt(toWitaInputValue(event.occurred_at));
      setReason(event.reason ?? "");
      setGunung(event.gunung === null ? "" : String(event.gunung));
      setNote(event.source_text ?? "");
    } else {
      setType(
        findEvent(events, "AS")
          ? available.includes("STOP_LOADING")
            ? "STOP_LOADING"
            : (available[0] ?? "COMP")
          : "AS",
      );
      setOccurredAt(toWitaInputValue(new Date()));
      setReason("");
      setGunung("");
      setNote("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event]);

  const save = useMutation({
    mutationFn: async () => {
      const result = parseEventForm({ type, occurredAt, reason, gunung, sourceText: note });
      if (!result.ok) {
        setErrors(result.errors);
        throw new Error("");
      }
      setErrors({});
      // The database refuses these anyway (migration 0013); say why before sending.
      const blocked = eventBlockers(events, {
        type,
        occurredAt: result.values.occurredAt,
        ...(event ? { ignoreId: event.id } : {}),
      });
      if (blocked.length > 0) throw new Error(blocked[0]);
      if (event) await updateEvent(event.id, result.values);
      else await addEvent(activityId, result.values);
    },
    onSuccess: async () => {
      await refresh();
      toast.success(editing ? "Event diperbarui." : "Event ditambahkan.");
      onOpenChange(false);
    },
    onError: (error) => {
      if (error.message) toast.error(error.message);
    },
  });

  const iso = parseWitaInput(occurredAt);
  const warnings = iso
    ? eventWarnings(events, { type, occurredAt: iso, ...(event ? { ignoreId: event.id } : {}) })
    : [];
  const blockers = iso
    ? eventBlockers(events, { type, occurredAt: iso, ...(event ? { ignoreId: event.id } : {}) })
    : [];
  const preview = type === "AS" && iso && !editing ? autoTimes(roundEventTime("AS", iso)) : null;
  // The time that will be recorded (migration 0013): only shown when the typed time is not on a 5-minute step,
  // and not for an unchanged time of an existing event (that one stays as stored).
  const rounding =
    iso && !(event && Date.parse(event.occurred_at) === Date.parse(iso))
      ? roundingNote(type, iso)
      : null;
  const recalculated =
    type === "AS" && iso && event && blockers.length === 0
      ? asCorrectionPreview(events, event.id, iso)
      : [];

  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? `Ubah event: ${EVENT_LABELS[type]}` : "Tambah event"}
      description={`Waktu memakai ${WITA_LABEL}.`}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      pending={save.isPending}
      submitLabel="Simpan"
    >
      {!editing ? (
        <Row id="ev-type" label="Jenis event" error={errors.type}>
          <Select value={type} onValueChange={(value) => setType(value as EventType)}>
            <SelectTrigger id="ev-type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {available.map((item) => (
                <SelectItem key={item} value={item}>
                  {EVENT_LABELS[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
      ) : null}
      <Row id="ev-time" label={`Waktu — ${WITA_LABEL}`} error={errors.occurredAt}>
        <Input
          id="ev-time"
          type="datetime-local"
          value={occurredAt}
          onChange={(e) => setOccurredAt(e.target.value)}
        />
      </Row>
      {rounding ? <p className="text-sm text-muted-foreground">{rounding}</p> : null}
      {preview ? (
        <p className="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">
          Otomatis dicatat: {formatWitaTime(preview.hciIds)} HCI &amp; IDS dan{" "}
          {formatWitaTime(preview.comm)} Commenced Loading. Nomor sandar diberikan jika A/S ini yang
          pertama.
        </p>
      ) : null}
      {recalculated.length > 0 ? (
        <p className="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">
          Dihitung ulang otomatis dari A/S baru:{" "}
          {recalculated
            .map((item) => `${formatWitaTime(item.at)} ${EVENT_LABELS[item.type]}`)
            .join(" dan ")}
          .
        </p>
      ) : null}
      {blockers.length > 0 ? (
        <ul
          role="alert"
          className="space-y-1 rounded-md border border-destructive bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {blockers.map((blocker) => (
            <li key={blocker}>✕ {blocker}</li>
          ))}
        </ul>
      ) : null}
      {type === "STOP_LOADING" ? (
        <Row
          id="ev-reason"
          label="Alasan berhenti / shifting"
          error={errors.reason}
          hint="Contoh: Barge Shifting, Heavy Rain, Crew Overshift."
        >
          <Input
            id="ev-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            autoComplete="off"
          />
        </Row>
      ) : null}
      {type === "CONTINUE_LOADING" ? (
        <Row
          id="ev-gunung"
          label="Gunung ke"
          error={errors.gunung}
          hint="Sesuai kondisi lapangan dan Master Loading."
        >
          <Input
            id="ev-gunung"
            inputMode="numeric"
            value={gunung}
            onChange={(e) => setGunung(e.target.value)}
          />
        </Row>
      ) : null}
      <Row id="ev-note" label="Catatan sumber (opsional)">
        <Input
          id="ev-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          autoComplete="off"
        />
      </Row>
      {warnings.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-signal bg-signal/30 px-3 py-2 text-sm text-signal-foreground">
          {warnings.map((warning) => (
            <li key={warning}>⚠ {warning} Tetap dapat disimpan.</li>
          ))}
        </ul>
      ) : null}
    </Shell>
  );
}

// ---------- BG / ARV correction (Administrator, Coordinator) ----------
export function CorrectionDialog({
  open,
  onOpenChange,
  activityId,
  bgName,
  arrivalAt,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityId: string;
  bgName: string;
  arrivalAt: string;
}) {
  const refresh = useRefresh(activityId);
  const [bg, setBg] = useState(bgName);
  const [arv, setArv] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setBg(bgName);
      setArv(toWitaInputValue(arrivalAt));
      setReason("");
      setError({});
    }
  }, [open, bgName, arrivalAt]);

  const save = useMutation({
    mutationFn: async () => {
      const iso = parseWitaInput(arv);
      const next: Record<string, string> = {};
      if (bg.trim() === "") next["bg"] = "Nama BG wajib diisi.";
      if (!iso) next["arv"] = "Waktu ARV wajib diisi dengan benar.";
      if (reason.trim() === "") next["reason"] = "Alasan koreksi wajib diisi.";
      setError(next);
      if (Object.keys(next).length > 0 || !iso) throw new Error("");
      await correctActivity(activityId, bg.trim().replace(/\s+/g, " "), iso, reason.trim());
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Koreksi disimpan dan tercatat di riwayat perubahan.");
      onOpenChange(false);
    },
    onError: (e) => {
      if (e.message) toast.error(e.message);
    },
  });

  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title="Koreksi BG / ARV"
      description="Nama BG dan waktu ARV diubah bersama dengan event ARV. Perubahan tercatat di riwayat."
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      pending={save.isPending}
      submitLabel="Simpan koreksi"
    >
      <Row id="c-bg" label="Nama BG" error={error["bg"]}>
        <Input id="c-bg" value={bg} onChange={(e) => setBg(e.target.value)} />
      </Row>
      <Row id="c-arv" label={`Waktu ARV — ${WITA_LABEL}`} error={error["arv"]}>
        <Input
          id="c-arv"
          type="datetime-local"
          value={arv}
          onChange={(e) => setArv(e.target.value)}
        />
      </Row>
      <Row id="c-reason" label="Alasan koreksi" error={error["reason"]}>
        <Input
          id="c-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          autoComplete="off"
        />
      </Row>
    </Shell>
  );
}

// ---------- TB ----------
export function TbDialog({
  open,
  onOpenChange,
  activityId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityId: string;
}) {
  const refresh = useRefresh(activityId);
  const [tb, setTb] = useState("");
  const [error, setError] = useState<string | undefined>();
  useEffect(() => {
    if (open) {
      setTb("");
      setError(undefined);
    }
  }, [open]);
  const save = useMutation({
    mutationFn: async () => {
      const value = tb.trim().replace(/\s+/g, " ");
      if (value === "") {
        setError("Nama TB wajib diisi.");
        throw new Error("");
      }
      await fillTb(activityId, value);
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Nama TB disimpan.");
      onOpenChange(false);
    },
    onError: (e) => {
      if (e.message) toast.error(e.message);
    },
  });
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title="Isi nama TB"
      description="Hanya mengisi TB yang masih kosong."
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      pending={save.isPending}
      submitLabel="Simpan"
    >
      <Row id="tb" label="Nama TB" error={error}>
        <Input id="tb" value={tb} onChange={(e) => setTb(e.target.value)} autoComplete="off" />
      </Row>
    </Shell>
  );
}

// ---------- COB and draft ----------
export function CargoDraftDialog({
  open,
  onOpenChange,
  activityId,
  cob,
  draft,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityId: string;
  cob: string | null;
  draft: { fwd: string | null; md: string | null; aft: string | null } | null;
}) {
  const refresh = useRefresh(activityId);
  const [values, setValues] = useState({ cob: "", fwd: "", md: "", aft: "" });
  useEffect(() => {
    if (open)
      setValues({
        cob: cob ?? "",
        fwd: draft?.fwd ?? "",
        md: draft?.md ?? "",
        aft: draft?.aft ?? "",
      });
  }, [open, cob, draft]);
  const save = useMutation({
    mutationFn: async () => {
      const text = (value: string) => value.trim();
      if (text(values.cob) !== "" && text(values.cob) !== (cob ?? ""))
        await saveCargo(activityId, text(values.cob));
      const changed =
        text(values.fwd) !== (draft?.fwd ?? "") ||
        text(values.md) !== (draft?.md ?? "") ||
        text(values.aft) !== (draft?.aft ?? "");
      if (changed) await saveDraft(activityId, text(values.fwd), text(values.md), text(values.aft));
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Muatan dan draft disimpan.");
      onOpenChange(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const field = (key: keyof typeof values, label: string) => (
    <Row id={`cd-${key}`} label={label}>
      <Input
        id={`cd-${key}`}
        value={values[key]}
        onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
        autoComplete="off"
      />
    </Row>
  );
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title="Muatan dan draft"
      description="Angka disimpan persis seperti ditulis (contoh 5.051,552 atau 4,900.418). Versi lama tetap tersimpan."
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      pending={save.isPending}
      submitLabel="Simpan"
    >
      {field("cob", "COB (MT)")}
      {field("fwd", "Draft FWD")}
      {field("md", "Draft MD")}
      {field("aft", "Draft AFT")}
    </Shell>
  );
}

// ---------- remark ----------
export function RemarkDialog({
  open,
  onOpenChange,
  activityId,
  userId,
  remark,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityId: string;
  userId: string;
  remark: RemarkRow | null;
}) {
  const refresh = useRefresh(activityId);
  const [text, setText] = useState("");
  const [at, setAt] = useState("");
  const [error, setError] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open) return;
    setError({});
    setText(remark?.line_text ?? "");
    setAt(
      remark
        ? remark.occurred_at
          ? toWitaInputValue(remark.occurred_at)
          : ""
        : toWitaInputValue(new Date()),
    );
  }, [open, remark]);
  const save = useMutation({
    mutationFn: async () => {
      const iso = at.trim() === "" ? null : parseWitaInput(at);
      const next: Record<string, string> = {};
      if (text.trim() === "") next["text"] = "Isi remark wajib diisi.";
      if (at.trim() !== "" && !iso) next["at"] = "Waktu tidak valid.";
      setError(next);
      if (Object.keys(next).length > 0) throw new Error("");
      if (remark) await updateRemark(remark.id, text.trim(), iso);
      else await addRemark(activityId, userId, text.trim(), iso);
    },
    onSuccess: async () => {
      await refresh();
      toast.success(remark ? "Remark dikoreksi." : "Remark ditambahkan.");
      onOpenChange(false);
    },
    onError: (e) => {
      if (e.message) toast.error(e.message);
    },
  });
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title={remark ? "Koreksi remark" : "Tambah remark"}
      description="Gunakan kata-kata asli dari lapangan. Waktu boleh dikosongkan."
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      pending={save.isPending}
      submitLabel="Simpan"
    >
      <Row id="r-at" label={`Waktu — ${WITA_LABEL}`} error={error["at"]}>
        <Input id="r-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
      </Row>
      <Row id="r-text" label="Remark" error={error["text"]}>
        <Input
          id="r-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
        />
      </Row>
    </Shell>
  );
}

// ---------- temperature ----------
export function TemperatureDialog({
  open,
  onOpenChange,
  activityId,
  temperature,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activityId: string;
  temperature: TemperatureRow | null;
}) {
  const refresh = useRefresh(activityId);
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setError({});
      setLabel(temperature?.label ?? "");
      setValue(temperature?.value_raw ?? "");
    }
  }, [open, temperature]);
  const save = useMutation({
    mutationFn: async () => {
      const next: Record<string, string> = {};
      if (label.trim() === "") next["label"] = "Label wajib diisi (contoh: Gunung 1).";
      if (value.trim() === "") next["value"] = "Nilai suhu wajib diisi.";
      setError(next);
      if (Object.keys(next).length > 0) throw new Error("");
      if (temperature) await updateTemperature(temperature.id, label.trim(), value.trim());
      else await addTemperature(activityId, label.trim(), value.trim());
    },
    onSuccess: async () => {
      await refresh();
      toast.success(temperature ? "Suhu dikoreksi." : "Suhu ditambahkan.");
      onOpenChange(false);
    },
    onError: (e) => {
      if (e.message) toast.error(e.message);
    },
  });
  return (
    <Shell
      open={open}
      onOpenChange={onOpenChange}
      title={temperature ? "Koreksi suhu" : "Tambah suhu"}
      description="Satu label hanya boleh sekali per aktivitas. Nilai disimpan persis seperti ditulis."
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      pending={save.isPending}
      submitLabel="Simpan"
    >
      <Row id="t-label" label="Label" error={error["label"]}>
        <Input
          id="t-label"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Gunung 1"
          autoComplete="off"
        />
      </Row>
      <Row id="t-value" label="Suhu" error={error["value"]}>
        <Input
          id="t-value"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoComplete="off"
        />
      </Row>
    </Shell>
  );
}
