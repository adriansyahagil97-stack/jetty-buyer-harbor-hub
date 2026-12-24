import { beforeEach, describe, expect, it, vi } from "vitest";

// Migration 0017: the API no longer hands out profiles.email. These tests pin what the app asks for, so a
// query that would be refused (or would leak addresses) is caught before release.
type Call = { table: string; columns: string };
const state = vi.hoisted(() => ({
  calls: [] as Call[],
  sessionUser: { id: "u1", email: "saya@example.test" } as { id: string; email?: string } | null,
  rows: {} as Record<string, unknown>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string, columns: string) => {
    const result = { data: state.rows[table] ?? null, error: null };
    const chain: Record<string, unknown> = {
      eq: () => chain,
      neq: () => chain,
      in: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: () => Promise.resolve(result),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve),
    };
    state.calls.push({ table, columns });
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => ({ select: (columns: string) => builder(table, columns) }),
      auth: {
        getSession: () =>
          Promise.resolve({
            data: { session: state.sessionUser ? { user: state.sessionUser } : null },
          }),
      },
    },
  };
});

import { accountQuery } from "@/lib/account";
import { decidedReviewsQuery } from "@/lib/intake/intake-api";

const run = <T>(options: { queryFn?: unknown }) =>
  (options.queryFn as (context: unknown) => Promise<T>)({});

beforeEach(() => {
  state.calls = [];
  state.sessionUser = { id: "u1", email: "saya@example.test" };
  state.rows = {};
});

describe("No e-mail address is asked from profiles", () => {
  it("account: name from profiles, own address from the login session", async () => {
    state.rows = { profiles: { full_name: "[UJI] Saya" }, user_roles: [{ role: "staff" }] };
    const account = await run<{ email: string; fullName: string; roles: string[] }>(
      accountQuery("u1"),
    );
    expect(account).toEqual({
      email: "saya@example.test",
      fullName: "[UJI] Saya",
      roles: ["staff"],
    });
    const profileCall = state.calls.find((call) => call.table === "profiles");
    expect(profileCall?.columns).toBe("full_name");
  });

  it("account: no address taken from a session of someone else", async () => {
    state.sessionUser = { id: "other", email: "lain@example.test" };
    state.rows = { profiles: { full_name: "" }, user_roles: [] };
    const account = await run<{ email: string }>(accountQuery("u1"));
    expect(account.email).toBe("");
  });

  it("review history: decider names only, never the address as a fallback", async () => {
    state.rows = {
      review_tasks: [
        { id: "r1", status: "RESOLVED", resolved_by: "c1" },
        { id: "r2", status: "REJECTED", resolved_by: "c2" },
      ],
      profiles: [
        { id: "c1", full_name: "[UJI] Koordinator" },
        { id: "c2", full_name: "  " },
      ],
    };
    const rows = await run<{ id: string; decided_by_name: string | null }[]>(decidedReviewsQuery());
    expect(rows.map((row) => row.decided_by_name)).toEqual(["[UJI] Koordinator", null]);
    const profileCall = state.calls.find((call) => call.table === "profiles");
    expect(profileCall?.columns).toBe("id, full_name");
  });

  it("no query of these two asks for the email column", async () => {
    state.rows = {
      profiles: { full_name: "x" },
      user_roles: [],
      review_tasks: [{ id: "r", resolved_by: "c" }],
    };
    await run(accountQuery("u1"));
    state.rows = { review_tasks: [{ id: "r", resolved_by: "c" }], profiles: [] };
    await run(decidedReviewsQuery());
    expect(state.calls.filter((call) => call.table === "profiles").length).toBe(2);
    expect(state.calls.some((call) => /email|\*/.test(call.columns))).toBe(false);
  });
});
