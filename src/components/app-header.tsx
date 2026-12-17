import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, LogOut } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { supabase } from "@/integrations/supabase/client";
import { ROLE_LABELS, type AppRole } from "@/lib/account";
import { formatWita } from "@/lib/wita";

function WitaClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time dateTime={now.toISOString()} className="hidden truncate font-mono text-xs text-muted-foreground sm:block">
      {formatWita(now)}
    </time>
  );
}

export function AppHeader({
  fullName,
  email,
  roles,
}: {
  fullName: string;
  email: string;
  roles: AppRole[];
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
    <header className="sticky top-0 z-10 grid h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b bg-background/95 px-3 sm:px-5">
      <SidebarTrigger aria-label="Buka atau tutup menu" />
      <WitaClock />
      <span className="sm:hidden" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="max-w-56 gap-2 px-2" aria-label="Menu akun">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary font-display text-sm font-semibold uppercase text-primary-foreground">
              {displayName.slice(0, 1)}
            </span>
            <span className="min-w-0 truncate text-sm">{displayName}</span>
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
