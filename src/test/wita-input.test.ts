import { describe, expect, it } from "vitest";

import {
  addMinutes,
  formatWitaDate,
  formatWitaTime,
  formatWitaWeekdayDate,
  parseWitaInput,
  toWitaInputValue,
} from "@/lib/wita";

describe("WITA input helpers", () => {
  it("reads typed text as Berau time (UTC+08:00), whatever the device zone is", () => {
    expect(parseWitaInput("2026-12-19T16:50")).toBe("2026-12-19T08:50:00.000Z");
    expect(parseWitaInput("2026-12-19 16:50")).toBe("2026-12-19T08:50:00.000Z");
  });

  it("crosses midnight correctly: 00:30 WITA is still the previous day in UTC", () => {
    expect(parseWitaInput("2027-01-01T00:30")).toBe("2026-12-31T16:30:00.000Z");
  });

  it("rejects text that is not a real date and time", () => {
    for (const bad of [
      "",
      "2026-02-30T10:00",
      "2026-13-01T10:00",
      "2026-12-19T24:00",
      "2026-12-19",
      "abc",
    ])
      expect(parseWitaInput(bad), bad).toBeNull();
  });

  it("round-trips through the input value", () => {
    const iso = "2026-12-31T16:30:00.000Z";
    expect(toWitaInputValue(iso)).toBe("2027-01-01T00:30");
    expect(parseWitaInput(toWitaInputValue(iso))).toBe(iso);
  });

  it("formats time as 24-hour HH:mm and the date as DD-MM-YYYY", () => {
    expect(formatWitaTime("2026-12-19T08:50:00.000Z")).toBe("16:50");
    expect(formatWitaTime("2026-12-19T16:05:00.000Z")).toBe("00:05");
    expect(formatWitaDate("2026-12-31T16:30:00.000Z")).toBe("01-01-2027");
  });

  it("names the weekday in Indonesian", () => {
    expect(formatWitaWeekdayDate("2026-12-17T00:15:00.000+08:00")).toBe("Kamis, 17-12-2026");
  });

  it("adds minutes without touching the zone", () => {
    expect(addMinutes("2026-12-19T08:50:00.000Z", 5)).toBe("2026-12-19T08:55:00.000Z");
  });
});
