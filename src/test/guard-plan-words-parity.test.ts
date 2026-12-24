import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { readWithRules } from "@/lib/intake/rules-reader";

// The database reading guard (migration 0012, _rg_plan_words) and the reader (PLAN_WORDS) must know the
// same plan words (BR-O-05). Phase 4 found them apart (P4-3): the reader was fixed, the guard was not.
// This test fails when one list changes without the other.

const root = resolve(__dirname, "../..");
const readerSource = readFileSync(resolve(root, "src/lib/intake/rules-reader.ts"), "utf8");
const migration = readFileSync(
  resolve(root, "docs/jettflow/proposed-migrations/0012_guard_plan_words.sql"),
  "utf8",
);

function readerWords(): string[] {
  const m = /const PLAN_WORDS =\s*\/\\b\(\?:\(\?:([^)]+)\)\(\?:nya\)\?\)\\b/.exec(readerSource);
  if (!m) throw new Error("PLAN_WORDS not found in rules-reader.ts");
  return m[1]!.split("|");
}

function guardPattern(): string {
  const m = /_rg_plan_words\(\)[\s\S]*?select '([^']+)'/.exec(migration);
  if (!m) throw new Error("_rg_plan_words not found in 0012");
  return m[1]!;
}

function guardWords(): string[] {
  const m = /^\\y\(\(([^)]+)\)\(nya\)\?\)\\y/.exec(guardPattern());
  if (!m) throw new Error("word list not found in _rg_plan_words");
  return m[1]!.split("|");
}

// PostgreSQL \y is a word boundary; ~* is case-insensitive. The guard's pattern uses nothing else that
// JavaScript reads differently, so it can be checked here as a JavaScript regex.
const guardRegex = () => new RegExp(guardPattern().replaceAll("\\y", "\\b"), "i");

describe("Phase 4B — plan words: database guard (0012) = reader", () => {
  it("the same words, in the same order", () => {
    expect(guardWords()).toEqual(readerWords());
  });

  it("the schedule words of finding P4-3 are in both lists", () => {
    for (const word of [
      "jadwal",
      "dijadwalkan",
      "terjadwal",
      "schedule",
      "scheduled",
      "expected",
    ]) {
      expect(readerWords(), word).toContain(word);
      expect(guardWords(), word).toContain(word);
    }
  });

  it("the same clauses after the word list (tidak jadi, e.t.a)", () => {
    const readerTail = /\(\?:nya\)\?\)\\b(\|[^/]+)\/i;/.exec(readerSource)?.[1];
    const guardTail = guardPattern().slice(guardPattern().indexOf(")\\y|") + 3);
    expect(readerTail?.replaceAll("\\b", "\\y").replaceAll("(?:", "(")).toBe(guardTail);
  });

  const LINES = [
    "Schedule alongside 09:00",
    "Scheduled arrival 10:00",
    "Dijadwalkan sandar 09:00",
    "Terjadwal COMM 10:00",
    "Jadwal ARV 08:00",
    "Jadwalnya alongside 09:00",
    "Rencananya sandar 09:00",
    "Perkiraannya selesai 18:00",
    "Expected arrival 10:00",
    "Expecting alongside 09:00",
    "Projected COMP 18:00",
    "Proyeksi selesai muat 18:00",
    "ETA 14:00",
    "Tidak jadi alongside 09:00",
    "E.T.A 14:00",
  ];
  it.each(LINES)("%s: plan for the reader and for the guard pattern", (line) => {
    expect(guardRegex().test(line)).toBe(true);
    const items = readWithRules(`BG UJI BG 47\n19-12-2026\n${line}`, {
      sentAt: "2026-12-19T23:30:00+08:00",
    });
    expect(items.every((item) => item.event_type === "UNKNOWN")).toBe(true);
  });

  const EVENTS = [
    "08:30 Alongside",
    "Arrival at Jetty 08:00",
    "COMP 13:00",
    "Stop loading menunggu assist tug 10:00",
    "Cast Off 14:00",
    "Jettyflow 08:30 alongside",
    "Penjadwalan ulang dibahas besok", // not a plan word: "penjadwalan" is not "jadwal"
  ];
  it.each(EVENTS)("%s: not caught by the guard pattern", (line) => {
    expect(guardRegex().test(line)).toBe(false);
  });
});
