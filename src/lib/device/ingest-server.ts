import {
  DEVICE_HEADERS,
  MAX_BODY_BYTES,
  MAX_PUSH_ITEMS,
  MAX_TEXT_LENGTH,
  NONCE_RE,
  SIGNATURE_RE,
  UUID_RE,
  normalizePairingCode,
} from "@/lib/device/protocol";
import { markLookAlikeBarges } from "@/lib/intake/pipeline";
import { RULES_READER_NAME, readWithRules } from "@/lib/intake/rules-reader";
import type { ExtractionItem } from "@/lib/intake/types";

// Server side of the Android receiver (Worker routes under /api/device/). The Worker holds no device
// secret and no database secret: it calls three database functions with the public key, and the
// database checks each phone's signature (migration 0007). The Worker only:
//   * refuses malformed or oversized requests before they reach the database,
//   * runs the same rule reader as the paste page on each received message text,
//   * passes the exact signed body through unchanged.
// Message text is never written to logs here.

export type RpcResult = { ok: true; data: unknown } | { ok: false; status: number; code: string };
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<RpcResult>;

const DB_ERROR_CODES = [
  "UNAUTHORIZED",
  "STALE_REQUEST",
  "REPLAYED_REQUEST",
  "RATE_LIMITED",
  "FORBIDDEN",
  "BODY_INVALID",
  "READINGS_INVALID",
  "READER_INVALID",
] as const;

const HTTP_STATUS: Record<string, number> = {
  UNAUTHORIZED: 401,
  STALE_REQUEST: 401,
  REPLAYED_REQUEST: 409,
  RATE_LIMITED: 429,
  PAIRING_LOCKED: 429,
  FORBIDDEN: 403,
  BODY_INVALID: 400,
  READINGS_INVALID: 400,
  READER_INVALID: 400,
  CODE_INVALID: 400,
  REQUEST_INVALID: 400,
  BODY_TOO_LARGE: 413,
  SERVER_NOT_CONFIGURED: 503,
  DATABASE_ERROR: 502,
};

