import { describe, expect, it } from "vitest";

import type { AppRole } from "@/lib/account";
import { breadcrumbFor, menuFor } from "@/lib/navigation";
import { can } from "@/lib/permissions";

const labels = (roles: AppRole[]) => menuFor(roles).flatMap((group) => group.items.map((item) => item.label));

describe("Role permissions", () => {
  it("lets every role view, and an account without a role see nothing", () => {
    for (const role of ["admin", "coordinator", "activity_creator", "staff"] as const)
      expect(can([role], "view")).toBe(true);
    expect(can([], "view")).toBe(false);
  });

  it("lets only the Administrator edit master data and administer", () => {
    expect(can(["admin"], "manageMaster")).toBe(true);
    expect(can(["admin"], "administer")).toBe(true);
    for (const role of ["coordinator", "activity_creator", "staff"] as const) {
      expect(can([role], "manageMaster")).toBe(false);
      expect(can([role], "administer")).toBe(false);
    }
  });

  it("lets Administrator, Coordinator and Activity Creator operate, but not Staff", () => {
    expect(can(["admin"], "operate")).toBe(true);
    expect(can(["coordinator"], "operate")).toBe(true);
    expect(can(["activity_creator"], "operate")).toBe(true);
    expect(can(["staff"], "operate")).toBe(false);
  });

  it("lets only Administrator and Coordinator resolve reviews and read the change history", () => {
    for (const capability of ["review", "readAudit"] as const) {
      expect(can(["admin"], capability)).toBe(true);
      expect(can(["coordinator"], capability)).toBe(true);
      expect(can(["activity_creator"], capability)).toBe(false);
      expect(can(["staff"], capability)).toBe(false);
    }
  });

  it("adds up the permissions of a person holding several roles", () => {
    expect(can(["staff", "coordinator"], "review")).toBe(true);
  });
});

describe("Menu by role", () => {
  it("shows an account without a role only Beranda", () => {
    expect(labels([])).toEqual(["Beranda"]);
  });

  it("shows Staff the operational and master lists, without message intake, review or administration", () => {
    expect(labels(["staff"])).toEqual(["Beranda", "Aktivitas", "Rencana Kedatangan", "Perusahaan", "Jetty"]);
  });

  it("shows the Coordinator the Review Queue and Audit Log, but not Pengguna or Pengaturan", () => {
    const menu = labels(["coordinator"]);
    expect(menu).toContain("Review Queue");
    expect(menu).toContain("Audit Log");
    expect(menu).not.toContain("Pengguna");
    expect(menu).not.toContain("Pengaturan");
    expect(menu).not.toContain("Perangkat Penerima");
  });

  it("shows the Administrator everything and never the word Buyer", () => {
    const menu = labels(["admin"]);
    expect(menu).toHaveLength(11);
    expect(menu).toContain("Perangkat Penerima");
    expect(menu).not.toContain("Buyer");
  });

  it("names where a page sits", () => {
    expect(breadcrumbFor("/dashboard")).toEqual(["Beranda"]);
    expect(breadcrumbFor("/master/buyers")).toEqual(["Data Master", "Perusahaan"]);
    expect(breadcrumbFor("/master/jetties/")).toEqual(["Data Master", "Jetty"]);
  });
});
