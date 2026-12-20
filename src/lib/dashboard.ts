import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import type { ActivityRow, CompanyOption, JettyOption } from "@/lib/activity-api";
import { normalizeEventType, type EventType } from "@/lib/activities";
import { formatWitaDate } from "@/lib/wita";

// Dashboard figures are worked out only from records the database returned: nothing is estimated,
// and a jetty's state is the latest event actually recorded for the barge at it.

// The activity list query returns at most this many activities (newest first).
export const DASHBOARD_ACTIVITY_LIMIT = 500;

export type JettyPhase =
  "Tiba" | "Sandar" | "Loading" | "Stop Loading" | "Selesai muat" | "Lepas sandar";

const PHASE_BY_EVENT: Record<EventType, JettyPhase> = {
  ARV: "Tiba",
  AS: "Sandar",
  HCI_IDS: "Sandar",
  COMM: "Loading",
  CONTINUE_LOADING: "Loading",
  STOP_LOADING: "Stop Loading",
  COMP: "Selesai muat",
  FINAL_DRAFT: "Selesai muat",
  CSOF: "Lepas sandar",
  CAST_OFF: "Lepas sandar",
};

export type JettyOccupant = {
  activityId: string;
  bgName: string;
  tbName: string | null;
  companyCode: string | null;
  berthingCode: string | null;
  phase: JettyPhase;
  since: string;
};

export type JettyStatus = {
  number: number;
  name: string;
  // Barges that are alongside (A/S recorded, no CSOF yet).
  alongside: JettyOccupant[];
  // Barges assigned to the jetty that have arrived but are not alongside yet.
  waiting: JettyOccupant[];
};

export type RecentEvent = {
  id: string;
  activityId: string;
  eventType: EventType;
  occurredAt: string;
  bgName: string;
  companyCode: string | null;
  jettyNumber: number | null;
  reason: string | null;
  gunung: number | null;
};

export type CompanySummary = { code: string; name: string; active: number; today: number };

export type DashboardSummary = {
  activeCount: number;
  todayCount: number;
  completedTodayCount: number;
  incompleteActiveCount: number;
  companies: CompanySummary[];
  jetties: JettyStatus[];
  recentEvents: RecentEvent[];
  // True when the list reached the query limit, so totals cover only the newest activities.
  truncated: boolean;
};

function sameWitaDay(a: string | Date, b: string | Date): boolean {
  return formatWitaDate(a) === formatWitaDate(b);
}

function byTime(a: { occurred_at: string }, b: { occurred_at: string }): number {
  return new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime();
}

function hasEvent(row: ActivityRow, type: EventType): boolean {
  const wanted = normalizeEventType(type);
  return row.events.some((event) => normalizeEventType(event.event_type) === wanted);
}

function occupant(row: ActivityRow): JettyOccupant {
  const latest = [...row.events].sort(byTime).at(-1);
  return {
    activityId: row.id,
    bgName: row.bg_name,
    tbName: row.tb_name,
    companyCode: row.buyer?.code ?? null,
    berthingCode: row.berthing_code,
    phase: latest ? PHASE_BY_EVENT[latest.event_type] : "Tiba",
    since: latest?.occurred_at ?? row.arrival_at,
  };
}

// "Today" is the WITA operational day (00:00–24:00 Berau time) that contains `now`.
export function summarizeDashboard(
  rows: readonly ActivityRow[],
  reference: { companies: readonly CompanyOption[]; jetties: readonly JettyOption[] },
  now: Date,
  recentLimit = 8,
): DashboardSummary {
  const live = rows.filter((row) => row.status !== "CANCELLED");
  const active = live.filter((row) => row.status === "ACTIVE");
  const touchedToday = (row: ActivityRow) =>
    sameWitaDay(row.arrival_at, now) || row.events.some((e) => sameWitaDay(e.occurred_at, now));
  const completedToday = (row: ActivityRow) =>
    row.events.some(
      (e) => normalizeEventType(e.event_type) === "CSOF" && sameWitaDay(e.occurred_at, now),
    );

  const companies = reference.companies.map((company) => ({
    code: company.code,
    name: company.name,
    active: active.filter((row) => row.buyer?.code === company.code).length,
    today: live.filter((row) => row.buyer?.code === company.code && touchedToday(row)).length,
  }));

  const jetties = reference.jetties.map((jetty) => {
    const here = active.filter(
      (row) => row.jetty?.number === jetty.number && !hasEvent(row, "CSOF"),
    );
    return {
      number: jetty.number,
      name: jetty.name,
      alongside: here.filter((row) => hasEvent(row, "AS")).map(occupant),
      waiting: here.filter((row) => !hasEvent(row, "AS")).map(occupant),
    };
  });

  const recentEvents = live
    .flatMap((row) =>
      row.events.map((event) => ({
        id: event.id,
        activityId: row.id,
        eventType: event.event_type,
        occurredAt: event.occurred_at,
        bgName: row.bg_name,
        companyCode: row.buyer?.code ?? null,
        jettyNumber: row.jetty?.number ?? null,
        reason: event.reason,
        gunung: event.gunung,
      })),
    )
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, recentLimit);

  return {
    activeCount: active.length,
    todayCount: live.filter(touchedToday).length,
    completedTodayCount: live.filter(completedToday).length,
    incompleteActiveCount: active.filter((row) => row.data_status === "INCOMPLETE").length,
    companies,
    jetties,
    recentEvents,
    truncated: rows.length >= DASHBOARD_ACTIVITY_LIMIT,
  };
}

// Newest message the intake received, for the "System Health" card.
export type LastMessage = { receivedAt: string; status: string } | null;

// Untyped view of the client: the generated types predate the intake tables (see activity-api.ts).
const db = supabase as unknown as SupabaseClient;

export const lastMessageQuery = queryOptions({
  queryKey: ["dashboard", "last-message"],
  queryFn: async (): Promise<LastMessage> => {
    const { data, error } = await db
      .from("incoming_messages")
      .select("received_at, processing_status")
      .order("received_at", { ascending: false })
      .limit(1);
    if (error) throw new Error("Pesan terakhir gagal dimuat.");
    const row = (data as { received_at: string; processing_status: string }[] | null)?.[0];
    return row ? { receivedAt: row.received_at, status: row.processing_status } : null;
  },
  staleTime: 60_000,
});

// Short names for compact lists; CSOF is the report wording for Cast Off.
export const EVENT_SHORT: Record<EventType, string> = {
  ARV: "ARV",
  AS: "A/S",
  HCI_IDS: "HCI & IDS",
  COMM: "COMM",
  STOP_LOADING: "Stop Loading",
  CONTINUE_LOADING: "Continue Loading",
  COMP: "COMP",
  FINAL_DRAFT: "Final Draft",
  CSOF: "CSOF",
  CAST_OFF: "CSOF",
};
