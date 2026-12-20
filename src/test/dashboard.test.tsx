import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { DashboardPage } from "@/components/dashboard/dashboard-page";
import type { ActivityRow } from "@/lib/activity-api";
import type { EventType } from "@/lib/activities";
import { DASHBOARD_ACTIVITY_LIMIT, summarizeDashboard } from "@/lib/dashboard";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));

// Synthetic test records (data uji), not operational data.
const reference = {
  companies: [
    { id: "c1", code: "BBA", name: "PT. BERAU BARA ABADI" },
    { id: "c2", code: "BC", name: "PT. BERAU COAL" },
  ],
  jetties: [
    { id: "j1", code: "J1", number: 1, name: "JETTY 1" },
    { id: "j2", code: "J2", number: 2, name: "JETTY 2" },
  ],
};
const BBA = { code: "BBA", name: "PT. BERAU BARA ABADI" };
const BC = { code: "BC", name: "PT. BERAU COAL" };
const J1 = { number: 1, code: "J1", name: "JETTY 1" };
const J2 = { number: 2, code: "J2", name: "JETTY 2" };

let seq = 0;
function ev(
  event_type: EventType,
  occurred_at: string,
  extra: { reason?: string; gunung?: number } = {},
) {
  seq += 1;
  return {
    id: `e${seq}`,
    event_type,
    occurred_at,
    reason: extra.reason ?? null,
    gunung: extra.gunung ?? null,
  };
}
function act(id: string, over: Partial<ActivityRow>): ActivityRow {
  return {
    id,
    reference_code: `JF-${id}`,
    nomination_number: "N",
    bg_name: `UJI BG ${id}`,
    tb_name: null,
    arrival_at: "2026-12-17T00:00:00Z",
    status: "ACTIVE",
    data_status: "COMPLETE",
    berthing_code: null,
    created_by: null,
    buyer: BBA,
    jetty: J1,
    events: [],
    ...over,
  };
}

// 19-12-2026 10:00 WITA (UTC+8).
const NOW = new Date("2026-12-19T02:00:00Z");

const rows: ActivityRow[] = [
  act("01", {
    berthing_code: "BBA-12-05",
    data_status: "INCOMPLETE",
    arrival_at: "2026-12-18T14:00:00Z",
    events: [
      ev("ARV", "2026-12-18T14:00:00Z"),
      ev("AS", "2026-12-18T17:00:00Z"),
      ev("COMM", "2026-12-18T17:10:00Z"),
      ev("STOP_LOADING", "2026-12-18T19:00:00Z", { reason: "HUJAN" }),
    ],
  }),
  act("02", {
    buyer: BC,
    jetty: J2,
    arrival_at: "2026-12-19T00:00:00Z",
    events: [ev("ARV", "2026-12-19T00:00:00Z")],
  }),
  act("03", {
    jetty: J2,
    status: "COMPLETED",
    events: [ev("AS", "2026-12-17T02:00:00Z"), ev("CAST_OFF", "2026-12-18T22:00:00Z")],
  }),
  act("04", { buyer: BC, status: "CANCELLED", arrival_at: "2026-12-19T01:00:00Z" }),
];

describe("summarizeDashboard", () => {
  const summary = summarizeDashboard(rows, reference, NOW);

  it("counts active barges and ignores cancelled activities", () => {
    expect(summary.activeCount).toBe(2);
    expect(summary.todayCount).toBe(3);
    expect(summary.incompleteActiveCount).toBe(1);
  });

  it("treats Cast Off as CSOF when counting activities finished today", () => {
    expect(summary.completedTodayCount).toBe(1);
  });

  it("shows a jetty's barge with the phase of its latest recorded event", () => {
    const jetty1 = summary.jetties.find((j) => j.number === 1);
    expect(jetty1?.alongside.map((o) => [o.bgName, o.phase])).toEqual([
      ["UJI BG 01", "Stop Loading"],
    ]);
    expect(jetty1?.waiting).toEqual([]);
  });

  it("lists an arrived barge without A/S as waiting, and never lists a barge after CSOF", () => {
    const jetty2 = summary.jetties.find((j) => j.number === 2);
    expect(jetty2?.alongside).toEqual([]);
    expect(jetty2?.waiting.map((o) => o.bgName)).toEqual(["UJI BG 02"]);
  });

  it("splits activity per company", () => {
    expect(summary.companies).toEqual([
      { code: "BBA", name: "PT. BERAU BARA ABADI", active: 1, today: 2 },
      { code: "BC", name: "PT. BERAU COAL", active: 1, today: 1 },
    ]);
  });

  it("lists the newest events first, keeping the recorded reason", () => {
    expect(summary.recentEvents.map((e) => e.eventType).slice(0, 3)).toEqual([
      "ARV",
      "CAST_OFF",
      "STOP_LOADING",
    ]);
    expect(summary.recentEvents[2]?.reason).toBe("HUJAN");
  });

  it("uses the WITA day: 00:30 WITA counts as today, 23:59 WITA the day before does not", () => {
    const early = summarizeDashboard(
      [act("05", { events: [ev("AS", "2026-12-18T16:30:00Z")] })],
      reference,
      NOW,
    );
    const late = summarizeDashboard(
      [act("06", { events: [ev("AS", "2026-12-18T15:59:00Z")] })],
      reference,
      NOW,
    );
    expect(early.todayCount).toBe(1);
    expect(late.todayCount).toBe(0);
  });

  it("says when the totals only cover the newest activities", () => {
    const many = Array.from({ length: DASHBOARD_ACTIVITY_LIMIT }, (_, i) => act(`m${i}`, {}));
    expect(summarizeDashboard(many, reference, NOW).truncated).toBe(true);
    expect(summary.truncated).toBe(false);
  });
});

function renderDashboard(roles: Parameters<typeof DashboardPage>[0]["roles"], data = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  if (data) {
    client.setQueryData(["activities"], rows);
    client.setQueryData(["activity-reference"], reference);
    client.setQueryData(["review", "open-count"], 2);
    client.setQueryData(["dashboard", "last-message"], {
      receivedAt: "2026-12-19T01:30:00Z",
      status: "APPLIED",
    });
  }
  return render(
    <QueryClientProvider client={client}>
      <DashboardPage name="Uji" roles={roles} />
    </QueryClientProvider>,
  );
}

describe("Dashboard page", () => {
  it("shows the figures worked out from the records, and open reviews to a coordinator", () => {
    renderDashboard(["coordinator"]);
    const active = screen.getByText("Tongkang aktif").parentElement as HTMLElement;
    expect(within(active).getByText("2")).toBeInTheDocument();
    expect(screen.getByText("2 pesan menunggu Review")).toBeInTheDocument();
    expect(screen.getByText("Jetty 1")).toBeInTheDocument();
    // Once as the Jetty 1 phase, once in the recent events list.
    expect(screen.getAllByText("Stop Loading")).toHaveLength(2);
    expect(screen.getByText("19-12-2026 09:30")).toBeInTheDocument();
    expect(screen.getByText("Manual (Muat ulang)")).toBeInTheDocument();
  });

  it("does not show the Review count to Staff", () => {
    renderDashboard(["staff"]);
    expect(screen.queryByText(/menunggu Review/)).not.toBeInTheDocument();
    expect(screen.getByText("Data belum lengkap")).toBeInTheDocument();
  });

  it("shows no operational data to an account without a role", () => {
    renderDashboard([]);
    expect(screen.getByText("Akun Anda belum memiliki peran")).toBeInTheDocument();
    expect(screen.queryByText("Tongkang aktif")).not.toBeInTheDocument();
  });
});
