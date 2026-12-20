import { describe, expect, it } from "vitest";

import { filterActivities, validateActivitySearch } from "@/lib/activity-filters";
import type { ActivityRow } from "@/lib/activity-api";
import { breadcrumbFor, menuFor } from "@/lib/navigation";

function row(over: Partial<ActivityRow>): ActivityRow {
  return {
    id: "1",
    reference_code: "JF-BBA-J2-20261219-0001",
    nomination_number: "NOM-BBA-202612-001",
    bg_name: "BG ONE",
    tb_name: "TB ALPHA",
    arrival_at: "2026-12-19T08:00:00Z",
    status: "ACTIVE",
    data_status: "INCOMPLETE",
    berthing_code: "BBA-12-28",
    created_by: null,
    buyer: { code: "BBA", name: "PT. BERAU BARA ABADI" },
    jetty: { number: 2, code: "J2", name: "JETTY 2" },
    events: [],
    ...over,
  };
}

const rows = [
  row({}),
  row({
    id: "2",
    reference_code: "JF-BC-J1-20261219-0001",
    bg_name: "BG TWO",
    tb_name: null,
    berthing_code: "BC-12-04",
    buyer: { code: "BC", name: "PT. BERAU COAL" },
    jetty: { number: 1, code: "J1", name: "JETTY 1" },
    status: "COMPLETED",
  }),
];

describe("activity list filters", () => {
  it("searches BG, TB, berthing code and reference code", () => {
    expect(filterActivities(rows, { q: "two" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterActivities(rows, { q: "alpha" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterActivities(rows, { q: "bba-12-28" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterActivities(rows, { q: "jf-bba" }).map((r) => r.id)).toEqual(["1"]);
  });
  it("filters by company, jetty and status", () => {
    expect(filterActivities(rows, { company: "BC" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterActivities(rows, { jetty: "2" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterActivities(rows, { status: "COMPLETED" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterActivities(rows, { company: "BBA", status: "COMPLETED" })).toEqual([]);
  });
  it("keeps only valid search parameters from the address", () => {
    expect(
      validateActivitySearch({ q: " x ", status: "ACTIVE", jetty: "2", company: "BC", junk: 1 }),
    ).toEqual({
      q: " x ",
      status: "ACTIVE",
      jetty: "2",
      company: "BC",
    });
    expect(validateActivitySearch({ status: "HACKED", jetty: "abc", q: "  " })).toEqual({});
  });
});

describe("activity navigation", () => {
  it("links the Barge Activities menu entry to the page for every role", () => {
    for (const role of ["admin", "coordinator", "activity_creator", "staff"] as const) {
      const item = menuFor([role])
        .flatMap((g) => g.items)
        .find((i) => i.label === "Barge Activities");
      expect(item?.to).toBe("/activities");
    }
  });
  it("builds breadcrumbs for the activity pages", () => {
    expect(breadcrumbFor("/activities")).toEqual(["Operational Data", "Barge Activities"]);
    expect(breadcrumbFor("/activities/new")).toEqual([
      "Operational Data",
      "Barge Activities",
      "Baru",
    ]);
    expect(breadcrumbFor("/activities/abc")).toEqual([
      "Operational Data",
      "Barge Activities",
      "Detail",
    ]);
  });
});
