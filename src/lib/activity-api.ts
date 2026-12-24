import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import { UUID_RE } from "@/lib/device/protocol";
import {
  activityErrorMessage,
  type ActivityEvent,
  type ActivityFormValues,
  type ActivityStatus,
  type EventFormValues,
} from "@/lib/activities";

// The generated database types (src/integrations/supabase/types.ts) were produced before migration
// 0004 and know nothing about the new columns and functions. This module therefore uses an untyped
// view of the same client. Once Lovable regenerates types.ts after applying 0004, the casts here can
// be replaced with the generated types; nothing else depends on them.
const db = supabase as unknown as SupabaseClient;

export class ActivityApiError extends Error {}

// The chronology refusals of migration 0013 carry which events are in the way; show them too.
const CHRONOLOGY_CODES =
  /HCI_IDS_SEBELUM_AS|HCI_IDS_SESUDAH_COMM|AS_KOREKSI_KONFLIK|AUTO_TIDAK_SESUAI_AS/;
function fail(error: { message: string; details?: string | null }): never {
  const extra = CHRONOLOGY_CODES.test(error.message) && error.details ? ` (${error.details})` : "";
  throw new ActivityApiError(activityErrorMessage(error.message) + extra);
}

// ---------- reference data ----------
export type CompanyOption = { id: string; code: string; name: string };
export type JettyOption = { id: string; code: string; number: number; name: string };

export const referenceQuery = () =>
  queryOptions({
    queryKey: ["activity-reference"],
    queryFn: async () => {
      const [companies, jetties] = await Promise.all([
        db.from("buyers").select("id, code, name, is_active").eq("is_active", true).order("code"),
        db
          .from("jetties")
          .select("id, code, number, name, is_active")
          .eq("is_active", true)
          .order("number"),
      ]);
      if (companies.error) fail(companies.error);
      if (jetties.error) fail(jetties.error);
      return {
        companies: (companies.data ?? []) as CompanyOption[],
        jetties: (jetties.data ?? []) as JettyOption[],
      };
    },
  });

// ---------- list ----------
export type ActivityRow = {
  id: string;
  reference_code: string;
  nomination_number: string;
  bg_name: string;
  tb_name: string | null;
  arrival_at: string;
  status: ActivityStatus;
  data_status: "INCOMPLETE" | "COMPLETE";
  berthing_code: string | null;
  created_by: string | null;
  buyer: { code: string; name: string } | null;
  jetty: { number: number; code: string; name: string } | null;
  events: Pick<ActivityEvent, "id" | "event_type" | "occurred_at" | "reason" | "gunung">[];
};

const ACTIVITY_COLUMNS =
  "id, reference_code, nomination_number, bg_name, tb_name, arrival_at, status, data_status, berthing_code, created_by, buyer:buyers(code, name), jetty:jetties!activities_current_jetty_id_fkey(number, code, name)";

export const activitiesQuery = () =>
  queryOptions({
    queryKey: ["activities"],
    queryFn: async () => {
      const { data, error } = await db
        .from("activities")
        .select(
          `${ACTIVITY_COLUMNS}, events:activity_events(id, event_type, occurred_at, reason, gunung)`,
        )
        .order("arrival_at", { ascending: false })
        .limit(500);
      if (error) fail(error);
      return (data ?? []) as unknown as ActivityRow[];
    },
  });

// ---------- detail ----------
export type RemarkRow = {
  id: string;
  occurred_at: string | null;
  line_text: string;
  line_order: number;
};
export type TemperatureRow = { id: string; label: string; value_raw: string };
export type JettyHistoryRow = {
  id: string;
  moved_at: string;
  jetty: { number: number; code: string } | null;
};
export type ActivityDetail = {
  activity: ActivityRow;
  events: ActivityEvent[];
  remarks: RemarkRow[];
  temperatures: TemperatureRow[];
  cob: string | null;
  draft: { fwd: string | null; md: string | null; aft: string | null } | null;
  jettyHistory: JettyHistoryRow[];
};

export const activityDetailQuery = (id: string) =>
  queryOptions({
    queryKey: ["activity", id],
    queryFn: async (): Promise<ActivityDetail | null> => {
      const [activity, events, remarks, temperatures, cargo, draft, history] = await Promise.all([
        db.from("activities").select(ACTIVITY_COLUMNS).eq("id", id).maybeSingle(),
        db
          .from("activity_events")
          .select(
            "id, activity_id, event_type, occurred_at, source, reason, gunung, source_text, source_occurred_at",
          )
          .eq("activity_id", id)
          .order("occurred_at"),
        db
          .from("activity_remarks")
          .select("id, occurred_at, line_text, line_order")
          .eq("activity_id", id)
          .order("occurred_at", { nullsFirst: false })
          .order("line_order"),
        db
          .from("activity_temperatures")
          .select("id, label, value_raw")
          .eq("activity_id", id)
          .order("label"),
        db
          .from("activity_cargo_data")
          .select("cob_raw")
          .eq("activity_id", id)
          .eq("is_current", true)
          .maybeSingle(),
        db
          .from("activity_draft_surveys")
          .select("fwd_raw, md_raw, aft_raw")
          .eq("activity_id", id)
          .eq("is_current", true)
          .maybeSingle(),
        db
          .from("activity_jetty_history")
          .select("id, moved_at, jetty:jetties(number, code)")
          .eq("activity_id", id)
          .order("moved_at"),
      ]);
      for (const result of [activity, events, remarks, temperatures, cargo, draft, history])
        if (result.error) fail(result.error);
      if (!activity.data) return null;
      const draftRow = draft.data as {
        fwd_raw: string | null;
        md_raw: string | null;
        aft_raw: string | null;
      } | null;
      return {
        activity: { ...(activity.data as unknown as ActivityRow), events: [] },
        events: (events.data ?? []) as unknown as ActivityEvent[],
        remarks: (remarks.data ?? []) as unknown as RemarkRow[],
        temperatures: (temperatures.data ?? []) as unknown as TemperatureRow[],
        cob: (cargo.data as { cob_raw: string } | null)?.cob_raw ?? null,
        draft: draftRow
          ? { fwd: draftRow.fwd_raw, md: draftRow.md_raw, aft: draftRow.aft_raw }
          : null,
        jettyHistory: (history.data ?? []) as unknown as JettyHistoryRow[],
      };
    },
  });

