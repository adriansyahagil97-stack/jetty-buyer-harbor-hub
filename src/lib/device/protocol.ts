// Wire format between the "JETTYFLOW Penerima" Android app (android/) and the Worker routes
// /api/device/pair, /api/device/config and /api/device/push. The Kotlin app mirrors these rules
// (android/app/src/main/java/id/jettyflow/penerima/Protocol.kt); keep both in step.
//
// Every request after pairing is signed by the phone with its own secret:
//   signature = hex(HMAC-SHA256(secret, deviceId + "\n" + timestamp + "\n" + nonce + "\n" + body))
// and sent in the headers below. The database (migration 0007) checks the signature, refuses requests
// more than 5 minutes off the server clock and refuses a nonce used before.

export const DEVICE_PROTOCOL_VERSION = 1;
export const MAX_BODY_BYTES = 128 * 1024;
export const MAX_PUSH_ITEMS = 25;
export const MAX_TEXT_LENGTH = 8000;

export const DEVICE_HEADERS = {
  device: "x-jf-device",
  timestamp: "x-jf-timestamp",
  nonce: "x-jf-nonce",
  signature: "x-jf-signature",
} as const;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const SIGNATURE_RE = /^[0-9a-f]{64}$/i;

export function canonicalString(deviceId: string, timestamp: string, nonce: string, body: string) {
  return `${deviceId}\n${timestamp}\n${nonce}\n${body}`;
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Same signature the phone makes. Used by tests and by the documented proof script; the Worker never
// holds a device secret (the database verifies).
export async function signDeviceRequest(
  secretBase64: string,
  deviceId: string,
  timestamp: string,
  nonce: string,
  body: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    fromBase64(secretBase64),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(canonicalString(deviceId, timestamp, nonce, body)),
  );
  return toHex(signature);
}

// Pairing code as shown on the Perangkat page: "ABCDE-FGH23". Letters and digits only, I/L/O/0/1 never used.
export function normalizePairingCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-HJ-KM-NP-Z2-9]{10}$/.test(code) ? code : null;
}

// What the phone sends in a push. The database checks every field again.
export type DeviceMessageItem = {
  kind: "message";
  id: string;
  app?: string;
  group: boolean;
  group_title: string;
  group_key?: string | null;
  sender?: string | null;
  text: string;
  posted_at: number;
  truncated?: boolean;
};
export type DeviceGapItem = {
  kind: "gap";
  id: string;
  reason: string;
  group_title?: string | null;
  count?: number;
  at?: number;
};
export type DeviceHeartbeatItem = {
  kind: "heartbeat";
  id: string;
  at?: number;
  stats?: Record<string, number | boolean | string>;
};
export type DevicePushItem = DeviceMessageItem | DeviceGapItem | DeviceHeartbeatItem;
export type DevicePushBody = { v: number; items: DevicePushItem[] };
