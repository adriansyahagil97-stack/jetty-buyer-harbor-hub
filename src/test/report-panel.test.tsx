import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ReportPanel } from "@/components/activity/report-panel";
import type { ActivityEvent, EventType } from "@/lib/activities";
import type { ActivityDetail } from "@/lib/activity-api";

function ev(
  id: string,
  event_type: EventType,
  wita: string,
  extra: Partial<ActivityEvent> = {},
): ActivityEvent {
  return {
    id,
    activity_id: "a",
    event_type,
    occurred_at: new Date(`${wita}:00+08:00`).toISOString(),
    source: "MANUAL",
    reason: null,
    gunung: null,
    source_text: null,
    ...extra,
  };
}

const detail: ActivityDetail = {
  activity: {
    id: "a",
    reference_code: "JF",
    nomination_number: "N",
    bg_name: "BG ONE",
    tb_name: "TB ALPHA",
    arrival_at: new Date("2026-12-19T16:35:00+08:00").toISOString(),
    status: "ACTIVE",
    data_status: "INCOMPLETE",
    berthing_code: "BBA-12-28",
    created_by: null,
    buyer: { code: "BBA", name: "PT. BERAU BARA ABADI" },
    jetty: { number: 2, code: "J2", name: "JETTY 2" },
    events: [],
  },
  events: [
    ev("1", "ARV", "2026-12-19T16:35"),
    ev("2", "AS", "2026-12-19T16:50"),
    ev("3", "HCI_IDS", "2026-12-19T16:55", { source: "AUTO" }),
  ],
  remarks: [],
  temperatures: [],
  cob: "5.051,552",
  draft: null,
  jettyHistory: [],
};

describe("ReportPanel", () => {
  it("shows the generated report as a provisional one while the timeline is incomplete", () => {
    render(<ReportPanel detail={detail} />);
    const box = screen.getByLabelText("Laporan Daily Activity") as HTMLTextAreaElement;
    expect(box.value).toContain("DAILY ACTIVITY  PT. BERAU BARA ABADI");
    expect(box.value).toContain("BARGE BBA-12-28");
    expect(box.value).toContain("*-A/S : 16:50 / 19-12-2026*");
    expect(box.value).toContain("16:55 HCI & IDS");
    expect(screen.getByText("Laporan sementara")).toBeInTheDocument();
    expect(screen.getByText(/Belum tercatat: COMP, CSOF/)).toBeInTheDocument();
  });

  it("marks the report ready once ARV to CSOF is recorded, and copies it", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const full: ActivityDetail = {
      ...detail,
      events: [
        ...detail.events,
        ev("4", "COMP", "2026-12-20T01:30"),
        ev("5", "CSOF", "2026-12-20T02:30"),
      ],
    };
    render(<ReportPanel detail={full} />);
    expect(screen.getByText("Laporan siap dikirim")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Salin untuk WhatsApp/ }));
    expect(writeText).toHaveBeenCalledOnce();
    expect(String(writeText.mock.calls[0]?.[0])).toContain("*-CSOF : 02:30 / 20-12-2026*");
  });
});
