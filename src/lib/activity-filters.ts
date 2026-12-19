import type { ActivityRow } from "@/lib/activity-api";
import type { ActivityStatus } from "@/lib/activities";

export type ActivitySearch = {
  q?: string;
  company?: string;
  jetty?: string;
  status?: ActivityStatus;
};

export function validateActivitySearch(search: Record<string, unknown>): ActivitySearch {
  const out: ActivitySearch = {};
  const q = search["q"];
  const company = search["company"];
  const jetty = search["jetty"];
  const status = search["status"];
  if (typeof q === "string" && q.trim() !== "") out.q = q.slice(0, 100);
  if (typeof company === "string" && company !== "") out.company = company.slice(0, 20);
  if (typeof jetty === "string" && /^\d{1,4}$/.test(jetty)) out.jetty = jetty;
  if (status === "ACTIVE" || status === "COMPLETED" || status === "CANCELLED") out.status = status;
  return out;
}

export function filterActivities(
  rows: readonly ActivityRow[],
  search: ActivitySearch,
): ActivityRow[] {
  const q = search.q?.trim().toLowerCase() ?? "";
  return rows.filter((row) => {
    if (search.company && row.buyer?.code !== search.company) return false;
    if (search.jetty && String(row.jetty?.number ?? "") !== search.jetty) return false;
    if (search.status && row.status !== search.status) return false;
    if (q === "") return true;
    return [row.bg_name, row.tb_name, row.berthing_code, row.reference_code, row.nomination_number]
      .filter((value): value is string => Boolean(value))
      .some((value) => value.toLowerCase().includes(q));
  });
}
