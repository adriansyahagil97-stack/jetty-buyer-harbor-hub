import {
  Anchor,
  Building2,
  CalendarClock,
  ClipboardCheck,
  LayoutDashboard,
  MessageSquareText,
  ScrollText,
  Settings,
  Ship,
  Smartphone,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { AppRole } from "@/lib/account";
import { can, type Capability } from "@/lib/permissions";

export type NavPath =
  | "/dashboard"
  | "/activities"
  | "/intake"
  | "/review"
  | "/master/buyers"
  | "/master/jetties"
  | "/devices";
// An item without `to` has no page yet and is shown switched off.
export type NavItem = { label: string; icon: LucideIcon; needs: Capability | null; to?: NavPath };
export type NavGroup = { label: string; items: NavItem[] };

export const NAVIGATION: NavGroup[] = [
  {
    label: "Operasional",
    items: [
      { label: "Beranda", icon: LayoutDashboard, needs: null, to: "/dashboard" },
      { label: "Aktivitas", icon: Ship, needs: "view", to: "/activities" },
      { label: "Rencana Kedatangan", icon: CalendarClock, needs: "view" },
      { label: "Pesan Masuk", icon: MessageSquareText, needs: "operate", to: "/intake" },
      { label: "Review Queue", icon: ClipboardCheck, needs: "review", to: "/review" },
    ],
  },
  {
    label: "Data Master",
    items: [
      { label: "Perusahaan", icon: Building2, needs: "view", to: "/master/buyers" },
      { label: "Jetty", icon: Anchor, needs: "view", to: "/master/jetties" },
    ],
  },
  {
    label: "Administrasi",
    items: [
      { label: "Pengguna", icon: Users, needs: "administer" },
      { label: "Perangkat Penerima", icon: Smartphone, needs: "administer", to: "/devices" },
      { label: "Audit Log", icon: ScrollText, needs: "readAudit" },
      { label: "Pengaturan", icon: Settings, needs: "administer" },
    ],
  },
];

export function menuFor(roles: readonly AppRole[]): NavGroup[] {
  return NAVIGATION.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => item.needs === null || can(roles, item.needs)),
  })).filter((group) => group.items.length > 0);
}

// "Data Master › Perusahaan"; Beranda stands alone.
export function breadcrumbFor(pathname: string): string[] {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/activities/new") return ["Operasional", "Aktivitas", "Baru"];
  if (path.startsWith("/activities/")) return ["Operasional", "Aktivitas", "Detail"];
  for (const group of NAVIGATION) {
    const item = group.items.find((entry) => entry.to === path);
    if (item) return item.to === "/dashboard" ? [item.label] : [group.label, item.label];
  }
  return [];
}
