import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";

export type StatusTone = "active" | "inactive" | "attention" | "danger";

const TONES: Record<StatusTone, string> = {
  active: "border-primary/30 bg-accent text-accent-foreground",
  inactive: "bg-muted text-muted-foreground",
  attention: "border-signal bg-signal/30 text-signal-foreground",
  danger: "border-destructive/40 bg-destructive/10 text-destructive",
};

export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <Badge variant="outline" className={TONES[tone]}>
      {children}
    </Badge>
  );
}
