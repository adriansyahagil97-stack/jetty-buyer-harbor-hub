import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ActivityEvent, EventType } from "@/lib/activities";

// Migration 0013 (decisions P4-4a and the time rule, 24-12-2026): the event form shows the time that will be
// recorded, explains a save the database refuses, sends nothing in that case, and never shows success when
// the database refuses.

const api = vi.hoisted(() => ({ addEvent: vi.fn(), updateEvent: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/activity-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/activity-api")>()),
  addEvent: api.addEvent,
  updateEvent: api.updateEvent,
}));
vi.mock("sonner", () => ({ toast }));

import { EventDialog } from "@/components/activity/activity-dialogs";

const ev = (
  id: string,
  event_type: EventType,
  wita: string,
  source: ActivityEvent["source"],
): ActivityEvent => ({
  id,
  activity_id: "a1",
  event_type,
  occurred_at: new Date(`2026-12-19T${wita}:00+08:00`).toISOString(),
  source,
  reason: null,
  gunung: null,
  source_text: null,
});

function show(events: ActivityEvent[], event: ActivityEvent, time = "2026-12-19T09:00") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <EventDialog open onOpenChange={() => {}} activityId="a1" events={events} event={event} />
    </QueryClientProvider>,
  );
  fireEvent.change(screen.getByLabelText(/Waktu/), { target: { value: time } });
}

beforeEach(() => {
  api.addEvent.mockReset();
  api.updateEvent.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("event form — time rule and A/S correction (0013)", () => {
  it("shows that automatic HCI & IDS and COMM will be recalculated", () => {
    const as = ev("as", "AS", "08:30", "AI");
    show([as, ev("h", "HCI_IDS", "08:35", "AUTO"), ev("c", "COMM", "08:40", "AUTO")], as);
    expect(
      screen.getByText(
        /Dihitung ulang otomatis dari A\/S baru: 09:05 HCI & IDS dan 09:10 Commenced Loading/,
      ),
    ).toBeTruthy();
  });

  it("shows the rounded time: A/S 09:01 is recorded at 09:05, HCI & IDS 09:10, COMM 09:15", () => {
    const as = ev("as", "AS", "08:30", "AI");
    show(
      [as, ev("h", "HCI_IDS", "08:35", "AUTO"), ev("c", "COMM", "08:40", "AUTO")],
      as,
      "2026-12-19T09:01",
    );
    expect(
      screen.getByText(/Dicatat sebagai 19-12-2026 09:05: A\/S selalu dibulatkan naik/),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /Dihitung ulang otomatis dari A\/S baru: 09:10 HCI & IDS dan 09:15 Commenced Loading/,
      ),
    ).toBeTruthy();
  });

  it("with a hand-edited COMM that still comes after: allowed, only HCI & IDS is recalculated", () => {
    const as = ev("as", "AS", "08:30", "AI");
    show([as, ev("h", "HCI_IDS", "08:35", "AUTO"), ev("c", "COMM", "09:20", "MANUAL")], as);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByText(/Dihitung ulang otomatis dari A\/S baru: 09:05 HCI & IDS\./),
    ).toBeTruthy();
  });

  it("when the order would be wrong: explains the refusal, sends nothing, no success message", async () => {
    const as = ev("as", "AS", "08:30", "AI");
    show([as, ev("h", "HCI_IDS", "08:35", "AUTO"), ev("c", "COMM", "08:42", "MANUAL")], as);
    expect(screen.getByRole("alert").textContent).toMatch(
      /Koreksi A\/S tidak dapat disimpan: urutannya menjadi salah\. HCI & IDS 09:05 \(otomatis\) harus sebelum Commenced Loading 08:42 \(manual\)/,
    );
    expect(screen.queryByText(/Dihitung ulang otomatis/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(api.updateEvent).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("when the database refuses anyway, the error is shown and success is not", async () => {
    api.updateEvent.mockRejectedValue(
      new Error("Koreksi A/S ditolak: … Tidak ada data yang berubah."),
    );
    const as = ev("as", "AS", "08:30", "AI");
    show([as, ev("h", "HCI_IDS", "08:35", "AUTO"), ev("c", "COMM", "08:40", "AUTO")], as);
    fireEvent.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Koreksi A/S ditolak: … Tidak ada data yang berubah.",
      ),
    );
    expect(api.updateEvent).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });
});
