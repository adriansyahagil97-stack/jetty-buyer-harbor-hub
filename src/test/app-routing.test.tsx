import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
});

describe("Daily Activity routes", () => {
  const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
  it.each(["/activities", "/activities/new", "/activities/6f1c2d3e-0000-4000-8000-000000000001"])(
    "matches a page for %s",
    (path) => {
      expect(router.matchRoutes(path).at(-1)?.routeId).not.toBe(rootRouteId);
    },
  );
  it("keeps /activities/new apart from the detail page", () => {
    expect(router.matchRoutes("/activities/new").at(-1)?.routeId).toContain("/activities/new");
    expect(router.matchRoutes("/activities/abc").at(-1)?.routeId).toContain("$activityId");
  });
});

describe("About page", () => {
  it("matches a page for /about", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/about").at(-1)?.routeId).toBe("/_authenticated/about");
  });
});
