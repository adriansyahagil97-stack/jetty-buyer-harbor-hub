import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";

// Administrator side of the Android receiver (migration 0007). Reads are limited to administrators by
// row-level security; every change goes through a database function that checks the role again.
const db = supabase as unknown as SupabaseClient;

export type DeviceStatus = "PENDING" | "ACTIVE" | "REVOKED";
export type ApplyMode = "AUTO" | "REVIEW_ONLY";

export type DeviceGroup = {
  id: string;
  title: string;
  group_key: string | null;
  created_at: string;
};
export type DeviceEvent = {
  id: string;
  kind: string;
  detail: Record<string, unknown>;
  created_at: string;
};
export type DeviceRow = {
  id: string;
  name: string;
  is_test: boolean;
  status: DeviceStatus;
  apply_mode: ApplyMode;
  created_at: string;
  paired_at: string | null;
  revoked_at: string | null;
  last_seen_at: string | null;
  last_heartbeat_at: string | null;
  last_heartbeat: Record<string, unknown> | null;
  device_model: string | null;
  app_version: string | null;
  test_data_deleted_at: string | null;
  groups: DeviceGroup[];
  events: DeviceEvent[];
  message_count: number;
};

export const DEVICE_STATUS_LABELS: Record<DeviceStatus, string> = {
  PENDING: "Menunggu dipasangkan",
  ACTIVE: "Aktif",
  REVOKED: "Dicabut",
};
export const APPLY_MODE_LABELS: Record<ApplyMode, string> = {
  AUTO: "Otomatis (yang jelas langsung dicatat)",
  REVIEW_ONLY: "Mode bayangan (semua masuk Review Queue)",
};

/** The text of a REJECTED event: counters only, never text or titles. */
export function rejectedText(detail: Record<string, unknown>): string {
  const parts = [
    `${Number(detail["not_group"] ?? 0)} bukan grup`,
    `${Number(detail["not_allowed_group"] ?? 0)} grup tidak diizinkan`,
    `${Number(detail["invalid"] ?? 0)} tidak valid`,
  ];
  // Counted since migration 0011, only when not zero.
  if (detail["group_id_missing"]) parts.push(`${Number(detail["group_id_missing"])} tanpa ID grup`);
  if (detail["renamed"]) parts.push(`${Number(detail["renamed"])} grup berganti nama`);
  return `Ditolak server (tidak disimpan): ${parts.join(", ")}`;
}

export const GAP_REASON_LABELS: Record<string, string> = {
  SUMMARY: "WhatsApp meringkas beberapa pesan; sebagian mungkin terlewat",
  TRUNCATED: "Pesan mungkin terpotong di notifikasi",
  LISTENER_DISCONNECTED: "Penerima notifikasi sempat terputus",
  QUEUE_OVERFLOW: "Antrean di HP penuh",
  FORMAT_UNKNOWN: "Format notifikasi tidak dikenali",
  APP_RESTARTED: "Aplikasi dimulai ulang (HP restart atau aplikasi dihentikan)",
  // Migration 0011: a group is recognised by its WhatsApp group id, never by its name alone.
  GROUP_ID_MISSING: "Notifikasi grup tanpa ID grup WhatsApp; pesan tidak dikirim",
  GROUP_RENAMED: "Grup berganti nama di WhatsApp; hapus grup lama dan daftarkan nama barunya",
  OTHER: "Lainnya",
};

// A device that has not reported for this long is shown as not active.
export const SILENT_AFTER_MINUTES = 15;

export function isSilent(
  device: Pick<DeviceRow, "status" | "last_seen_at">,
  now = Date.now(),
): boolean {
  if (device.status !== "ACTIVE") return false;
  if (!device.last_seen_at) return true;
  return now - new Date(device.last_seen_at).getTime() > SILENT_AFTER_MINUTES * 60_000;
}

