import { describe, expect, it } from "vitest";

import {
  buildMessageDecisions,
  initialChoice,
  needsActivityChoice,
  type LineChoice,
} from "@/lib/intake/message-review";
import type { ReviewRow } from "@/lib/intake/intake-api";
import type { ExtractionItem } from "@/lib/intake/types";

const base: ReviewRow = {
  id: "t",
  message_id: "m",
  activity_id: null,
  reasons: [],
  candidate_activity_ids: [],
  item_index: 0,
  proposed_item: null,
  status: "OPEN",
  created_at: "2026-12-19T14:00:00Z",
  review_group: "g",
  message: null,
};
const task = (
  id: string,
  type: ExtractionItem["event_type"],
  index: number,
  activity: string | null = null,
): ReviewRow => ({
  ...base,
  id,
  item_index: index,
  activity_id: activity,
  proposed_item: { event_type: type, time: "21:51", date: "2026-12-19" },
});
const pick = (t: ReviewRow, decision: LineChoice["decision"]): LineChoice => ({
  ...initialChoice(t),
  decision,
});

describe("whole-message decisions (migration 0015)", () => {
  const arv = task("t0", "ARV", 0);
  const as = task("t1", "AS", 1);
  const hci = task("t2", "HCI_IDS", 2);

  it("an approved arrival of the same message creates the activity: no activity to choose", () => {
    const choices = { t0: pick(arv, "APPROVE"), t1: pick(as, "APPROVE"), t2: pick(hci, "REJECT") };
    expect(needsActivityChoice([arv, as, hci], choices)).toBe(false);
    expect(buildMessageDecisions([arv, as, hci], choices, "a9")).toEqual([
      { task_id: "t0", decision: "APPROVE" },
      { task_id: "t1", decision: "APPROVE" },
      { task_id: "t2", decision: "REJECT" },
    ]);
  });

  it("arrival rejected and no activity on the lines: the chosen activity goes with the recorded lines only", () => {
    const choices = { t0: pick(arv, "REJECT"), t1: pick(as, "APPROVE"), t2: pick(hci, "REJECT") };
    expect(needsActivityChoice([arv, as, hci], choices)).toBe(true);
    expect(buildMessageDecisions([arv, as, hci], choices, "a9")).toEqual([
      { task_id: "t0", decision: "REJECT" },
      { task_id: "t1", decision: "APPROVE", activity_id: "a9" },
      { task_id: "t2", decision: "REJECT" },
    ]);
  });

  it("lines that already point at their activity send none", () => {
    const as2 = task("t1", "AS", 0, "a1");
    const choices = { t1: pick(as2, "APPROVE") };
    expect(needsActivityChoice([as2], choices)).toBe(false);
    expect(buildMessageDecisions([as2], choices, "a9")).toEqual([
      { task_id: "t1", decision: "APPROVE" },
    ]);
  });

  it("Ubah sends the corrected reading; Stop keeps its reason, Continue its gunung", () => {
    const stop = task("t3", "STOP_LOADING", 0, "a1");
    const choice: LineChoice = { ...pick(stop, "EDIT"), time: "22:30", reason: " hujan " };
    expect(buildMessageDecisions([stop], { t3: choice }, null)[0]).toEqual({
      task_id: "t3",
      decision: "EDIT",
      item: {
        event_type: "STOP_LOADING",
        date: "2026-12-19",
        time: "22:30",
        reason: "hujan",
        gunung: null,
      },
    });
  });
});
