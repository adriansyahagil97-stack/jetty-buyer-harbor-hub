import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { History, Search, ShieldCheck } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/data-states";
import { PageHeader } from "@/components/page-header";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ROLE_LABELS, type AppRole } from "@/lib/account";
import {
  MANAGED_ROLES,
  REASON_MAX,
  ROLE_DESCRIPTIONS,
  reasonProblem,
  roleHistoryQuery,
  setUserRole,
  usersQuery,
  type ManagedRole,
  type RoleChange,
  type UserRow,
} from "@/lib/users-api";
import { formatWitaDateTime } from "@/lib/wita";

// Administrator page: who has which role, give or take away Coordinator / Activity Creator / Staff with a
// reason, and the history of those changes. The database checks every rule again (migration 0016).
export function UsersPage({ canAdminister }: { canAdminister: boolean }) {
  if (!canAdminister) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <PageHeader eyebrow="Administrasi" title="Users & Permissions" />
        <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">
          Halaman ini hanya untuk Administrator.
        </p>
      </div>
    );
  }
  return <UsersAdmin />;
}

type Pending = { user: UserRow; role: ManagedRole; grant: boolean };

function UsersAdmin() {
  const { data: users } = useSuspenseQuery(usersQuery());
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);

  const shown = useMemo(() => {
    const text = filter.trim().toLowerCase();
    if (!text) return users;
    return users.filter((user) => `${user.full_name} ${user.email}`.toLowerCase().includes(text));
  }, [users, filter]);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Administrasi"
        title="Users & Permissions"
        description="Siapa memegang peran apa. Setiap perubahan wajib beralasan dan tercatat di riwayat."
      />
      <Alert>
        <ShieldCheck className="size-4" aria-hidden="true" />
        <AlertDescription>
          Di halaman ini Anda dapat memberikan atau mencabut peran Coordinator, Activity Creator,
          dan Staff. Peran <strong>Administrator</strong> tidak dapat diubah dari halaman ini.
        </AlertDescription>
      </Alert>

      <div className="space-y-1.5">
        <Label htmlFor="users-filter">Cari akun</Label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="users-filter"
            className="pl-9"
            placeholder="Nama atau email"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState
          title="Tidak ada akun"
          description="Tidak ada akun yang cocok dengan pencarian."
        />
      ) : (
        <ul className="space-y-3" aria-label="Daftar akun">
          {shown.map((user) => (
            <UserCard
              key={user.user_id}
              user={user}
              onChange={(role, grant) => setPending({ user, role, grant })}
            />
          ))}
        </ul>
      )}

      <RoleHistory />

      <RoleChangeDialog pending={pending} onClose={() => setPending(null)} />
    </div>
  );
}

function displayName(user: { full_name: string; email: string }): string {
  return user.full_name.trim() || user.email || "(tanpa nama)";
}

function roleList(roles: readonly AppRole[]): string {
  return roles.length ? roles.map((role) => ROLE_LABELS[role]).join(", ") : "tanpa peran";
}

