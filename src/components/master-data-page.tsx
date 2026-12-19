import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Pencil, Plus, Power, PowerOff, Search, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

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
import { EmptyState } from "@/components/data-states";
import { MobileCard, MobileCardList } from "@/components/mobile-card-list";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  MASTER_LABEL,
  MasterSaveError,
  filterMasterRows,
  findDuplicates,
  masterQuery,
  parseMasterForm,
  saveMaster,
  setMasterActive,
  type FieldErrors,
  type MasterFormInput,
  type MasterKind,
  type MasterRow,
  type MasterSearch,
} from "@/lib/master-data";
import { useIsMobile } from "@/hooks/use-mobile";
import { WITA_LABEL, formatWitaDateTime } from "@/lib/wita";

const EMPTY_FORM: MasterFormInput = { code: "", number: "", name: "", is_active: true };

function ActiveBadge({ active }: { active: boolean }) {
  return <StatusBadge tone={active ? "active" : "inactive"}>{active ? "Aktif" : "Nonaktif"}</StatusBadge>;
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border bg-card px-5 py-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-3xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export function MasterDataPage({
  kind,
  description,
  isAdmin,
  search,
  onSearchChange,
}: {
  kind: MasterKind;
  description: string;
  isAdmin: boolean;
  search: MasterSearch;
  onSearchChange: (next: MasterSearch) => void;
}) {
  const label = MASTER_LABEL[kind];
  const hasNumber = kind === "jetty";
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { data: rows } = useSuspenseQuery(masterQuery(kind));

  const [text, setText] = useState(search.q ?? "");
  useEffect(() => setText(search.q ?? ""), [search.q]);

  const [editing, setEditing] = useState<MasterRow | "new" | null>(null);
  const [form, setForm] = useState<MasterFormInput>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState<MasterRow | null>(null);

  const visible = filterMasterRows(rows, search);
  const activeCount = rows.filter((row) => row.is_active).length;
  const filtered = Boolean(search.q) || Boolean(search.status);

  function updateSearch(q: string, status: MasterSearch["status"]) {
    const next: MasterSearch = {};
    if (q.trim() !== "") next.q = q;
    if (status) next.status = status;
    onSearchChange(next);
  }

  function openForm(row: MasterRow | "new") {
    setEditing(row);
    setErrors({});
    setFormError(null);
    setForm(
      row === "new"
        ? EMPTY_FORM
        : {
            code: row.code,
            number: row.number === null ? "" : String(row.number),
            name: row.name,
            is_active: row.is_active,
          },
    );
  }

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["master", kind] });

  const save = useMutation({
    mutationFn: (input: { id: string | null; values: Parameters<typeof saveMaster>[2] }) =>
      saveMaster(kind, input.id, input.values),
    onSuccess: async (_data, input) => {
      await refresh();
      setEditing(null);
      toast.success(input.id ? `${label} berhasil diperbarui.` : `${label} berhasil ditambahkan.`);
    },
    onError: (error) => {
      if (error instanceof MasterSaveError && error.field) setErrors({ [error.field]: error.message });
      else setFormError(error instanceof MasterSaveError ? error.message : "Data gagal disimpan. Silakan coba lagi.");
      void refresh();
    },
  });

  const toggle = useMutation({
    mutationFn: (input: { row: MasterRow; active: boolean }) => setMasterActive(kind, input.row.id, input.active),
    onSuccess: async (_data, input) => {
      await refresh();
      setDeactivating(null);
      toast.success(
        input.active
          ? `${label} ${input.row.code} diaktifkan kembali.`
          : `${label} ${input.row.code} dinonaktifkan.`,
      );
    },
    onError: (error) => {
      setDeactivating(null);
      toast.error(error instanceof MasterSaveError ? error.message : "Status gagal diubah. Silakan coba lagi.");
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const parsed = parseMasterForm(kind, form);
    if (!parsed.ok) return setErrors(parsed.errors);
    const id = editing === "new" || editing === null ? null : editing.id;
    const duplicates = findDuplicates(kind, rows, parsed.values, id);
    if (Object.keys(duplicates).length > 0) return setErrors(duplicates);
    setErrors({});
    save.mutate({ id, values: parsed.values });
  }

  function rowActions(row: MasterRow) {
    return (
      <>
        <Button variant="outline" size="sm" onClick={() => openForm(row)} aria-label={`Ubah ${row.code}`}>
          <Pencil />
          Ubah
        </Button>
        {row.is_active ? (
          <Button
            variant="outline"
            size="sm"
            className="text-destructive hover:text-destructive"
            onClick={() => setDeactivating(row)}
            aria-label={`Nonaktifkan ${row.code}`}
          >
            <PowerOff />
            Nonaktifkan
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={toggle.isPending}
            onClick={() => toggle.mutate({ row, active: true })}
            aria-label={`Aktifkan ${row.code}`}
          >
            <Power />
            Aktifkan
          </Button>
        )}
      </>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Data Master"
        title={label}
        description={description}
        action={
          isAdmin ? (
            <Button onClick={() => openForm("new")}>
              <Plus />
              <span className="sr-only sm:not-sr-only">Tambah {label}</span>
            </Button>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              Hanya lihat
            </Badge>
          )
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard label={`Total ${label}`} value={rows.length} />
        <SummaryCard label="Aktif" value={activeCount} />
        <SummaryCard label="Nonaktif" value={rows.length - activeCount} />
      </div>

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto]">
        <div className="relative min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label={`Cari ${label}`}
            placeholder={hasNumber ? "Cari kode, nomor, atau nama" : "Cari kode atau nama"}
            className="pl-9"
            value={text}
            maxLength={100}
            onChange={(e) => {
              setText(e.target.value);
              updateSearch(e.target.value, search.status);
            }}
          />
        </div>
        <Select
          value={search.status ?? "semua"}
          onValueChange={(value) =>
            updateSearch(text, value === "aktif" || value === "nonaktif" ? value : undefined)
          }
        >
          <SelectTrigger aria-label="Filter status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="semua">Semua status</SelectItem>
            <SelectItem value="aktif">Aktif</SelectItem>
            <SelectItem value="nonaktif">Nonaktif</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline"
          disabled={!filtered}
          onClick={() => {
            setText("");
            onSearchChange({});
          }}
        >
          <X />
          Hapus filter
        </Button>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-lg border bg-card">
          <EmptyState
            title={rows.length === 0 ? `Belum ada data ${label}` : `Tidak ada ${label} yang cocok`}
            description={
              rows.length === 0
                ? isAdmin
                  ? `Tekan "Tambah ${label}" untuk membuat data pertama.`
                  : "Data akan muncul setelah ditambahkan oleh Administrator."
                : "Ubah kata pencarian atau hapus filter."
            }
          />
        </div>
      ) : isMobile ? (
        <MobileCardList label={`Daftar ${label}`}>
          {visible.map((row) => (
            <MobileCard
              key={row.id}
              code={row.code}
              title={row.name}
              muted={!row.is_active}
              badge={<ActiveBadge active={row.is_active} />}
              fields={[
                ...(hasNumber ? [{ label: "Nomor", value: <span className="tabular-nums">{row.number}</span> }] : []),
                {
                  label: "Dibuat",
                  value: <span className="font-mono text-xs">{formatWitaDateTime(row.created_at)}</span>,
                },
              ]}
              actions={isAdmin ? rowActions(row) : undefined}
            />
          ))}
        </MobileCardList>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-32">Kode</TableHead>
                {hasNumber ? <TableHead className="w-24">Nomor</TableHead> : null}
                <TableHead>Nama</TableHead>
                <TableHead className="w-28">Status</TableHead>
                <TableHead className="w-44 whitespace-nowrap">Dibuat</TableHead>
                {isAdmin ? <TableHead className="w-56 text-right">Aksi</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow key={row.id} className={row.is_active ? "" : "text-muted-foreground"}>
                  <TableCell className="font-mono font-medium">{row.code}</TableCell>
                  {hasNumber ? <TableCell className="tabular-nums">{row.number}</TableCell> : null}
                  <TableCell className="min-w-40">{row.name}</TableCell>
                  <TableCell>
                    <ActiveBadge active={row.is_active} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-xs">
                    {formatWitaDateTime(row.created_at)}
                  </TableCell>
                  {isAdmin ? (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">{rowActions(row)}</div>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Menampilkan {visible.length} dari {rows.length} data. Waktu ditampilkan dalam {WITA_LABEL}.
      </p>

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? `Tambah ${label}` : `Ubah ${label}`}</DialogTitle>
            <DialogDescription>
              Kode disimpan dalam huruf kapital dan tidak boleh sama dengan {label} lain.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="master-code">Kode {label}</Label>
              <Input
                id="master-code"
                value={form.code}
                maxLength={20}
                autoComplete="off"
                aria-invalid={errors.code ? true : undefined}
                aria-describedby={errors.code ? "master-code-error" : undefined}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
              {errors.code ? (
                <p id="master-code-error" role="alert" className="text-sm text-destructive">
                  {errors.code}
                </p>
              ) : null}
            </div>
            {hasNumber ? (
              <div className="space-y-1.5">
                <Label htmlFor="master-number">Nomor Jetty</Label>
                <Input
                  id="master-number"
                  inputMode="numeric"
                  value={form.number}
                  maxLength={4}
                  autoComplete="off"
                  aria-invalid={errors.number ? true : undefined}
                  aria-describedby={errors.number ? "master-number-error" : undefined}
                  onChange={(e) => setForm({ ...form, number: e.target.value })}
                />
                {errors.number ? (
                  <p id="master-number-error" role="alert" className="text-sm text-destructive">
                    {errors.number}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="master-name">Nama {label}</Label>
              <Input
                id="master-name"
                value={form.name}
                maxLength={120}
                autoComplete="off"
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? "master-name-error" : undefined}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              {errors.name ? (
                <p id="master-name-error" role="alert" className="text-sm text-destructive">
                  {errors.name}
                </p>
              ) : null}
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border px-3 py-2.5">
              <div className="min-w-0">
                <Label htmlFor="master-active">Status aktif</Label>
                <p className="text-xs text-muted-foreground">
                  {form.is_active ? "Aktif — dapat dipilih dalam operasional." : "Nonaktif — tetap tersimpan sebagai riwayat."}
                </p>
              </div>
              <Switch
                id="master-active"
                checked={form.is_active}
                onCheckedChange={(checked) => setForm({ ...form, is_active: checked })}
              />
            </div>
            {formError ? (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {formError}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? "Menyimpan…" : "Simpan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deactivating !== null} onOpenChange={(open) => (open ? null : setDeactivating(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Nonaktifkan {label} {deactivating?.code}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deactivating?.name} tidak akan dihapus. Data tetap tersimpan sebagai riwayat dan dapat diaktifkan
              kembali kapan saja.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={toggle.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (deactivating) toggle.mutate({ row: deactivating, active: false });
              }}
            >
              {toggle.isPending ? "Memproses…" : "Nonaktifkan"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function MasterDataPending() {
  return (
    <div className="mx-auto max-w-6xl space-y-6" aria-busy="true" aria-label="Memuat data">
      <Skeleton className="h-16 w-64" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
      <Skeleton className="h-9" />
      <Skeleton className="h-64" />
    </div>
  );
}
