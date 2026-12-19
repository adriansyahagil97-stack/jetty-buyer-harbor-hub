import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ReviewQueuePage } from "@/components/intake/review-queue";
import type { ReviewRow } from "@/lib/intake/intake-api";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const resolveReview = vi.fn();
vi.mock("@/lib/intake/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/intake/intake-api")>()),
  resolveReview: (...args: unknown[]) => resolveReview(...args),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const message = {
  raw_text: "[UJI] JETTY 1\n10:15 Stop Loading hujan",
  sent_at: null,
  chat_label: null,
  is_test: true,
  channel: "SHARE",
};
const noBarge: ReviewRow = {
  id: "t1",
  message_id: "m1",
  activity_id: "a1",
  reasons: [{ code: "TONGKANG_TIDAK_DISEBUT", detail: "Jetty 1" }],
  candidate_activity_ids: ["a1"],
  item_index: 0,
  proposed_item: {
    event_type: "STOP_LOADING",
    time: "10:15",
    date: "2026-12-19",
    jetty: "1",
    reason: "hujan",
    evidence: "10:15 Stop Loading hujan",
  },
  status: "OPEN",
  created_at: "2026-12-19T03:00:00Z",
  message,
};
const activity = {
  id: "a1",
  reference_code: "JF",
  nomination_number: "N",
  bg_name: "UJI BG 01",
  tb_name: null,
  arrival_at: "2026-12-19T00:00:00Z",
  status: "ACTIVE",
  data_status: "INCOMPLETE",
  berthing_code: "BBA-12-31",
  created_by: null,
  buyer: { code: "BBA", name: "PT. BERAU BARA ABADI" },
  jetty: { number: 1, code: "J1", name: "JETTY 1" },
  events: [],
};

function renderPage(canDecide = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(["review", "open"], [noBarge]);
  client.setQueryData(["review", "decided"], []);
  client.setQueryData(["activities"], [activity]);
  client.setQueryData(["activity-reference"], { companies: [], jetties: [] });
  return render(
    <QueryClientProvider client={client}>
      <ReviewQueuePage canDecide={canDecide} />
    </QueryClientProvider>,
  );
}

describe("Review Queue decisions", () => {
  beforeEach(() => {
    resolveReview.mockReset();
  });

  it("Setujui records the item as read on the suggested activity", async () => {
    resolveReview.mockResolvedValue({ status: "RESOLVED" });
    renderPage();
    expect(screen.getByText("Perlu keputusan (1)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Setujui" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Setujui dan catat" }));
    await waitFor(() => expect(resolveReview).toHaveBeenCalledTimes(1));
    expect(resolveReview.mock.calls[0]?.[0]).toEqual({
      taskId: "t1",
      decision: "APPROVE",
      note: null,
      activityId: "a1",
      item: null,
    });
  });

  it("Ubah sends the corrected values and the reason", async () => {
    resolveReview.mockResolvedValue({ status: "RESOLVED" });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Ubah" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Jam (WITA)"), { target: { value: "10:20" } });
    fireEvent.change(within(dialog).getByLabelText("Alasan (wajib)"), {
      target: { value: "Jam dari laporan resmi" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Ubah lalu catat" }));
    await waitFor(() => expect(resolveReview).toHaveBeenCalledTimes(1));
    expect(resolveReview.mock.calls[0]?.[0]).toMatchObject({
      decision: "EDIT",
      note: "Jam dari laporan resmi",
      activityId: "a1",
      item: { event_type: "STOP_LOADING", date: "2026-12-19", time: "10:20", reason: "hujan" },
    });
  });

  it("Tolak sends the reason and shows a refusal from the database", async () => {
    resolveReview.mockRejectedValue(new Error("Tulis alasan (minimal 3 huruf)."));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Tolak" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Alasan (wajib)"), { target: { value: "x" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Tolak" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Tulis alasan (minimal 3 huruf).",
    );
    expect(resolveReview.mock.calls[0]?.[0]).toMatchObject({
      decision: "REJECT",
      note: "x",
      activityId: null,
      item: null,
    });
  });

  it("shows no buttons to people who may not decide", () => {
    renderPage(false);
    expect(screen.queryByRole("button", { name: "Setujui" })).toBeNull();
  });
});