const ERROR_TEXT: Record<string, string> = {
  FORBIDDEN: "Hanya Administrator yang dapat mengelola perangkat.",
  NAME_REQUIRED: "Nama perangkat wajib diisi (maksimal 80 karakter).",
  MODE_INVALID: "Mode tidak dikenal.",
  AUTO_MODE_LOCKED:
    "Mode otomatis masih dikunci: HP penerima hanya boleh mode bayangan sampai uji HP fisik selesai dan pemilik mengizinkan.",
  DEVICE_NOT_FOUND: "Perangkat tidak ditemukan.",
  DEVICE_NOT_PENDING: "Kode pasangan baru hanya untuk perangkat yang belum dipasangkan.",
  DEVICE_REVOKED: "Perangkat sudah dicabut.",
  GROUP_TITLE_REQUIRED: "Nama grup wajib diisi.",
  TEST_GROUP_REQUIRED:
    "Tahap uji: nama grup harus diawali [UJI]. Grup operasional tidak boleh dihubungkan.",
  GROUP_EXISTS: "Grup ini sudah ada di daftar.",
  GROUP_NOT_FOUND: "Grup tidak ditemukan.",
  REVOKE_FIRST: "Cabut akses perangkat dulu, baru data ujinya bisa dihapus.",
  NOT_A_TEST_DEVICE: "Hanya data perangkat uji yang bisa dihapus.",
  NOT_TEST_DATA: "Ada pesan yang bukan data uji; penghapusan dibatalkan.",
};

export function deviceErrorMessage(message: string): string {
  const code = Object.keys(ERROR_TEXT).find((key) => message.includes(key));
  return code ? (ERROR_TEXT[code] ?? message) : `Gagal: ${message}`;
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(deviceErrorMessage(error.message));
  return data as T;
}

export const devicesQuery = () =>
  queryOptions({
    queryKey: ["devices"],
    queryFn: async (): Promise<DeviceRow[]> => {
      const { data, error } = await db
        .from("ingest_devices")
        .select(
          "id, name, is_test, status, apply_mode, created_at, paired_at, revoked_at, last_seen_at, last_heartbeat_at, last_heartbeat, device_model, app_version, test_data_deleted_at, groups:ingest_device_groups(id, title, group_key, created_at)",
        )
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message || "Daftar perangkat gagal dimuat.");
      const devices = (data ?? []) as Omit<DeviceRow, "events" | "message_count">[];
      return Promise.all(
        devices.map(async (device) => {
          const [events, messages] = await Promise.all([
            db
              .from("ingest_device_events")
              .select("id, kind, detail, created_at")
              .eq("device_id", device.id)
              .order("created_at", { ascending: false })
              .limit(15),
            db
              .from("incoming_messages")
              .select("id", { count: "exact", head: true })
              .eq("device_id", device.id),
          ]);
          return {
            ...device,
            groups: [...device.groups].sort((a, b) => a.title.localeCompare(b.title)),
            events: (events.data ?? []) as DeviceEvent[],
            message_count: messages.count ?? 0,
          };
        }),
      );
    },
    refetchInterval: 30_000,
  });

export type PairingCode = { device_id: string; pairing_code: string; expires_at: string };

export const createDevice = (name: string, applyMode: ApplyMode) =>
  call<PairingCode>("ingest_device_create", { p_name: name, p_apply_mode: applyMode });
export const newPairingCode = (deviceId: string) =>
  call<PairingCode>("ingest_device_new_code", { p_device_id: deviceId });
export const addDeviceGroup = (deviceId: string, title: string) =>
  call<string>("ingest_device_add_group", { p_device_id: deviceId, p_title: title });
export const removeDeviceGroup = (groupId: string) =>
  call<null>("ingest_device_remove_group", { p_group_id: groupId });
export const setDeviceMode = (deviceId: string, mode: ApplyMode) =>
  call<null>("ingest_device_set_mode", { p_device_id: deviceId, p_apply_mode: mode });
export const revokeDevice = (deviceId: string) =>
  call<null>("ingest_device_revoke", { p_device_id: deviceId });
export const deleteDeviceTestData = (deviceId: string) =>
  call<Record<string, number>>("ingest_device_delete_test_data", { p_device_id: deviceId });

// Stage 0 rule, mirrored from the database: a test device only takes groups named "[UJI] ...".
export function isTestGroupTitle(title: string): boolean {
  return /^\[uji\]/i.test(title.trim());
}
