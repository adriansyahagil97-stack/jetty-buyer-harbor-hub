import {
  Activity,
  Anchor,
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileText,
  Info,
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
  | "/devices"
  | "/users"
  | "/about";
// An item without `to` has no page yet and is shown switched off ("Segera").
export type NavItem = { label: string; icon: LucideIcon; needs: Capability | null; to?: NavPath };
export type NavGroup = { label: string; items: NavItem[] };

// Five groups of the improvement programme. Every existing page keeps its address; only the menu
// labels and grouping change. Pages still to come stay visible but switched off.
export const NAVIGATION: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", icon: LayoutDashboard, needs: null, to: "/dashboard" },
      { label: "Live Operations", icon: Activity, needs: "view" },
    ],
  },
  {
    label: "Operational Data",
    items: [
      { label: "Barge Activities", icon: Ship, needs: "view", to: "/activities" },
      { label: "Rencana Kedatangan", icon: CalendarClock, needs: "view" },
      { label: "Daily Activity Report", icon: FileText, needs: "view" },
    ],
  },
  {
    label: "Automation & Validation",
    items: [
      { label: "Incoming Messages", icon: MessageSquareText, needs: "operate", to: "/intake" },
      { label: "Review Center", icon: ClipboardCheck, needs: "review", to: "/review" },
    ],
  },
  {
    label: "Data Management",
    items: [
      { label: "Perusahaan", icon: Building2, needs: "view", to: "/master/buyers" },
      { label: "Jetty", icon: Anchor, needs: "view", to: "/master/jetties" },
      { label: "Audit Trail", icon: ScrollText, needs: "readAudit" },
    ],
  },
  {
    label: "System",
    items: [
      { label: "Users & Permissions", icon: Users, needs: "administer", to: "/users" },
      { label: "Perangkat Penerima", icon: Smartphone, needs: "administer", to: "/devices" },
      { label: "Settings", icon: Settings, needs: "administer" },
      { label: "About JETTYFLOW", icon: Info, needs: null, to: "/about" },
    ],
  },
];

export function menuFor(roles: readonly AppRole[]): NavGroup[] {
  return NAVIGATION.map((group) => ({
    label: group.label,
    items: group.items.filter((item) => item.needs === null || can(roles, item.needs)),
  })).filter((group) => group.items.length > 0);
}

// "Data Management › Perusahaan"; Dashboard stands alone.
export function breadcrumbFor(pathname: string): string[] {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/activities/new") return ["Operational Data", "Barge Activities", "Baru"];
  if (path.startsWith("/activities/")) return ["Operational Data", "Barge Activities", "Detail"];
  for (const group of NAVIGATION) {
    const item = group.items.find((entry) => entry.to === path);
    if (item) return item.to === "/dashboard" ? [item.label] : [group.label, item.label];
  }
  return [];
}
