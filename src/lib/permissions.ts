import type { AppRole } from "@/lib/account";

// Mirrors the database access rules so menus and buttons match what the database allows.
// The database stays the authority: these checks only decide what to show.
export type Capability = "view" | "operate" | "review" | "readAudit" | "manageMaster" | "administer";

const GRANTS: Record<Capability, readonly AppRole[]> = {
  view: ["admin", "coordinator", "activity_creator", "staff"],
  operate: ["admin", "coordinator", "activity_creator"],
  review: ["admin", "coordinator"],
  readAudit: ["admin", "coordinator"],
  manageMaster: ["admin"],
  administer: ["admin"],
};

export function can(roles: readonly AppRole[], capability: Capability): boolean {
  return roles.some((role) => GRANTS[capability].includes(role));
}