// PostgREST RPC with the public (anon) key. Works with both key formats: a new "sb_publishable_" key
// goes in the apikey header only; a legacy JWT key also as the bearer token.
export function postgrestRpc(baseUrl: string, key: string, fetchImpl: typeof fetch = fetch): Rpc {
  const root = baseUrl.replace(/\/+$/, "");
  return async (fn, args) => {
    const headers: Record<string, string> = {
      apikey: key,
      "content-type": "application/json",
      accept: "application/json",
    };
    if (!key.startsWith("sb_")) headers["authorization"] = `Bearer ${key}`;
    let response: Response;
    try {
      response = await fetchImpl(`${root}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers,
        body: JSON.stringify(args),
      });
    } catch {
      return { ok: false, status: 502, code: "DATABASE_ERROR" };
    }
    const text = await response.text();
    if (response.ok) {
      try {
        return { ok: true, data: text ? (JSON.parse(text) as unknown) : null };
      } catch {
        return { ok: false, status: 502, code: "DATABASE_ERROR" };
      }
    }
    let message = "";
    try {
      message = String((JSON.parse(text) as { message?: unknown }).message ?? "");
    } catch {
      message = "";
    }
    const code = DB_ERROR_CODES.find((known) => message.includes(known)) ?? "DATABASE_ERROR";
    return { ok: false, status: HTTP_STATUS[code] ?? 502, code };
  };
}

export function rpcFromEnv(env: Record<string, string | undefined>): Rpc | null {
  const url = env["SUPABASE_URL"];
  const key = env["SUPABASE_PUBLISHABLE_KEY"];
  return url && key ? postgrestRpc(url, key) : null;
}

// What the /api/device routes use. Runtime variables win; otherwise the build variables the web app
// already uses (the same public URL and publishable key, never a secret key).
export function rpcFromRuntime(): Rpc | null {
  return rpcFromEnv({
    SUPABASE_URL: process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"],
    SUPABASE_PUBLISHABLE_KEY:
      process.env["SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function fail(code: string): Response {
  // server_time lets the phone correct its clock after STALE_REQUEST.
  return json({ ok: false, error: code, server_time: Date.now() }, HTTP_STATUS[code] ?? 400);
}

// The device routes only take POST. Without this, other methods fall through to the app's page.
export function methodNotAllowed(): Response {
  const response = json({ ok: false, error: "METHOD_NOT_ALLOWED", server_time: Date.now() }, 405);
  response.headers.set("allow", "POST");
  return response;
}

async function readBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return null;
  const body = await request.text();
  return new TextEncoder().encode(body).length > MAX_BODY_BYTES ? null : body;
}

type Signed = { device: string; timestamp: number; nonce: string; signature: string; body: string };

async function readSigned(request: Request): Promise<Signed | Response> {
  if (request.method !== "POST") return fail("REQUEST_INVALID");
  const device = request.headers.get(DEVICE_HEADERS.device) ?? "";
  const timestamp = request.headers.get(DEVICE_HEADERS.timestamp) ?? "";
  const nonce = request.headers.get(DEVICE_HEADERS.nonce) ?? "";
  const signature = request.headers.get(DEVICE_HEADERS.signature) ?? "";
  if (
    !UUID_RE.test(device) ||
    !/^\d{12,14}$/.test(timestamp) ||
    !NONCE_RE.test(nonce) ||
    !SIGNATURE_RE.test(signature)
  ) {
    return fail("UNAUTHORIZED");
  }
  const body = await readBody(request);
  if (body === null) return fail("BODY_TOO_LARGE");
  return { device, timestamp: Number(timestamp), nonce, signature: signature.toLowerCase(), body };
}

export async function handlePair(request: Request, rpc: Rpc | null): Promise<Response> {
  if (!rpc) return fail("SERVER_NOT_CONFIGURED");
  if (request.method !== "POST") return fail("REQUEST_INVALID");
  const raw = await readBody(request);
  if (raw === null) return fail("BODY_TOO_LARGE");
  let parsed: { code?: unknown; info?: unknown };
  try {
    parsed = JSON.parse(raw) as { code?: unknown; info?: unknown };
  } catch {
    return fail("REQUEST_INVALID");
  }
  const code = typeof parsed.code === "string" ? normalizePairingCode(parsed.code) : null;
  if (!code) return fail("CODE_INVALID");
  const info: Record<string, string> = {};
  if (parsed.info && typeof parsed.info === "object") {
    for (const key of ["device_model", "app_version", "android_sdk"]) {
      const value = (parsed.info as Record<string, unknown>)[key];
      if (typeof value === "string") info[key] = value.slice(0, 80);
    }
  }
  const result = await rpc("ingest_device_pair", { p_code: code, p_info: info });
  if (!result.ok) return fail(result.code);
  const data = result.data as { ok?: boolean; error?: string };
  if (!data?.ok) return fail(data?.error ?? "CODE_INVALID");
  return json(data);
}

export async function handleConfig(request: Request, rpc: Rpc | null): Promise<Response> {
  if (!rpc) return fail("SERVER_NOT_CONFIGURED");
  const signed = await readSigned(request);
  if (signed instanceof Response) return signed;
  const result = await rpc("ingest_device_config", {
    p_device_id: signed.device,
    p_ts: signed.timestamp,
    p_nonce: signed.nonce,
    p_body: signed.body,
    p_signature: signed.signature,
  });
  if (!result.ok) return fail(result.code);
  return json({ ok: true, server_time: Date.now(), config: result.data });
}

// What the rule reader finds in each received message text, keyed by the phone's item id.
export function readingsFor(body: unknown): Record<string, ExtractionItem[]> | null {
  if (!body || typeof body !== "object") return null;
  const items = (body as { items?: unknown }).items;
  if (!Array.isArray(items) || items.length > MAX_PUSH_ITEMS) return null;
  const readings: Record<string, ExtractionItem[]> = {};
  const seen = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== "object") return null;
    const { kind, id, text, posted_at } = item as {
      kind?: unknown;
      id?: unknown;
      text?: unknown;
      posted_at?: unknown;
    };
    // Readings are keyed by item id, so every item needs its own id: an empty or repeated id would
    // leave a message without its reading, or give it another message's reading. The app always
    // sends a fresh UUID; anything else is a malformed request and the whole batch is refused.
    if (typeof id !== "string" || id.length === 0 || id.length > 64 || seen.has(id)) return null;
    seen.add(id);
    if (kind !== "message") continue;
    if (typeof text !== "string" || text.trim() === "" || text.length > MAX_TEXT_LENGTH) continue;
    const sentAt = typeof posted_at === "number" && Number.isFinite(posted_at) ? posted_at : null;
    // The Worker cannot read the activity list, so an arrival read here always goes to review
    // (markLookAlikeBarges with no list): a look-alike barge name never opens a second activity.
    readings[id] = markLookAlikeBarges(readWithRules(text, { sentAt }), null) as ExtractionItem[];
  }
  return readings;
}

export async function handlePush(request: Request, rpc: Rpc | null): Promise<Response> {
  if (!rpc) return fail("SERVER_NOT_CONFIGURED");
  const signed = await readSigned(request);
  if (signed instanceof Response) return signed;
  let body: unknown;
  try {
    body = JSON.parse(signed.body);
  } catch {
    return fail("BODY_INVALID");
  }
  const readings = readingsFor(body);
  if (!readings) return fail("BODY_INVALID");
  const result = await rpc("ingest_device_push", {
    p_device_id: signed.device,
    p_ts: signed.timestamp,
    p_nonce: signed.nonce,
    p_body: signed.body, // exactly what the phone signed
    p_signature: signed.signature,
    p_reader: RULES_READER_NAME,
    p_readings: readings,
  });
  if (!result.ok) return fail(result.code);
  return json({ ok: true, server_time: Date.now(), ...(result.data as object) });
}
