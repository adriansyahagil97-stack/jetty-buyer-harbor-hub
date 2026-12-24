import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DeviceRow } from "@/lib/device/device-api";

const api = vi.hoisted(() => ({
  createDevice: vi.fn(),
  addDeviceGroup: vi.fn(),
  revokeDevice: vi.fn(),
  deleteDeviceTestData: vi.fn(),
  devices: [] as DeviceRow[],
}));

vi.mock("@/lib/device/device-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/device/device-api")>();
  return {
    ...actual,
    devicesQuery: () => ({ queryKey: ["devices"], queryFn: async () => api.devices }),
    createDevice: api.createDevice,
    addDeviceGroup: api.addDeviceGroup,
    revokeDevice: api.revokeDevice,
    deleteDeviceTestData: api.deleteDeviceTestData,
  };
});

import { DevicesPage } from "@/components/device/devices-page";
import {
  GAP_REASON_LABELS,
  isSilent,
  isTestGroupTitle,
  rejectedText,
} from "@/lib/device/device-api";

const base: DeviceRow = {
  id: "d1",
  name: "HP cadangan uji 1",
  is_test: true,
  status: "ACTIVE",
  apply_mode: "AUTO",
  created_at: "2026-12-19T01:00:00Z",
  paired_at: "2026-12-19T01:05:00Z",
  revoked_at: null,
  last_seen_at: new Date().toISOString(),
  last_heartbeat_at: new Date().toISOString(),
  last_heartbeat: { listener_connected: true, queue_size: 0, dropped_not_group: 4 },
  device_model: "UJI Pixel",
  app_version: "0.1.0",
  test_data_deleted_at: null,
  groups: [
    { id: "g1", title: "[UJI] JETTYFLOW", group_key: null, created_at: "2026-12-19T01:00:00Z" },
  ],
  events: [
    {
      id: "e1",
      kind: "GAP",
      detail: { reason: "SUMMARY", group_title: "[UJI] JETTYFLOW", count: 3 },
      created_at: "2026-12-19T02:00:00Z",
    },
  ],
  message_count: 2,
};

function renderPage(devices: DeviceRow[], canAdminister = true) {
  api.devices = devices;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Suspense fallback={<p>memuat</p>}>
        <DevicesPage canAdminister={canAdminister} />
      </Suspense>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.createDevice.mockReset();
  api.addDeviceGroup.mockReset();
  api.revokeDevice.mockReset();
  api.deleteDeviceTestData.mockReset();
});

describe("Perangkat Penerima page", () => {
  it("is for administrators only", () => {
    renderPage([], false);
    expect(screen.getByText("Halaman ini hanya untuk Administrator.")).toBeTruthy();
  });

  it("shows the pairing code once after registering a phone", async () => {
    api.createDevice.mockResolvedValue({
      device_id: "d9",
      pairing_code: "ABCDE-FGH23",
      expires_at: "2026-12-19T03:10:00Z",
    });
    renderPage([]);
    fireEvent.change(await screen.findByLabelText("Nama perangkat"), {
      target: { value: "HP cadangan uji 2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Daftarkan dan buat kode pasangan" }));
    expect((await screen.findByTestId("pairing-code")).textContent).toBe("ABCDE-FGH23");
    // New phones start in shadow mode (owner rule after F-1, migration 0008).
    expect(api.createDevice).toHaveBeenCalledWith("HP cadangan uji 2", "REVIEW_ONLY");
  });

  it("only lets [UJI] groups be allowed", async () => {
    renderPage([base]);
    const input = await screen.findByLabelText("Nama grup uji untuk HP cadangan uji 1");
    fireEvent.change(input, { target: { value: "Grup Operasional Jetty" } });
    expect(screen.getByText("Nama grup uji harus diawali [UJI].")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Izinkan" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.change(input, { target: { value: "[UJI] KEDUA" } });
    fireEvent.click(screen.getByRole("button", { name: "Izinkan" }));
    await waitFor(() => expect(api.addDeviceGroup).toHaveBeenCalledWith("d1", "[UJI] KEDUA"));
  });

  it("shows phone status, dropped private notifications and possible gaps", async () => {
    renderPage([base]);
    expect(await screen.findByText("Notifikasi chat pribadi dibuang di HP: 4")).toBeTruthy();
    expect(screen.getByText(/Kemungkinan ada pesan terlewat/)).toBeTruthy();
  });

  it("revokes after confirmation, and offers deleting test data only once revoked", async () => {
    api.revokeDevice.mockResolvedValue(null);
    renderPage([base]);
    expect(screen.queryByRole("button", { name: "Hapus data uji" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Cabut akses" }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(
      Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Cabut akses")!,
    );
    await waitFor(() => expect(api.revokeDevice).toHaveBeenCalledWith("d1"));
  });

  it("offers deleting test data for a revoked device", async () => {
    api.deleteDeviceTestData.mockResolvedValue({ messages: 2 });
    renderPage([{ ...base, status: "REVOKED", revoked_at: "2026-12-19T03:00:00Z" }]);
    fireEvent.click(await screen.findByRole("button", { name: "Hapus data uji" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("2 pesan");
    fireEvent.click(
      Array.from(dialog.querySelectorAll("button")).find(
        (b) => b.textContent === "Hapus data uji",
      )!,
    );
    await waitFor(() => expect(api.deleteDeviceTestData).toHaveBeenCalledWith("d1"));
  });
});

describe("device helpers", () => {
  it("names the 0011 rejections only when they happened, with counters only", () => {
    expect(rejectedText({ not_group: 2, not_allowed_group: 1, invalid: 0 })).toBe(
      "Ditolak server (tidak disimpan): 2 bukan grup, 1 grup tidak diizinkan, 0 tidak valid",
    );
    expect(
      rejectedText({
        not_group: 0,
        not_allowed_group: 0,
        invalid: 0,
        group_id_missing: 3,
        renamed: 1,
      }),
    ).toBe(
      "Ditolak server (tidak disimpan): 0 bukan grup, 0 grup tidak diizinkan, 0 tidak valid, 3 tanpa ID grup, 1 grup berganti nama",
    );
    expect(GAP_REASON_LABELS["GROUP_ID_MISSING"]).toContain("tanpa ID grup");
    expect(GAP_REASON_LABELS["GROUP_RENAMED"]).toContain("berganti nama");
  });

  it("recognises test group names", () => {
    expect(isTestGroupTitle("[UJI] JETTYFLOW")).toBe(true);
    expect(isTestGroupTitle("  [uji] grup")).toBe(true);
    expect(isTestGroupTitle("Grup Operasional")).toBe(false);
    expect(isTestGroupTitle("UJI tanpa kurung")).toBe(false);
  });

  it("marks an active phone silent after 15 minutes", () => {
    const now = Date.parse("2026-12-19T03:00:00Z");
    expect(isSilent({ status: "ACTIVE", last_seen_at: "2026-12-19T02:50:00Z" }, now)).toBe(false);
    expect(isSilent({ status: "ACTIVE", last_seen_at: "2026-12-19T02:40:00Z" }, now)).toBe(true);
    expect(isSilent({ status: "ACTIVE", last_seen_at: null }, now)).toBe(true);
    expect(isSilent({ status: "REVOKED", last_seen_at: null }, now)).toBe(false);
  });
});
