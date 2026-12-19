import { StatusBadge } from "@/components/status-badge";
import {
  EVENT_LABELS,
  STATUS_LABELS,
  sortEvents,
  type ActivityStatus,
  type EventType,
} from "@/lib/activities";
import { formatWitaDateTime } from "@/lib/wita";

export function ActivityStatusBadge({ status }: { status: ActivityStatus }) {
  const tone = status === "ACTIVE" ? "active" : status === "CANCELLED" ? "danger" : "inactive";
  return <StatusBadge tone={tone}>{STATUS_LABELS[status]}</StatusBadge>;
}

export function CompletenessBadge({ status }: { status: "INCOMPLETE" | "COMPLETE" }) {
  return (
    <StatusBadge tone={status === "COMPLETE" ? "active" : "attention"}>
      {status === "COMPLETE" ? "Lengkap" : "Belum lengkap"}
    </StatusBadge>
  );
}
