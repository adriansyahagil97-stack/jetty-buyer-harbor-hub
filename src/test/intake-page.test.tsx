import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IntakePage } from "@/components/intake/intake-page";
import type { IntakeOutcome } from "@/lib/intake/pipeline";

// jsdom has no ResizeObserver; the Radix checkbox asks for one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const submitMessage = vi.fn();
let recentMessages: unknown[] = [];
vi.mock("@/lib/intake/intake-api", () => ({
  submitMessage: (...args: unknown[]) => submitMessage(...args),
  recentMessagesQuery: () => ({
    queryKey: ["intake", "recent"],
    queryFn: async () => recentMessages,
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const outcome: IntakeOutcome = {
  message_id: "m1",
  reader: "rules-v1",
  status: "NEEDS_REVIEW",
  applied: 1,
  duplicates: 0,
  reviews: 1,
  duplicate_message: false,
  items: [
    {
      index: 0,
      status: "APPLIED",
      event_type: "AS",
      occurred_at: "2026-12-19T00:30:00Z",
      activity_id: "a1",
    },
    {
      index: 1,
      status: "REVIEW",
      event_type: "STOP_LOADING",
      occurred_at: "2026-12-19T03:30:00Z",
      reasons: [{ code: "TONGKANG_TIDAK_DISEBUT", detail: "Jetty 1" }],
    },
  ],
};

function renderPage(text = "", canReview = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <IntakePage initialText={text} canOperate canReview={canReview} />
    </QueryClientProvider>,
  );
}

describe("Pesan Masuk page", () => {
  beforeEach(() => {
    submitMessage.mockReset();
    recentMessages = [];
  });

  it("sends the pasted text as a test message with the send time, and shows each outcome", async () => {
    submitMessage.mockResolvedValue(outcome);
    // Coordinator view: the review reason is shown (non-reviewers: see the R-2 tests below).
    renderPage("[UJI] BG UJI BG 01\n19-12-2026\n08:30 Alongside", true);
    fireEvent.change(screen.getByLabelText(/Waktu pesan dikirim/), {
      target: { value: "2026-12-19T08:35" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Proses pesan" }));
    await waitFor(() => expect(submitMessage).toHaveBeenCalledTimes(1));
    expect(submitMessage.mock.calls[0]?.[0]).toMatchObject({
      channel: "PASTE",
      text: "[UJI] BG UJI BG 01\n19-12-2026\n08:30 Alongside",
      sentAt: "2026-12-19T00:35:00.000Z",
      isTest: true,
    });
    expect(await screen.findByText("1 tercatat · 1 perlu review")).toBeTruthy();
    expect(screen.getByText("Tercatat")).toBeTruthy();
    expect(screen.getByText("Nama tongkang tidak disebut: Jetty 1")).toBeTruthy();
  });

  it("does not send an empty message", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Proses pesan" }));
    expect(screen.getByRole("alert").textContent).toContain("Tempel isi pesan");
    expect(submitMessage).not.toHaveBeenCalled();
  });

  // Changed in Tahap 3 (T3-01): /share is a plain link any page can open, so a shared message waits
  // for one tap instead of being processed on arrival.
  it("shows a message shared from WhatsApp and processes it after one tap, as channel SHARE", async () => {
    submitMessage.mockResolvedValue(outcome);
    localStorage.setItem(
      "jettyflow.pending-share",
      JSON.stringify({ text: "[UJI] BG UJI BG 01\n08:30 Alongside", at: Date.now() }),
    );
    renderPage();
    const send = await screen.findByRole("button", { name: "Proses pesan ini" });
    expect(submitMessage).not.toHaveBeenCalled();
    fireEvent.click(send);
    await waitFor(() => expect(submitMessage).toHaveBeenCalledTimes(1));
    expect(submitMessage.mock.calls[0]?.[0]).toMatchObject({
      channel: "SHARE",
      text: "[UJI] BG UJI BG 01\n08:30 Alongside",
      sentAt: null,
      isTest: true,
    });
    expect(screen.getByText("Pesan dari Bagikan")).toBeTruthy();
    expect(localStorage.getItem("jettyflow.pending-share")).toBeNull();
    expect(await screen.findByText("1 tercatat · 1 perlu review")).toBeTruthy();
  });

  it("pastes a message copied in WhatsApp with one tap, then processes it with the send time shown", async () => {
    submitMessage.mockResolvedValue(outcome);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        readText: async () =>
          "[19/12/26 10.05] Agil: [UJI] BG UJI BG 01\n[19/12/26 10.06] Agil: 08:30 Alongside",
      },
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Tempel pesan dari WhatsApp" }));
    await waitFor(() =>
      expect((screen.getByLabelText("Isi pesan") as HTMLTextAreaElement).value).toContain(
        "08:30 Alongside",
      ),
    );
    // Nothing is sent before "Proses pesan"; the send time comes from the WhatsApp prefix.
    expect(submitMessage).not.toHaveBeenCalled();
    expect((screen.getByLabelText(/Waktu pesan dikirim/) as HTMLInputElement).value).toBe(
      "2026-12-19T10:06",
    );
    fireEvent.click(screen.getByRole("button", { name: "Proses pesan" }));
    await waitFor(() => expect(submitMessage).toHaveBeenCalledTimes(1));
    expect(submitMessage.mock.calls[0]?.[0]).toMatchObject({
      channel: "PASTE",
      sentAt: "2026-12-19T02:06:00.000Z",
      senderLabel: "Agil",
      isTest: true,
    });
  });

  it("explains how to paste by hand when the clipboard cannot be read", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        readText: () => Promise.reject(new Error("denied")),
      },
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Tempel pesan dari WhatsApp" }));
    expect((await screen.findByRole("alert")).textContent).toContain("pilih Tempel");
  });

  it("fills the box from a test sample", () => {
    renderPage();
    fireEvent.click(screen.getByText("Sandar (A/S)"));
    expect((screen.getByLabelText("Isi pesan") as HTMLTextAreaElement).value).toMatch(/^\[UJI\]/);
  });
});

// R-2: review details and the Review Queue link only for Administrator and Coordinator.
describe("Pesan Masuk page, review details by role", () => {
  const reviewOnly: IntakeOutcome = {
    message_id: "m2",
    reader: "rules-v1",
    status: "NEEDS_REVIEW",
    applied: 0,
    duplicates: 0,
    reviews: 1,
    duplicate_message: false,
    // What the database returns to an Activity Creator since migration 0010: no reasons, no task id.
    items: [{ index: 0, status: "REVIEW", event_type: "STOP_LOADING" }],
  };

  beforeEach(() => {
    submitMessage.mockReset();
    recentMessages = [];
  });

  async function send(canReview: boolean, result: IntakeOutcome) {
    submitMessage.mockResolvedValue(result);
    renderPage("[UJI] JETTY 1\n19-12-2026\n10:15 Stop Loading hujan", canReview);
    fireEvent.click(screen.getByRole("button", { name: "Proses pesan" }));
    await screen.findByText(/perlu review/);
  }

  it("Activity Creator: no Review Queue link, no reasons, a plain 'waiting' note", async () => {
    // Even if an answer still carried reasons (an older server), the page does not show them.
    await send(false, { ...reviewOnly, items: [outcome.items[1]!] });
    expect(screen.queryByText("Lihat Review Queue")).toBeNull();
    expect(screen.queryByText("Nama tongkang tidak disebut: Jetty 1")).toBeNull();
    expect(screen.getByText("Menunggu pemeriksaan Administrator atau Coordinator.")).toBeTruthy();
  });

  it("Activity Creator: the filtered database answer still shows the outcome", async () => {
    await send(false, reviewOnly);
    expect(screen.getByText("1 perlu review")).toBeTruthy();
    expect(screen.getByText("Perlu review")).toBeTruthy();
    expect(screen.queryByText("Lihat Review Queue")).toBeNull();
  });

  it("Coordinator: sees the reason and the Review Queue link", async () => {
    await send(true, outcome);
    expect(screen.getByText("Lihat Review Queue")).toBeTruthy();
    expect(screen.getByText("Nama tongkang tidak disebut: Jetty 1")).toBeTruthy();
    expect(screen.queryByText("Menunggu pemeriksaan Administrator atau Coordinator.")).toBeNull();
  });

  it("lists recent messages from processing_outcome (the column every role may read)", async () => {
    recentMessages = [
      {
        id: "m9",
        channel: "PASTE",
        source_type: "OTHER",
        raw_text: "[UJI] JETTY 1 10:15 Stop Loading hujan",
        received_at: "2026-12-19T02:20:00Z",
        sent_at: null,
        chat_label: "UJI GRUP",
        is_test: true,
        reader: "rules-v1",
        processing_status: "NEEDS_REVIEW",
        processing_error: null,
        processing_outcome: { ...reviewOnly, duplicate_message: undefined },
      },
    ];
    renderPage();
    expect(await screen.findByText(/1 perlu review · UJI GRUP/)).toBeTruthy();
  });

  it("marks a phone message without any event as not operational (kept as evidence, no event, no review)", async () => {
    recentMessages = [
      {
        id: "m10",
        channel: "ANDROID",
        source_type: "WHATSAPP_GROUP",
        raw_text: "[UJI] ok siap, terima kasih",
        received_at: "2026-12-19T02:25:00Z",
        sent_at: "2026-12-19T02:24:00Z",
        chat_label: "[UJI] JETTYFLOW",
        is_test: true,
        reader: "rules-v1",
        processing_status: "PROCESSED",
        processing_error: null,
        processing_outcome: {
          status: "PROCESSED",
          items: [],
          applied: 0,
          duplicates: 0,
          reviews: 0,
        },
      },
      {
        id: "m11",
        channel: "ANDROID",
        source_type: "WHATSAPP_GROUP",
        raw_text: "[UJI] JETTY 1 08:00 Arrival",
        received_at: "2026-12-19T02:26:00Z",
        sent_at: "2026-12-19T02:25:00Z",
        chat_label: "[UJI] JETTYFLOW",
        is_test: true,
        reader: "rules-v1",
        processing_status: "PROCESSED",
        processing_error: null,
        processing_outcome: {
          status: "PROCESSED",
          items: [],
          applied: 1,
          duplicates: 0,
          reviews: 0,
        },
      },
    ];
    renderPage();
    expect(await screen.findByText("Bukan laporan operasional")).toBeTruthy();
    expect(screen.getAllByText("Bukan laporan operasional")).toHaveLength(1);
    expect(screen.getByText(/Tidak ada kejadian · \[UJI\] JETTYFLOW/)).toBeTruthy();
    expect(screen.getByText("Selesai diproses")).toBeTruthy();
    expect(screen.getAllByText("HP Penerima")).toHaveLength(2);
  });
});
