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
const resolveMessageReview = vi.fn();
vi.mock("@/lib/intake/intake-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/intake/intake-api")>()),
  resolveReview: (...args: unknown[]) => resolveReview(...args),
  resolveMessageReview: (...args: unknown[]) => resolveMessageReview(...args),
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

// Migration 0015: one message with A/S 21:51 and HCI & IDS 21:52, held as a whole.
const heldMessage = {
  raw_text: "[UJI] BG UJI BG 01\n19-12-2026\n21:51 Alongside\n21:52 HCI & IDS",
  sent_at: null,
  chat_label: null,
  is_test: true,
  channel: "PASTE",
};
const heldAs: ReviewRow = {
  id: "g1",
  message_id: "m2",
  activity_id: "a1",
  reasons: [{ code: "PESAN_DITAHAN_UTUH", detail: "Tanpa konflik akan tercatat 19-12-2026 21:55" }],
  candidate_activity_ids: ["a1"],
  item_index: 0,
  proposed_item: { event_type: "AS", time: "21:51", date: "2026-12-19", bg: "UJI BG 01" },
  status: "OPEN",
  created_at: "2026-12-19T14:00:00Z",
  review_group: "grp1",
  message: heldMessage,
};
const heldHci: ReviewRow = {
  ...heldAs,
  id: "g2",
  item_index: 1,
  reasons: [{ code: "HCI_IDS_SEBELUM_AS", detail: "A/S 19-12-2026 21:55" }],
  proposed_item: { event_type: "HCI_IDS", time: "21:52", date: "2026-12-19", bg: "UJI BG 01" },
};

function renderPage(canDecide = true, open: ReviewRow[] = [noBarge]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(["review", "open"], open);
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

describe("Review Queue: a message held as a whole (migration 0015)", () => {
  beforeEach(() => {
    resolveReview.mockReset();
    resolveMessageReview.mockReset();
  });

  it("shows the readings of one message as one card with one save, not separate items", () => {
    renderPage(true, [heldHci, noBarge, heldAs]);
    expect(screen.getByText("Perlu keputusan (3)")).toBeTruthy();
    expect(screen.getByText("Pesan utuh")).toBeTruthy();
    expect(screen.getByText("2 baris kejadian")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Simpan keputusan pesan" })).toHaveLength(1);
    // Line order follows the message, whatever the order of the queue.
    const groups = screen
      .getAllByRole("group")
      .filter((g) => g.getAttribute("aria-label")?.startsWith("Keputusan"));
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual([
      "Keputusan baris 1",
      "Keputusan baris 2",
    ]);
  });

  it("refuses to save until every line has a decision", async () => {
    renderPage(true, [heldAs, heldHci]);
    const group1 = screen.getByRole("group", { name: "Keputusan baris 1" });
    fireEvent.click(within(group1).getByRole("button", { name: "Setujui" }));
    fireEvent.click(screen.getByRole("button", { name: "Simpan keputusan pesan" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Tentukan keputusan untuk setiap baris pesan.",
    );
    expect(resolveMessageReview).not.toHaveBeenCalled();
  });

  it("sends every line in one call: Setujui A/S, Ubah HCI & IDS to 22:00, with the reason", async () => {
    resolveMessageReview.mockResolvedValue({ status: "RESOLVED" });
    renderPage(true, [heldAs, heldHci]);
    fireEvent.click(
      within(screen.getByRole("group", { name: "Keputusan baris 1" })).getByRole("button", {
        name: "Setujui",
      }),
    );
    fireEvent.click(
      within(screen.getByRole("group", { name: "Keputusan baris 2" })).getByRole("button", {
        name: "Ubah",
      }),
    );
    fireEvent.change(screen.getByLabelText("Jam (WITA)"), { target: { value: "22:00" } });
    fireEvent.change(screen.getByLabelText("Alasan (wajib)"), {
      target: { value: "HCI & IDS dari laporan resmi" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Simpan keputusan pesan" }));
    await waitFor(() => expect(resolveMessageReview).toHaveBeenCalledTimes(1));
    expect(resolveMessageReview.mock.calls[0]?.[0]).toEqual({
      messageId: "m2",
      note: "HCI & IDS dari laporan resmi",
      decisions: [
        { task_id: "g1", decision: "APPROVE" },
        {
          task_id: "g2",
          decision: "EDIT",
          item: {
            event_type: "HCI_IDS",
            date: "2026-12-19",
            time: "22:00",
            reason: null,
            gunung: null,
          },
        },
      ],
    });
    expect(resolveReview).not.toHaveBeenCalled();
  });

  it("shows a refusal from the database and keeps the choices", async () => {
    resolveMessageReview.mockRejectedValue(
      new Error("HCI & IDS harus sesudah A/S (21:55). Tidak ada yang dicatat."),
    );
    renderPage(true, [heldAs, heldHci]);
    for (const name of ["Keputusan baris 1", "Keputusan baris 2"])
      fireEvent.click(
        within(screen.getByRole("group", { name })).getByRole("button", { name: "Setujui" }),
      );
    fireEvent.click(screen.getByRole("button", { name: "Simpan keputusan pesan" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Tidak ada yang dicatat");
    const pressed = screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);
    expect(pressed).toEqual(["Setujui", "Setujui"]);
  });

  it("an arrival line can only be approved or rejected; people who may not decide see no buttons", () => {
    const arrival: ReviewRow = {
      ...heldAs,
      id: "g0",
      item_index: 0,
      activity_id: null,
      proposed_item: { event_type: "ARV", time: "21:00", date: "2026-12-19", bg: "UJI BG 02" },
    };
    const view = renderPage(true, [arrival, { ...heldHci, item_index: 1 }]);
    const line1 = screen.getByRole("group", { name: "Keputusan baris 1" });
    expect(within(line1).queryByRole("button", { name: "Ubah" })).toBeNull();
    view.unmount();
    renderPage(false, [heldAs, heldHci]);
    expect(screen.queryByRole("button", { name: "Simpan keputusan pesan" })).toBeNull();
  });
});
