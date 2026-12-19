import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

// Number of review items still waiting for a decision; counted by the database.
export const openReviewCountQuery = queryOptions({
  queryKey: ["review", "open-count"],
  queryFn: async (): Promise<number> => {
    const { count, error } = await supabase
      .from("review_tasks")
      .select("id", { count: "exact", head: true })
      .eq("status", "OPEN");
    if (error) throw new Error(error.message || "Jumlah review gagal dimuat.");
    return count ?? 0;
  },
  staleTime: 60_000,
});
