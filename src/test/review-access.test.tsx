import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ReviewCenter } from "@/components/intake/review-queue";
import type { AppRole } from "@/lib/account";
import { NAVIGATION } from "@/lib/navigation";
import { can } from "@/lib/permissions";
import { Route as ReviewRoute } from "@/routes/_authenticated/review";

// R-2: /review for Staff and Activity Creators explains the restriction and loads no review data.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const calls = { open: 0, decided: 0, activities: 0, reference: 0 };
vi.mock("@/lib/intake/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/intake/intake-api")>()),
  openReviewsQuery: () => ({
    queryKey: ["review", "open"],
    queryFn: async () => {
      calls.open++;
      return [];
    },
  }),
  decidedReviewsQuery: () => ({
    queryKey: ["review", "decided"],
    queryFn: async () => {
      calls.decided++;
      return [];
    },
  }),
}));
vi.mock("@/lib/activity-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/activity-api")>()),
  activitiesQuery: () => ({
    queryKey: ["activities"],
    queryFn: async () => {
      calls.activities++;
      return [];
    },
  }),
  referenceQuery: () => ({
    queryKey: ["reference"],
    queryFn: async () => {
      calls.reference++;
      return { buyers: [], jetties: [] };
    },
  }),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));

const ROLES: { name: string; roles: AppRole[]; allowed: boolean }[] = [
  { name: "Administrator", roles: ["admin"], allowed: true },
  { name: "Coordinator", roles: ["coordinator"], allowed: true },
  { name: "Activity Creator", roles: ["activity_creator"], allowed: false },
  { name: "Staff", roles: ["staff"], allowed: false },
  { name: "no role", roles: [], allowed: false },
];

function renderWithClient(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

async function runLoader(roles: AppRole[]) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["account", "u1"], { email: "", fullName: "", roles });
  const loader = ReviewRoute.options.loader as unknown as (args: {
    context: { queryClient: QueryClient; user: { id: string } };
  }) => Promise<unknown>;
  await loader({ context: { queryClient, user: { id: "u1" } } });
}

describe("Review Queue access by role (R-2)", () => {
  beforeEach(() => {
    calls.open = calls.decided = calls.activities = calls.reference = 0;
  });

  it.each(ROLES.filter((r) => !r.allowed))(
    "$name opening /review sees 'Akses terbatas', not an empty list",
    async ({ roles }) => {
      renderWithClient(<ReviewCenter roles={roles} />);
      expect(screen.getByRole("status").textContent).toContain("Akses terbatas");
      expect(
        screen.getByText(/hanya dapat dibuka oleh Administrator dan Coordinator/),
      ).toBeTruthy();
      expect(screen.queryByText(/Perlu keputusan/)).toBeNull();
      expect(screen.queryByText("Tidak ada yang perlu direview")).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(calls.open + calls.decided).toBe(0);
    },
  );

  it.each(ROLES.filter((r) => r.allowed))("$name sees the queue", async ({ roles }) => {
    renderWithClient(<ReviewCenter roles={roles} />);
    expect(await screen.findByText(/Perlu keputusan \(0\)/)).toBeTruthy();
    expect(screen.queryByText("Akses terbatas")).toBeNull();
    expect(screen.queryByText(/Keputusan hanya dapat diambil/)).toBeNull();
  });

  it.each(ROLES)(
    "route loader for $name loads review data only when allowed",
    async ({ roles, allowed }) => {
      await runLoader(roles);
      expect(calls.open).toBe(allowed ? 1 : 0);
      expect(calls.decided).toBe(allowed ? 1 : 0);
      expect(calls.activities).toBe(allowed ? 1 : 0);
    },
  );

  it("menu: Review Center only for Administrator and Coordinator", () => {
    const item = NAVIGATION.flatMap((group) => group.items).find((entry) => entry.to === "/review");
    expect(item?.needs).toBe("review");
    for (const { roles, allowed } of ROLES) expect(can(roles, "review")).toBe(allowed);
  });
});
