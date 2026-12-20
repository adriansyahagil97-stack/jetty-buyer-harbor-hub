import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { AlertTriangle, Smartphone } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/data-states";
import { PageHeader } from "@/components/page-header";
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  APPLY_MODE_LABELS,
  DEVICE_STATUS_LABELS,
  GAP_REASON_LABELS,
  addDeviceGroup,
  createDevice,
  deleteDeviceTestData,
  devicesQuery,
  isSilent,
  isTestGroupTitle,
  newPairingCode,
  removeDeviceGroup,
  revokeDevice,
  setDeviceMode,
  type ApplyMode,
  type DeviceEvent,
  type DeviceRow,
  type PairingCode,
} from "@/lib/device/device-api";
import { formatWitaDateTime } from "@/lib/wita";

// Administrator page for "JETTYFLOW Penerima" phones (Stage 0: spare test phones and [UJI] groups only).
export function DevicesPage({ canAdminister }: { canAdminister: boolean }) {
  if (!canAdminister) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader eyebrow="Administrasi" title="Perangkat Penerima" />
        <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">
          Halaman ini hanya untuk Administrator.
        </p>
      </div>
    );
  }
  return <DevicesAdmin />;
}

function DevicesAdmin() {
  const { data: devices } = useSuspenseQuery(devicesQuery());
  const [code, setCode] = useState<PairingCode | null>(null);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Administrasi"
        title="Perangkat Penerima"
        description="HP Android yang meneruskan notifikasi WhatsApp Business dari grup yang diizinkan ke Pesan Masuk."
      />
      <Alert>
        <AlertTriangle className="size-4" aria-hidden="true" />
        <AlertTitle>Tahap 0 — khusus uji</AlertTitle>
        <AlertDescription>
          Gunakan HP cadangan dan nomor WhatsApp uji. Hanya grup yang namanya diawali{" "}
          <strong>[UJI]</strong> yang bisa diizinkan. Jangan hubungkan HP atau grup operasional
          sebelum hasil uji disetujui dan ada izin tertulis perusahaan.
        </AlertDescription>
      </Alert>

      <NewDeviceForm onCreated={setCode} />
      {code ? <PairingCodeCard code={code} onClose={() => setCode(null)} /> : null}

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Perangkat ({devices.length})</h2>
        {devices.length === 0 ? (
          <EmptyState icon={Smartphone} title="Belum ada perangkat" />
        ) : (
          <ul className="space-y-3">
            {devices.map((device) => (
              <DeviceCard key={device.id} device={device} onCode={setCode} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["devices"] });
}

function NewDeviceForm({ onCreated }: { onCreated: (code: PairingCode) => void }) {
  const refresh = useRefresh();
  const [name, setName] = useState("");
  // New phones start in shadow mode; the database refuses automatic mode until the owner allows it.
  const [mode, setMode] = useState<ApplyMode>("REVIEW_ONLY");
  const mutation = useMutation({
    mutationFn: () => createDevice(name.trim(), mode),
    onSuccess: (code) => {
      setName("");
      onCreated(code);
      void refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) mutation.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border bg-card p-4">
      <h2 className="font-medium">Daftarkan HP uji</h2>
      <div className="space-y-1">
        <Label htmlFor="device-name">Nama perangkat</Label>
        <Input
          id="device-name"
          value={name}
          maxLength={80}
          placeholder="Contoh: HP cadangan uji 1"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium">Cara mencatat</legend>
        {(Object.keys(APPLY_MODE_LABELS) as ApplyMode[]).map((value) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="device-mode"
              value={value}
              checked={mode === value}
              onChange={() => setMode(value)}
            />
            {APPLY_MODE_LABELS[value]}
          </label>
        ))}
        <p className="text-xs text-muted-foreground">
          Mode otomatis dikunci sampai uji HP fisik selesai dan pemilik mengizinkan. Sampai itu,
          semua pesan dari HP masuk Review Queue.
        </p>
      </fieldset>
      <Button type="submit" disabled={!name.trim() || mutation.isPending}>
        {mutation.isPending ? "Mendaftarkan…" : "Daftarkan dan buat kode pasangan"}
      </Button>
    </form>
  );
}

function PairingCodeCard({ code, onClose }: { code: PairingCode; onClose: () => void }) {
  return (
    <div role="status" className="space-y-2 rounded-lg border-2 border-primary bg-card p-4">
      <p className="text-sm font-medium">Kode pasangan (berlaku 10 menit, sekali pakai)</p>
      <p className="font-mono text-3xl font-semibold tracking-widest" data-testid="pairing-code">
        {code.pairing_code}
      </p>
      <p className="text-sm text-muted-foreground">
        Ketik kode ini di aplikasi JETTYFLOW Penerima pada HP uji. Berlaku sampai{" "}
        {formatWitaDateTime(code.expires_at)}. Kode tidak bisa dilihat lagi setelah ditutup.
      </p>
      <Button variant="outline" size="sm" onClick={onClose}>
        Tutup
      </Button>
    </div>
  );
}

function statusVariant(device: DeviceRow): "default" | "secondary" | "destructive" | "outline" {
  if (device.status === "REVOKED") return "secondary";
  if (device.status === "PENDING") return "outline";
  return isSilent(device) ? "destructive" : "default";
}

function heartbeatSummary(stats: Record<string, unknown> | null): string[] {
  if (!stats) return [];
  const lines: string[] = [];
  const flag = (key: string, yes: string, no: string) => {
    if (typeof stats[key] === "boolean") lines.push(stats[key] ? yes : no);
  };
  flag("notification_access", "Akses notifikasi: aktif", "Akses notifikasi: MATI");
  flag("listener_connected", "Penerima notifikasi: tersambung", "Penerima notifikasi: TERPUTUS");
  flag(
    "battery_optimization_ignored",
    "Penghemat baterai: dikecualikan",
    "Penghemat baterai: BELUM dikecualikan",
  );
  const count = (key: string, label: string) => {
    if (typeof stats[key] === "number") lines.push(`${label}: ${stats[key]}`);
  };
  count("queue_size", "Antrean belum terkirim");
  count("captured", "Pesan grup uji ditangkap");
  count("sent_total", "Terkirim");
  count("dropped_not_group", "Notifikasi chat pribadi dibuang di HP");
  count("dropped_not_allowed", "Notifikasi grup lain dibuang di HP");
  count("dropped_other_app", "Notifikasi aplikasi lain diabaikan");
  return lines;
}

function eventText(event: DeviceEvent): string {
  const detail = event.detail;
  switch (event.kind) {
    case "GAP": {
      const reason = GAP_REASON_LABELS[String(detail["reason"])] ?? String(detail["reason"]);
      const group = detail["group_title"] ? ` (${String(detail["group_title"])})` : "";
      const count = typeof detail["count"] === "number" ? `, ${detail["count"]} pesan` : "";
      return `Kemungkinan ada pesan terlewat: ${reason}${group}${count}`;
    }
    case "REJECTED":
      return `Ditolak server (tidak disimpan): ${Number(detail["not_group"] ?? 0)} bukan grup, ${Number(
        detail["not_allowed_group"] ?? 0,
      )} grup tidak diizinkan, ${Number(detail["invalid"] ?? 0)} tidak valid`;
    case "PAIRED":
      return `Dipasangkan${detail["device_model"] ? ` (${String(detail["device_model"])})` : ""}`;
    case "REVOKED":
      return "Akses dicabut";
    case "MODE":
      return `Mode diubah: ${APPLY_MODE_LABELS[detail["apply_mode"] as ApplyMode] ?? ""}`;
    case "GROUP":
      return `${detail["action"] === "ADD" ? "Grup diizinkan" : "Grup dihapus"}: ${String(detail["title"] ?? "")}`;
    case "DATA_DELETED":
      return `Data uji dihapus: ${Number(detail["messages"] ?? 0)} pesan, ${Number(
        detail["activities"] ?? 0,
      )} aktivitas, ${Number(detail["events"] ?? 0)} kejadian`;
    case "HEARTBEAT":
      return "Laporan status HP";
    default:
      return event.kind;
  }
}

function DeviceCard({
  device,
  onCode,
}: {
  device: DeviceRow;
  onCode: (code: PairingCode) => void;
}) {
  const refresh = useRefresh();
  const [groupTitle, setGroupTitle] = useState("");
  const [confirm, setConfirm] = useState<"revoke" | "delete" | null>(null);
  const run = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: () => void refresh(),
    onError: (error) => toast.error(error.message),
  });
  const silent = isSilent(device);
  const revoked = device.status === "REVOKED";
  const titleOk = isTestGroupTitle(groupTitle);

  const addGroup = (event: FormEvent) => {
    event.preventDefault();
    if (!titleOk) return;
    run.mutate(async () => {
      await addDeviceGroup(device.id, groupTitle.trim());
      setGroupTitle("");
    });
  };

  return (
    <li className="space-y-3 rounded-lg border bg-card p-4" aria-label={`Perangkat ${device.name}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{device.name}</h3>
        <Badge variant={statusVariant(device)}>
          {silent ? "Tidak aktif" : DEVICE_STATUS_LABELS[device.status]}
        </Badge>
        <Badge variant="outline">UJI</Badge>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Cara mencatat</dt>
        <dd>{APPLY_MODE_LABELS[device.apply_mode]}</dd>
        <dt className="text-muted-foreground">Terakhir aktif</dt>
        <dd>{device.last_seen_at ? formatWitaDateTime(device.last_seen_at) : "belum pernah"}</dd>
        {device.device_model ? (
          <>
            <dt className="text-muted-foreground">HP</dt>
            <dd>
              {device.device_model}
              {device.app_version ? ` · aplikasi ${device.app_version}` : ""}
            </dd>
          </>
        ) : null}
        <dt className="text-muted-foreground">Pesan diterima</dt>
        <dd>{device.message_count}</dd>
      </dl>
      {silent ? (
        <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">
          HP tidak melapor lebih dari 15 menit. Periksa apakah HP menyala, tersambung internet, dan
          aplikasi masih berjalan. Pesan selama jeda ini mungkin terlewat.
        </p>
      ) : null}
      {heartbeatSummary(device.last_heartbeat).length > 0 ? (
        <ul className="list-inside list-disc text-sm text-muted-foreground">
          {heartbeatSummary(device.last_heartbeat).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-2">
        <p className="text-sm font-medium">Grup yang diizinkan</p>
        {device.groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada. Tanpa grup, HP tidak meneruskan apa pun.
          </p>
        ) : (
          <ul className="space-y-1">
            {device.groups.map((group) => (
              <li key={group.id} className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {group.title}
                  {group.group_key ? (
                    <span className="ml-1 text-xs text-muted-foreground">(ID grup terkunci)</span>
                  ) : null}
                </span>
                {!revoked ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={run.isPending}
                    onClick={() => run.mutate(() => removeDeviceGroup(group.id))}
                  >
                    Hapus
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {!revoked ? (
          <form onSubmit={addGroup} className="flex gap-2">
            <Input
              aria-label={`Nama grup uji untuk ${device.name}`}
              value={groupTitle}
              maxLength={200}
              placeholder="[UJI] nama grup"
              onChange={(event) => setGroupTitle(event.target.value)}
            />
            <Button type="submit" variant="secondary" disabled={!titleOk || run.isPending}>
              Izinkan
            </Button>
          </form>
        ) : null}
        {groupTitle && !titleOk ? (
          <p className="text-sm text-destructive">Nama grup uji harus diawali [UJI].</p>
        ) : null}
      </div>

      {device.events.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Riwayat perangkat</summary>
          <ul className="mt-2 space-y-1">
            {device.events.map((event) => (
              <li key={event.id}>
                <span className="text-muted-foreground">
                  {formatWitaDateTime(event.created_at)}
                </span>{" "}
                {eventText(event)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {device.status === "PENDING" ? (
          <Button
            variant="outline"
            size="sm"
            disabled={run.isPending}
            onClick={() => run.mutate(async () => onCode(await newPairingCode(device.id)))}
          >
            Kode pasangan baru
          </Button>
        ) : null}
        {!revoked ? (
          <Button
            variant="outline"
            size="sm"
            disabled={run.isPending}
            onClick={() =>
              run.mutate(() =>
                setDeviceMode(device.id, device.apply_mode === "AUTO" ? "REVIEW_ONLY" : "AUTO"),
              )
            }
          >
            {device.apply_mode === "AUTO" ? "Ganti ke mode bayangan" : "Ganti ke otomatis"}
          </Button>
        ) : null}
        {!revoked ? (
          <Button variant="destructive" size="sm" onClick={() => setConfirm("revoke")}>
            Cabut akses
          </Button>
        ) : device.test_data_deleted_at ? (
          <p className="text-sm text-muted-foreground">
            Data uji dihapus {formatWitaDateTime(device.test_data_deleted_at)}.
          </p>
        ) : (
          <Button variant="destructive" size="sm" onClick={() => setConfirm("delete")}>
            Hapus data uji
          </Button>
        )}
      </div>

      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm === "revoke"
                ? "Cabut akses perangkat?"
                : "Hapus semua data uji perangkat ini?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "revoke"
                ? "Kunci perangkat dihapus seketika. HP ini tidak bisa mengirim apa pun lagi dan harus didaftarkan ulang bila ingin dipakai."
                : `${device.message_count} pesan dari perangkat ini, aktivitas uji yang dibuat dari pesan itu, dan semua kejadian yang tercatat darinya akan dihapus. Penghapusan tetap tercatat di jejak audit.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = confirm;
                setConfirm(null);
                run.mutate(async () => {
                  if (action === "revoke") {
                    await revokeDevice(device.id);
                    toast.success("Akses perangkat dicabut.");
                  } else {
                    await deleteDeviceTestData(device.id);
                    toast.success("Data uji perangkat dihapus.");
                  }
                });
              }}
            >
              {confirm === "revoke" ? "Cabut akses" : "Hapus data uji"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