function UserCard({
  user,
  onChange,
}: {
  user: UserRow;
  onChange: (role: ManagedRole, grant: boolean) => void;
}) {
  const isAdmin = user.roles.includes("admin");
  return (
    <li
      className="space-y-3 rounded-lg border bg-card p-4"
      aria-label={`Akun ${displayName(user)}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium">{displayName(user)}</p>
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Peran saat ini">
          {user.roles.length === 0 ? <Badge variant="outline">Tanpa peran</Badge> : null}
          {user.roles.map((role) => (
            <Badge key={role} variant={role === "admin" ? "default" : "secondary"}>
              {ROLE_LABELS[role]}
            </Badge>
          ))}
          {!user.email_confirmed ? (
            <Badge variant="destructive">Email belum dikonfirmasi</Badge>
          ) : null}
        </div>
      </div>
      {isAdmin ? (
        <p className="text-xs text-muted-foreground">
          Peran Administrator tidak dapat diubah atau dicabut dari halaman ini.
        </p>
      ) : null}
      <div className="divide-y rounded-md border">
        {MANAGED_ROLES.map((role) => {
          const has = user.roles.includes(role);
          const blocked = !has && !user.email_confirmed;
          return (
            <div key={role} className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {ROLE_LABELS[role]}{" "}
                  <span className="font-normal text-muted-foreground">{has ? "· aktif" : ""}</span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {blocked
                    ? "Bisa diberikan setelah email akun dikonfirmasi."
                    : ROLE_DESCRIPTIONS[role]}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={has ? "outline" : "default"}
                disabled={blocked}
                aria-label={`${has ? "Cabut" : "Berikan"} ${ROLE_LABELS[role]} untuk ${displayName(user)}`}
                onClick={() => onChange(role, !has)}
              >
                {has ? "Cabut" : "Berikan"}
              </Button>
            </div>
          );
        })}
      </div>
    </li>
  );
}

function RoleChangeDialog({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (p: Pending) => setUserRole(p.user.user_id, p.role, p.grant, reason),
    onSuccess: async (result, p) => {
      await Promise.all(
        [["users"], ["account"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      if (!result.changed) {
        toast.info(`Tidak ada perubahan: ${displayName(p.user)} sudah dalam keadaan itu.`);
      } else {
        toast.success(
          `${ROLE_LABELS[p.role]} ${p.grant ? "diberikan kepada" : "dicabut dari"} ${displayName(p.user)}.`,
        );
      }
      close();
    },
    onError: (error) => setProblem(error instanceof Error ? error.message : String(error)),
  });

  function close() {
    setReason("");
    setProblem(null);
    mutation.reset();
    onClose();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!pending) return;
    const issue = reasonProblem(reason);
    if (issue) return setProblem(issue);
    setProblem(null);
    mutation.mutate(pending);
  }

  const after = pending
    ? pending.grant
      ? [...pending.user.roles, pending.role]
      : pending.user.roles.filter((role) => role !== pending.role)
    : [];

  return (
    <AlertDialog open={pending !== null} onOpenChange={(open) => (open ? null : close())}>
      <AlertDialogContent>
        {pending ? (
          <form onSubmit={submit} className="space-y-4">
            <AlertDialogHeader>
              <AlertDialogTitle>
                {pending.grant ? "Berikan" : "Cabut"} peran {ROLE_LABELS[pending.role]}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {pending.grant ? "Untuk" : "Dari"} {displayName(pending.user)} ({pending.user.email}
                ).
              </AlertDialogDescription>
            </AlertDialogHeader>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-md border p-3 text-sm">
              <dt className="text-muted-foreground">Sebelum</dt>
              <dd>{roleList(pending.user.roles)}</dd>
              <dt className="text-muted-foreground">Sesudah</dt>
              <dd className="font-medium">{roleList(after)}</dd>
            </dl>
            <div className="space-y-1.5">
              <Label htmlFor="role-reason">Alasan (wajib)</Label>
              <Textarea
                id="role-reason"
                value={reason}
                maxLength={REASON_MAX + 50}
                onChange={(event) => {
                  setReason(event.target.value);
                  setProblem(null);
                }}
                placeholder="Contoh: akun uji Coordinator untuk pengujian Review"
              />
              <p className="text-xs text-muted-foreground">
                Alasan, pelaku, waktu, serta peran sebelum dan sesudah dicatat di riwayat.
              </p>
            </div>
            {problem ? (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel type="button" disabled={mutation.isPending}>
                Batal
              </AlertDialogCancel>
              <Button
                type="submit"
                variant={pending.grant ? "default" : "destructive"}
                disabled={mutation.isPending}
              >
                {mutation.isPending
                  ? "Menyimpan…"
                  : pending.grant
                    ? "Berikan peran"
                    : "Cabut peran"}
              </Button>
            </AlertDialogFooter>
          </form>
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function RoleHistory() {
  const { data: history } = useSuspenseQuery(roleHistoryQuery());
  return (
    <section className="space-y-3" aria-labelledby="role-history-title">
      <h2
        id="role-history-title"
        className="flex items-center gap-2 font-display text-xl font-semibold"
      >
        <History className="size-5" aria-hidden="true" />
        Riwayat perubahan peran
      </h2>
      {history.length === 0 ? (
        <p className="rounded-lg border bg-card p-3 text-sm text-muted-foreground">
          Belum ada perubahan peran yang tercatat.
        </p>
      ) : (
        <ol className="space-y-2" aria-label="Riwayat perubahan peran">
          {history.map((change) => (
            <HistoryItem key={change.id} change={change} />
          ))}
        </ol>
      )}
    </section>
  );
}

function HistoryItem({ change }: { change: RoleChange }) {
  const granted = change.action === "ROLE_GRANT";
  const target = displayName({ full_name: change.target_name, email: change.target_email });
  const actor = displayName({ full_name: change.actor_name, email: change.actor_email });
  return (
    <li className="space-y-1 rounded-lg border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={granted ? "default" : "outline"}>
            {granted ? "Diberikan" : "Dicabut"}
          </Badge>
          <span className="font-medium">{ROLE_LABELS[change.role] ?? change.role}</span>
          <span>· {target}</span>
        </div>
        <time className="text-xs text-muted-foreground" dateTime={change.created_at}>
          {formatWitaDateTime(change.created_at)} WITA
        </time>
      </div>
      <p className="text-xs text-muted-foreground">
        Oleh {actor} · {roleList(change.roles_before)} → {roleList(change.roles_after)}
      </p>
      {change.reason ? <p className="text-xs">Alasan: {change.reason}</p> : null}
    </li>
  );
}
