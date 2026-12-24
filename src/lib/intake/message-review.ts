import type { MessageDecision, ReviewDecision, ReviewRow } from "@/lib/intake/intake-api";

// Whole-message review (migration 0015, rule BR-T-15): the choice made for each line of a held message and
// the decisions sent to resolve_message_review.

export type LineChoice = {
  decision: ReviewDecision | null;
  type: string;
  date: string;
  time: string;
  reason: string;
  gunung: string;
};

export function initialChoice(task: ReviewRow): LineChoice {
  const read = task.proposed_item ?? {};
  return {
    decision: null,
    type: read.event_type && read.event_type !== "UNKNOWN" ? read.event_type : "",
    date: read.date ?? "",
    time: read.time ?? "",
    reason: read.reason ?? "",
    gunung: read.gunung ? String(read.gunung) : "",
  };
}

export const isArrival = (task: ReviewRow) => task.proposed_item?.event_type === "ARV";

// Whether the message needs a barge activity chosen by the reviewer: a reading other than ARV is recorded,
// it has no activity of its own, and no arrival of the same message is approved (that one creates it).
export function needsActivityChoice(
  tasks: readonly ReviewRow[],
  choices: Record<string, LineChoice>,
): boolean {
  const recorded = (t: ReviewRow) => {
    const d = choices[t.id]?.decision;
    return d === "APPROVE" || d === "EDIT";
  };
  if (tasks.some((t) => isArrival(t) && recorded(t))) return false;
  return tasks.some((t) => !isArrival(t) && recorded(t) && !t.activity_id);
}

// The decisions sent to resolve_message_review: one per reading of the message, in message order.
export function buildMessageDecisions(
  tasks: readonly ReviewRow[],
  choices: Record<string, LineChoice>,
  activityId: string | null,
): MessageDecision[] {
  // The chosen activity goes only with recorded lines that have none, and never when an approved arrival
  // of the same message creates the activity itself.
  const sendActivity = activityId !== null && needsActivityChoice(tasks, choices);
  return tasks.map((task) => {
    const choice = choices[task.id];
    const decision = choice?.decision ?? "REJECT";
    const out: MessageDecision = { task_id: task.id, decision };
    if (decision === "EDIT" && choice) {
      out.item = {
        event_type: choice.type,
        date: choice.date || null,
        time: choice.time || null,
        reason: choice.type === "STOP_LOADING" ? choice.reason.trim() || null : null,
        gunung: choice.type === "CONTINUE_LOADING" && choice.gunung ? Number(choice.gunung) : null,
      };
    }
    if (
      sendActivity &&
      decision !== "REJECT" &&
      !isArrival(task) &&
      !task.activity_id &&
      activityId
    )
      out.activity_id = activityId;
    return out;
  });
}
