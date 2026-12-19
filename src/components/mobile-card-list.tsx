import type { ReactNode } from "react";

// Phone layout for lists: one card per record instead of a table that scrolls sideways.
export function MobileCardList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="space-y-3">
      {children}
    </ul>
  );
}

export function MobileCard({
  code,
  title,
  badge,
  fields,
  actions,
  muted = false,
}: {
  code: string;
  title: string;
  badge?: ReactNode;
  fields: { label: string; value: ReactNode }[];
  actions?: ReactNode;
  muted?: boolean;
}) {
  return (
    <li className={`rounded-lg border bg-card px-4 py-3 ${muted ? "text-muted-foreground" : ""}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <p className="font-mono text-sm font-medium">{code}</p>
          <p className="break-words">{title}</p>
        </div>
        {badge ? <div className="shrink-0">{badge}</div> : null}
      </div>
      <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {fields.map((field) => (
          <div key={field.label} className="contents">
            <dt className="text-muted-foreground">{field.label}</dt>
            <dd className="min-w-0 text-right">{field.value}</dd>
          </div>
        ))}
      </dl>
      {actions ? <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">{actions}</div> : null}
    </li>
  );
}
