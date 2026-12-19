import type { AppRole } from "@/lib/account";
import type { ActivityStatus } from "@/lib/activities";
import { can } from "@/lib/permissions";

// Mirrors the database rules (can_edit_activity, set_activity_status, correct_activity and the
// remark/temperature policies). The database stays the authority; these only decide what to show.

export type ActivityOwner = { userId: string; createdBy: string | null };

export function canCreateActivity(roles: readonly AppRole[]): boolean {
  return can(roles, "operate");
}

// Administrator and Coordinator: any activity. Activity Creator: only their own. Staff: never.
export function canEditActivity(roles: readonly AppRole[], owner: ActivityOwner): boolean {
  if (roles.includes("admin") || roles.includes("coordinator")) return true;
  return (
    roles.includes("activity_creator") &&
    owner.createdBy !== null &&
    owner.createdBy === owner.userId
  );
}

// Events: as above, but a closed activity can only be changed by Administrator or Coordinator.
export function canEditEvents(
  roles: readonly AppRole[],
  owner: ActivityOwner,
  status: ActivityStatus,
): boolean {
  if (!canEditActivity(roles, owner)) return false;
  return status === "ACTIVE" || can(roles, "review");
}

// Administrator and Coordinator close an activity; only the Administrator reopens it.
export function canChangeStatus(
  roles: readonly AppRole[],
  from: ActivityStatus,
  to: ActivityStatus,
): boolean {
  if (from === to) return false;
  if (to === "ACTIVE") return roles.includes("admin");
  return from === "ACTIVE" && can(roles, "review");
}

// BG name and ARV time, through the dedicated correction operation.
export function canCorrectActivity(roles: readonly AppRole[]): boolean {
  return can(roles, "review");
}

// Adding is allowed to whoever can edit the activity; correcting a Remark or temperature is not.
export function canCorrectRemarkOrTemperature(roles: readonly AppRole[]): boolean {
  return can(roles, "review");
}

export function canReadChangeLog(roles: readonly AppRole[]): boolean {
  return can(roles, "readAudit");
}
