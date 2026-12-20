import type { ReactNode } from "react";

import { Brand } from "@/components/brand";

const logLines = [
  ["16:35", "ARV", "Arrival at jetty area"],
  ["17:10", "A/S", "Along side"],
  ["18:05", "COMM", "Commenced loading"],
  ["03:40", "COMP", "Completed loading"],
  ["05:15", "CSOF", "Cast off"],
] as const;

// Shared frame of the sign-in and reset-password pages.
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen grid-rows-[auto_1fr] lg:grid-cols-[1.1fr_1fr] lg:grid-rows-1">
      <aside className="logbook-lines flex flex-col justify-between gap-8 bg-primary px-6 py-6 text-primary-foreground sm:px-10 lg:py-10">
        <Brand />
        <div className="hidden lg:block">
          <p className="max-w-md font-display text-5xl font-semibold leading-[1.05]">
            Catatan harian tongkang, dari tiba sampai lepas tali.
          </p>
          <ul className="mt-10 max-w-sm font-mono text-sm" aria-hidden="true">
            {logLines.map(([time, code, text]) => (
              <li
                key={code}
                className="grid h-8 grid-cols-[3.5rem_4rem_minmax(0,1fr)] items-center"
              >
                <span className="opacity-60">{time}</span>
                <span className="text-signal">{code}</span>
                <span className="truncate opacity-80">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="hidden font-mono text-xs uppercase tracking-widest opacity-60 lg:block">
          Waktu ditampilkan dalam WITA (BERAU)
        </p>
      </aside>
      <main className="flex items-start justify-center px-5 py-10 sm:px-10 lg:items-center">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
