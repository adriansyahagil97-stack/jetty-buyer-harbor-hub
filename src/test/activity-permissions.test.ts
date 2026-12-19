import { describe, expect, it } from "vitest";

import type { AppRole } from "@/lib/account";
import {
  canChangeStatus,
  canCorrectActivity,
  canCorrectRemarkOrTemperature,
  canCreateActivity,
  canEditActivity,
  canEditEvents,
  canReadChangeLog,
} from "@/lib/activity-permissions";

const ME = "u1";
const mine = { userId: ME, createdBy: ME };
const theirs = { userId: ME, createdBy: "someone-else" };
const ROLES: AppRole[] = ["admin", "coordinator", "activity_creator", "staff"];

describe("activity permissions", () => {
  it("lets Administrator, Coordinator and Activity Creator create; not Staff", () => {
    expect(ROLES.map((r) => canCreateActivity([r]))).toEqual([true, true, true, false]);
    expect(canCreateActivity([])).toBe(false);
  });

  it("lets Administrator and Coordinator edit any activity", () => {
    for (const role of ["admin", "coordinator"] as const) {
      expect(canEditActivity([role], theirs)).toBe(true);
      expect(canEditEvents([role], theirs, "COMPLETED")).toBe(true);
    }
  });

  it("lets an Activity Creator edit only their own, and only while it is active", () => {
    expect(canEditActivity(["activity_creator"], mine)).toBe(true);
    expect(canEditActivity(["activity_creator"], theirs)).toBe(false);
    expect(canEditActivity(["activity_creator"], { userId: ME, createdBy: null })).toBe(false);
    expect(canEditEvents(["activity_creator"], mine, "ACTIVE")).toBe(true);
    expect(canEditEvents(["activity_creator"], mine, "COMPLETED")).toBe(false);
  });

  it("keeps Staff read-only", () => {
    expect(canEditActivity(["staff"], mine)).toBe(false);
    expect(canEditEvents(["staff"], mine, "ACTIVE")).toBe(false);
  });

  it("lets Administrator and Coordinator close, and only the Administrator reopen", () => {
    for (const to of ["COMPLETED", "CANCELLED"] as const) {
      expect(canChangeStatus(["admin"], "ACTIVE", to)).toBe(true);
      expect(canChangeStatus(["coordinator"], "ACTIVE", to)).toBe(true);
      expect(canChangeStatus(["activity_creator"], "ACTIVE", to)).toBe(false);
      expect(canChangeStatus(["staff"], "ACTIVE", to)).toBe(false);
      expect(canChangeStatus(["admin"], to, "ACTIVE")).toBe(true);
      expect(canChangeStatus(["coordinator"], to, "ACTIVE")).toBe(false);
    }
    expect(canChangeStatus(["admin"], "COMPLETED", "CANCELLED")).toBe(false);
    expect(canChangeStatus(["admin"], "ACTIVE", "ACTIVE")).toBe(false);
  });

  it("restricts BG/ARV corrections and Remark/temperature corrections to Administrator and Coordinator", () => {
    expect(ROLES.map((r) => canCorrectActivity([r]))).toEqual([true, true, false, false]);
    expect(ROLES.map((r) => canCorrectRemarkOrTemperature([r]))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("shows the change history only to Administrator and Coordinator", () => {
    expect(ROLES.map((r) => canReadChangeLog([r]))).toEqual([true, true, false, false]);
  });
});
