import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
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
import { createActivity, referenceQuery } from "@/lib/activity-api";
import {
  parseActivityForm,
  type ActivityFormErrors,
  type ActivityFormInput,
} from "@/lib/activities";
import { WITA_LABEL, toWitaInputValue } from "@/lib/wita";

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ActivityFormPage() {
  const { data: reference } = useSuspenseQuery(referenceQuery());
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [input, setInput] = useState<ActivityFormInput>({
    buyerId: "",
    jettyId: "",
    bgName: "",
    tbName: "",
    arrivalAt: toWitaInputValue(new Date()),
  });
  const [errors, setErrors] = useState<ActivityFormErrors>({});
  const patch = (next: Partial<ActivityFormInput>) =>
    setInput((current) => ({ ...current, ...next }));

  const create = useMutation({
    mutationFn: createActivity,
    onSuccess: async (id) => {
      await queryClient.invalidateQueries({ queryKey: ["activities"] });
      toast.success("Aktivitas berhasil dibuat.");
      await navigate({ to: "/activities/$activityId", params: { activityId: id } });
    },
    onError: (error) => toast.error(error.message),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = parseActivityForm(input);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    create.mutate(result.values);
  };

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        eyebrow="Aktivitas"
        title="Aktivitas Baru"
        description={`Catat kedatangan tongkang di jetty. Semua waktu memakai ${WITA_LABEL}.`}
      />
      <form onSubmit={submit} noValidate className="space-y-5 rounded-lg border bg-card p-5">
        <Field id="buyer" label="Perusahaan" error={errors.buyerId}>
          <Select value={input.buyerId} onValueChange={(value) => patch({ buyerId: value })}>
            <SelectTrigger id="buyer" aria-invalid={Boolean(errors.buyerId)}>
              <SelectValue placeholder="Pilih Perusahaan" />
            </SelectTrigger>
            <SelectContent>
              {reference.companies.map((company) => (
                <SelectItem key={company.id} value={company.id}>
                  {company.code} — {company.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="jetty" label="Jetty" error={errors.jettyId}>
          <Select value={input.jettyId} onValueChange={(value) => patch({ jettyId: value })}>
            <SelectTrigger id="jetty" aria-invalid={Boolean(errors.jettyId)}>
              <SelectValue placeholder="Pilih Jetty" />
            </SelectTrigger>
            <SelectContent>
              {reference.jetties.map((jetty) => (
                <SelectItem key={jetty.id} value={jetty.id}>
                  Jetty {jetty.number}
                  {jetty.name ? ` — ${jetty.name}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field id="bg" label="Nama BG (tongkang)" error={errors.bgName}>
          <Input
            id="bg"
            value={input.bgName}
            onChange={(e) => patch({ bgName: e.target.value })}
            aria-invalid={Boolean(errors.bgName)}
            autoComplete="off"
          />
        </Field>
        <Field
          id="tb"
          label="Nama TB (tugboat)"
          error={errors.tbName}
          hint="Boleh dikosongkan dan diisi kemudian."
        >
          <Input
            id="tb"
            value={input.tbName}
            onChange={(e) => patch({ tbName: e.target.value })}
            autoComplete="off"
          />
        </Field>
        <Field
          id="arv"
          label={`Waktu kedatangan di jetty (ARV) — ${WITA_LABEL}`}
          error={errors.arrivalAt}
        >
          <Input
            id="arv"
            type="datetime-local"
            value={input.arrivalAt}
            onChange={(e) => patch({ arrivalAt: e.target.value })}
            aria-invalid={Boolean(errors.arrivalAt)}
          />
        </Field>
        <p className="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">
          Nomor sandar (contoh BBA-12-28) diberikan otomatis saat A/S dicatat. HCI &amp; IDS (A/S +
          5 menit) dan Commenced Loading (A/S + 10 menit) dihitung otomatis dari waktu A/S.
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => void navigate({ to: "/activities" })}
          >
            Batal
          </Button>
          <Button type="submit" className="min-h-11" disabled={create.isPending}>
            {create.isPending ? "Menyimpan…" : "Simpan Aktivitas"}
          </Button>
        </div>
      </form>
    </div>
  );
}
