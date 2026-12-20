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
vi.mock("@/lib/intake/intake-api", () => ({
  submitMessage: (...args: unknown[]) => submitMessage(...args),
  recentMessagesQuery: () => ({ queryKey: ["intake", "recent"], queryFn: async () => [] }),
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

function renderPage(text = "") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <IntakePage initialText={text} canOperate />
    </QueryClientProvider>,
  );
}

describe("Pesan Masuk page", () => {
  beforeEach(() => {
    submitMessage.mockReset();
  });

  it("sends the pasted text as a test message with the send time, and shows each outcome", async () => {
    submitMessage.mockResolvedValue(outcome);
    renderPage("[UJI] BG UJI BG 01\n19-12-2026\n08:30 Alongside");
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
