import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bell, ChevronDown, LogOut } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { supabase } from "@/integrations/supabase/client";
import { ROLE_LABELS, type AppRole } from "@/lib/account";
import { can } from "@/lib/permissions";
import { openReviewCountQuery } from "@/lib/review";
import { formatWita } from "@/lib/wita";

function WitaClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time
      dateTime={now.toISOString()}
      className="hidden shrink-0 font-mono text-xs text-muted-foreground lg:block"
    >
      {formatWita(now)}
    </time>
  );
}

function Trail({ trail }: { trail: string[] }) {
  if (trail.length === 0) return <span className="min-w-0 flex-1" />;
  return (
    <Breadcrumb className="min-w-0 flex-1">
      <BreadcrumbList className="flex-nowrap">
        {trail.map((label, index) =>
          index === trail.length - 1 ? (
            <BreadcrumbItem key={label} className="min-w-0">
              <BreadcrumbPage className="truncate font-medium">{label}</BreadcrumbPage>
            </BreadcrumbItem>
          ) : (
            <span key={label} className="hidden items-center gap-1.5 sm:inline-flex sm:gap-2.5">
              <BreadcrumbItem>{label}</BreadcrumbItem>
              <BreadcrumbSeparator />
            </span>
          ),
        )}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

// Open review items, for the roles that resolve them.
function ReviewBell() {
  const { data: count, isError } = useQuery(openReviewCountQuery);
  const open = count ?? 0;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative shrink-0"
          aria-label={`Review Center: ${open} item terbuka`}
        >
          <Bell />
          {open > 0 ? (
            <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-destructive px-1 text-[11px] font-semibold leading-5 text-destructive-foreground">
              {open > 99 ? "99+" : open}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 text-sm">
        <p className="font-medium">Review Center</p>
        <p className="mt-1 text-muted-foreground">
          {isError
            ? "Jumlah item gagal dimuat."
            : open === 0
              ? "Tidak ada item yang menunggu pemeriksaan."
              : `${open} item menunggu pemeriksaan.`}
        </p>
        <Button asChild size="sm" variant="outline" className="mt-3 w-full">
          <Link to="/review">Buka Review Center</Link>
        </Button>
      </PopoverContent>
    </Popover>
  );
}

export function AppHeader({
  fullName,
  email,
  roles,
  trail,
}: {
  fullName: string;
  email: string;
  roles: AppRole[];
  trail: string[];
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const displayName = fullName || email;

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }

  return (
    <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-background px-3 sm:gap-3 sm:px-5">
      <SidebarTrigger aria-label="Buka atau tutup menu" className="shrink-0" />
      <Trail trail={trail} />
      <WitaClock />
      {can(roles, "review") ? <ReviewBell /> : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className="max-w-40 shrink-0 gap-2 px-2 sm:max-w-56"
            aria-label="Menu akun"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary font-display text-sm font-semibold uppercase text-primary-foreground">
              {displayName.slice(0, 1)}
            </span>
            <span className="hidden min-w-0 truncate text-sm sm:inline">{displayName}</span>
            <ChevronDown className="size-4 shrink-0 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="space-y-1">
            <div className="truncate">{displayName}</div>
            <div className="truncate text-xs font-normal text-muted-foreground">{email}</div>
            <div className="flex flex-wrap gap-1 pt-1">
              {roles.length === 0 ? (
                <Badge variant="outline">Belum ada peran</Badge>
              ) : (
                roles.map((role) => (
                  <Badge key={role} variant="secondary">
                    {ROLE_LABELS[role]}
                  </Badge>
                ))
              )}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void handleSignOut()}>
            <LogOut />
            Keluar
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
