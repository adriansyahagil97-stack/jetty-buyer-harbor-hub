import { describe, expect, it, vi } from "vitest";

const or = vi.fn();
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    or: (filter: string) => {
      or(filter);
      return chain;
    },
    order: () => chain,
    limit: async () => ({ data: [], error: null }),
  };
  return { supabase: { from: () => chain } };
});

import { QueryClient } from "@tanstack/react-query";

import { changeLogQuery } from "@/lib/activity-api";

describe("change log query (Tahap 3, T3-04)", () => {
  it("never puts a crafted id from the address bar into the filter", async () => {
    const client = new QueryClient();
    const rows = await client.fetchQuery(changeLogQuery("x,created_at.gt.2000-01-01"));
    expect(rows).toEqual([]);
    expect(or).not.toHaveBeenCalled();
  });

  it("filters by a real activity id", async () => {
    const id = "6f1c2a8e-4b1d-4c3e-9a7b-2d5e8f0a1b2c";
    await new QueryClient().fetchQuery(changeLogQuery(id));
    expect(or).toHaveBeenCalledWith(
      `row_id.eq.${id},new_data->>activity_id.eq.${id},old_data->>activity_id.eq.${id}`,
    );
  });
});
