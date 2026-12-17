import { Link, useLocation } from "@tanstack/react-router";
import {
  Anchor,
  CalendarClock,
  ClipboardCheck,
  Database,
  LayoutDashboard,
  MessageSquareText,
  ScrollText,
  Settings,
  Ship,
  Users,
  type LucideIcon,
} from "lucide-react";

import { Brand } from "@/components/brand";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

// Menus without a page yet are shown switched off, so the layout is complete without dead links.
const upcomingOperations: { label: string; icon: LucideIcon }[] = [
  { label: "Aktivitas", icon: Ship },
  { label: "Pesan Masuk", icon: MessageSquareText },
  { label: "Rencana Kedatangan", icon: CalendarClock },
  { label: "Review Queue", icon: ClipboardCheck },
];

const upcomingAdmin: { label: string; icon: LucideIcon }[] = [
  { label: "Pengguna", icon: Users },
  { label: "Audit Log", icon: ScrollText },
  { label: "Pengaturan", icon: Settings },
];

function UpcomingItems({ items }: { items: { label: string; icon: LucideIcon }[] }) {
  return (
    <>
      {items.map((item) => (
        <SidebarMenuItem key={item.label}>
          <SidebarMenuButton disabled aria-disabled="true" className="opacity-60">
            <item.icon />
            <span>{item.label}</span>
          </SidebarMenuButton>
          <SidebarMenuBadge className="font-mono text-[10px] uppercase tracking-wider opacity-70">
            Segera
          </SidebarMenuBadge>
        </SidebarMenuItem>
      ))}
    </>
  );
}

export function AppSidebar() {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar>
      <SidebarHeader className="border-b border-sidebar-border px-4 py-4">
        <Brand />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Operasional</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={pathname === "/dashboard"}>
                  <Link to="/dashboard" onClick={() => setOpenMobile(false)}>
                    <LayoutDashboard />
                    <span>Beranda</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <UpcomingItems items={upcomingOperations} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Data Master</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={pathname === "/master/buyers"}>
                  <Link to="/master/buyers" onClick={() => setOpenMobile(false)}>
                    <Database />
                    <span>Buyer</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={pathname === "/master/jetties"}>
                  <Link to="/master/jetties" onClick={() => setOpenMobile(false)}>
                    <Anchor />
                    <span>Jetty</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Administrasi</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <UpcomingItems items={upcomingAdmin} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
