import { describe, expect, it } from "vitest";

import { formatWita, formatWitaDate, formatWitaDateTime } from "@/lib/wita";

describe("Berau time", () => {
  it("shows DD-MM-YYYY and 24-hour time in UTC+8, not UTC or the device time zone", () => {
    expect(formatWitaDateTime("2026-12-16T16:15:00Z")).toBe("17-12-2026 00:15");
    expect(formatWitaDate("2026-12-16T15:59:00Z")).toBe("16-12-2026");
    expect(formatWitaDateTime("2026-12-17T05:30:00Z")).toBe("17-12-2026 13:30");
  });

  it("labels the zone as WITA (BERAU) and never shows Asia/Makassar", () => {
    const text = formatWita("2026-12-16T16:15:00Z");
    expect(text).toBe("Kamis, 17-12-2026 · 00:15 WITA (BERAU)");
    expect(text).not.toContain("Makassar");
  });
});
