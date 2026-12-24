import { describe, expect, it } from "vitest";

import {
  eventTypeLabel,
  firstLine,
  isNonOperational,
  itemSummary,
  normName,
  resultSummary,
  suggestedActivityId,
} from "@/lib/intake/display";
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

  it("calls a processed message without any event not operational, and nothing else", () => {
    const none = { applied: 0, duplicates: 0, reviews: 0 };
    expect(isNonOperational("PROCESSED", none)).toBe(true);
    expect(isNonOperational("PROCESSED", { ...none, applied: 1 })).toBe(false);
    expect(isNonOperational("PROCESSED", { ...none, duplicates: 1 })).toBe(false);
    expect(isNonOperational("NEEDS_REVIEW", { ...none, reviews: 1 })).toBe(false);
    expect(isNonOperational("FAILED", null)).toBe(false);
    expect(isNonOperational("PROCESSED", null)).toBe(false);
    expect(isNonOperational("RECEIVED", none)).toBe(false);
  });

  it("shows the first meaningful line, skipping a lone [UJI] tag", () => {
    expect(firstLine("[UJI]\n\n*JETTY 1*\nBG X")).toBe("*JETTY 1*");
    expect(firstLine("a".repeat(100), 10)).toBe(`${"a".repeat(9)}…`);
  });
});

describe("intake pages in the menu", () => {
  it("opens Incoming Messages to operators and Review Center to reviewers", () => {
    const creator = menuFor(["activity_creator"]).flatMap((group) => group.items);
    expect(creator.find((item) => item.label === "Incoming Messages")?.to).toBe("/intake");
    expect(creator.find((item) => item.label === "Review Center")).toBeUndefined();
    const coordinator = menuFor(["coordinator"]).flatMap((group) => group.items);
    expect(coordinator.find((item) => item.label === "Review Center")?.to).toBe("/review");
  });

  it("has breadcrumbs for both pages", () => {
    expect(breadcrumbFor("/intake")).toEqual(["Automation & Validation", "Incoming Messages"]);
    expect(breadcrumbFor("/review")).toEqual(["Automation & Validation", "Review Center"]);
  });
});

describe("Review Queue helpers", () => {
  it("normalises barge names like the database", () => {
    expect(normName("BG. Uji-BG 01")).toBe("UJI BG 01");
    expect(normName("tb uji tb 02")).toBe("UJI TB 02");
  });

  it("summarises what was read, saying when the date is missing", () => {
    expect(
      itemSummary({ time: "10:15", date: "2026-12-19", bg: "UJI BG 01", reason: "hujan" }),
    ).toBe("jam 10:15, tanggal 19-12-2026, BG UJI BG 01, alasan hujan");
    expect(itemSummary({ time: "11:00", date: null, gunung: 2 })).toBe(
      "jam 11:00, tanggal tidak tertulis, Gunung 2",
    );
  });

  it("suggests an activity only when it is clear", () => {
    const acts = [
      { id: "a", bg_name: "UJI BG 01", status: "ACTIVE" },
      { id: "b", bg_name: "UJI BG 01", status: "COMPLETED" },
      { id: "c", bg_name: "UJI BG 02", status: "ACTIVE" },
    ];
    const base = { activity_id: null, candidate_activity_ids: [], proposed_item: null };
    expect(suggestedActivityId({ ...base, activity_id: "x" }, acts)).toBe("x");
    expect(suggestedActivityId({ ...base, candidate_activity_ids: ["c"] }, acts)).toBe("c");
    expect(suggestedActivityId({ ...base, candidate_activity_ids: ["a", "c"] }, acts)).toBeNull();
    expect(suggestedActivityId({ ...base, proposed_item: { bg: "bg uji bg 01" } }, acts)).toBe("a");
    expect(suggestedActivityId({ ...base, proposed_item: { bg: "UJI BG 09" } }, acts)).toBeNull();
  });
});
