import { describe, expect, it } from "vitest";

import { eventTypeLabel, firstLine, resultSummary } from "@/lib/intake/display";
import { breadcrumbFor, menuFor } from "@/lib/navigation";

describe("intake display", () => {
  it("names events the same way as the activity page", () => {
    expect(eventTypeLabel("AS")).toBe("Alongside (A/S)");
    expect(eventTypeLabel("UNKNOWN")).toBe("Kejadian tidak dikenali");
    expect(eventTypeLabel(null)).toBe("Kejadian tidak dikenali");
  });

  it("summarises a result in plain words", () => {
    expect(resultSummary({ applied: 2, duplicates: 1, reviews: 1 })).toBe(
      "2 tercatat · 1 duplikat · 1 perlu review",
    );
    expect(resultSummary({ applied: 0, duplicates: 0, reviews: 0 })).toBe("Tidak ada kejadian");
  });

  it("shows the first meaningful line, skipping a lone [UJI] tag", () => {
    expect(firstLine("[UJI]\n\n*JETTY 1*\nBG X")).toBe("*JETTY 1*");
    expect(firstLine("a".repeat(100), 10)).toBe(`${"a".repeat(9)}…`);
  });
});

describe("intake pages in the menu", () => {
  it("opens Pesan Masuk to operators and Review Queue to reviewers", () => {
    const creator = menuFor(["activity_creator"]).flatMap((group) => group.items);
    expect(creator.find((item) => item.label === "Pesan Masuk")?.to).toBe("/intake");
    expect(creator.find((item) => item.label === "Review Queue")).toBeUndefined();
    const coordinator = menuFor(["coordinator"]).flatMap((group) => group.items);
    expect(coordinator.find((item) => item.label === "Review Queue")?.to).toBe("/review");
  });

  it("has breadcrumbs for both pages", () => {
    expect(breadcrumbFor("/intake")).toEqual(["Operasional", "Pesan Masuk"]);
    expect(breadcrumbFor("/review")).toEqual(["Operasional", "Review Queue"]);
  });
});