export type ChangeLogRow = {
  id: string;
  table_name: string;
  action: string;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  actor_id: string | null;
  created_at: string;
};

// Readable only by Administrator and Coordinator (database rule).
export const changeLogQuery = (id: string) =>
  queryOptions({
    queryKey: ["activity-log", id],
    queryFn: async () => {
      // The id comes from the address bar and is put inside a filter expression: only a real id may
      // go there, so a crafted link cannot change the filter (security audit Tahap 3, T3-04).
      if (!UUID_RE.test(id)) return [];
      const { data, error } = await db
        .from("audit_logs")
        .select("id, table_name, action, old_data, new_data, actor_id, created_at")
        .or(`row_id.eq.${id},new_data->>activity_id.eq.${id},old_data->>activity_id.eq.${id}`)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) fail(error);
      return (data ?? []) as unknown as ChangeLogRow[];
    },
  });

// ---------- writes ----------
async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await db.rpc(name, args);
  if (error) fail(error);
  return data;
}

export async function createActivity(values: ActivityFormValues): Promise<string> {
  const id = await rpc("create_activity", {
    p_buyer_id: values.buyerId,
    p_bg_name: values.bgName,
    p_tb_name: values.tbName,
    p_arrival_at: values.arrivalAt,
    p_jetty_id: values.jettyId,
    p_berthing_code: null, // the berthing number is allocated by the database at A/S
    p_message_id: null,
    p_source: "MANUAL",
    p_source_text: null,
  });
  return String(id);
}

export const addEvent = (activityId: string, v: EventFormValues) =>
  rpc("add_activity_event", {
    p_activity_id: activityId,
    p_event_type: v.type,
    p_occurred_at: v.occurredAt,
    p_reason: v.reason,
    p_gunung: v.gunung,
    p_source_text: v.sourceText,
  });

export const updateEvent = (eventId: string, v: EventFormValues) =>
  rpc("update_activity_event", {
    p_event_id: eventId,
    p_occurred_at: v.occurredAt,
    p_reason: v.reason,
    p_gunung: v.gunung,
    p_source_text: v.sourceText,
  });

export const deleteEvent = (eventId: string) =>
  rpc("delete_activity_event", { p_event_id: eventId });
export const setStatus = (activityId: string, status: ActivityStatus) =>
  rpc("set_activity_status", { p_activity_id: activityId, p_status: status });
export const correctActivity = (
  activityId: string,
  bgName: string,
  arrivalAt: string,
  reason: string,
) =>
  rpc("correct_activity", {
    p_activity_id: activityId,
    p_bg_name: bgName,
    p_arrival_at: arrivalAt,
    p_reason: reason,
  });
export const fillTb = (activityId: string, tbName: string) =>
  rpc("fill_activity_gaps", {
    p_activity_id: activityId,
    p_tb_name: tbName,
    p_berthing_code: null,
  });
export const saveCargo = (activityId: string, cob: string) =>
  rpc("save_cargo", { p_activity_id: activityId, p_cob_raw: cob, p_message_id: null });
export const saveDraft = (activityId: string, fwd: string, md: string, aft: string) =>
  rpc("save_draft_survey", {
    p_activity_id: activityId,
    p_fwd: fwd || null,
    p_md: md || null,
    p_aft: aft || null,
    p_message_id: null,
  });

export async function addRemark(
  activityId: string,
  userId: string,
  lineText: string,
  occurredAt: string | null,
) {
  const { error } = await db.from("activity_remarks").insert({
    activity_id: activityId,
    line_text: lineText,
    occurred_at: occurredAt,
    created_by: userId,
  });
  if (error) fail(error);
}
export async function updateRemark(id: string, lineText: string, occurredAt: string | null) {
  const { data, error } = await db
    .from("activity_remarks")
    .update({ line_text: lineText, occurred_at: occurredAt })
    .eq("id", id)
    .select("id");
  if (error) fail(error);
  if (!data || data.length === 0) throw new ActivityApiError(activityErrorMessage("FORBIDDEN"));
}
export async function deleteRemark(id: string) {
  const { data, error } = await db.from("activity_remarks").delete().eq("id", id).select("id");
  if (error) fail(error);
  if (!data || data.length === 0) throw new ActivityApiError(activityErrorMessage("FORBIDDEN"));
}
export async function addTemperature(activityId: string, label: string, value: string) {
  const { error } = await db
    .from("activity_temperatures")
    .insert({ activity_id: activityId, label, value_raw: value });
  if (error) fail(error);
}
export async function updateTemperature(id: string, label: string, value: string) {
  const { data, error } = await db
    .from("activity_temperatures")
    .update({ label, value_raw: value })
    .eq("id", id)
    .select("id");
  if (error) fail(error);
  if (!data || data.length === 0) throw new ActivityApiError(activityErrorMessage("FORBIDDEN"));
}
export async function deleteTemperature(id: string) {
  const { data, error } = await db.from("activity_temperatures").delete().eq("id", id).select("id");
  if (error) fail(error);
  if (!data || data.length === 0) throw new ActivityApiError(activityErrorMessage("FORBIDDEN"));
}
