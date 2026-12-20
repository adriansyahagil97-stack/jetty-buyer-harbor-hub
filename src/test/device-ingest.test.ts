import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  handleConfig,
  handlePair,
  handlePush,
  methodNotAllowed,
  postgrestRpc,
  readingsFor,
  type Rpc,
} from "@/lib/device/ingest-server";
import {
  DEVICE_HEADERS,
  canonicalString,
  normalizePairingCode,
  signDeviceRequest,
} from "@/lib/device/protocol";

const DEVICE = "6f1d2c3b-4a59-4e8f-9a0b-1c2d3e4f5a6b";
const SECRET = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");

function signedRequest(path: string, body: string, headers: Record<string, string> = {}) {
  return new Request(`https://example.test${path}`, {
    method: "POST",
    headers: {
      [DEVICE_HEADERS.device]: DEVICE,
      [DEVICE_HEADERS.timestamp]: String(Date.now()),
      [DEVICE_HEADERS.nonce]: "n0nce-0123456789abcdef",
      [DEVICE_HEADERS.signature]: "a".repeat(64),
      ...headers,
    },
    body,
  });
}

function rpcReturning(result: Awaited<ReturnType<Rpc>>) {
  return vi.fn<Rpc>(async () => result);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("device protocol", () => {
  it("signs exactly like HMAC-SHA256 over id, time, nonce and body", async () => {
    const body = '{"v":1,"items":[]}';
    const expected = createHmac("sha256", Buffer.from(SECRET, "base64"))
      .update(`${DEVICE}\n1766140000000\nabcabcabcabcabcabc\n${body}`, "utf8")
      .digest("hex");
    expect(canonicalString(DEVICE, "1766140000000", "abcabcabcabcabcabc", body)).toBe(
      `${DEVICE}\n1766140000000\nabcabcabcabcabcabc\n${body}`,
    );
    await expect(
      signDeviceRequest(SECRET, DEVICE, "1766140000000", "abcabcabcabcabcabc", body),
    ).resolves.toBe(expected);
  });

  it("accepts only pairing codes from the code alphabet", () => {
    expect(normalizePairingCode("abcde-fgh23")).toBe("ABCDEFGH23");
    expect(normalizePairingCode("ABCDE FGH23")).toBe("ABCDEFGH23");
    expect(normalizePairingCode("ABCDE-FGH2")).toBeNull();
    expect(normalizePairingCode("ABCDE-FGHI0")).toBeNull(); // I and 0 are never used
    expect(normalizePairingCode("'; drop table x; --")).toBeNull();
  });
});

describe("pairing", () => {
  it("refuses a malformed code without asking the database", async () => {
    const rpc = rpcReturning({ ok: true, data: {} });
    const response = await handlePair(
      new Request("https://example.test/api/device/pair", {
        method: "POST",
        body: JSON.stringify({ code: "12" }),
      }),
      rpc,
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: "CODE_INVALID" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes the normalised code and only whitelisted phone details", async () => {
    const rpc = rpcReturning({ ok: true, data: { ok: true, device_id: DEVICE, secret: SECRET } });
    const response = await handlePair(
      new Request("https://example.test/api/device/pair", {
        method: "POST",
        body: JSON.stringify({
          code: "abcde-fgh23",
          info: { device_model: "UJI Pixel", app_version: "0.1.0", contacts: ["Budi"] },
        }),
      }),
      rpc,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(rpc).toHaveBeenCalledWith("ingest_device_pair", {
      p_code: "ABCDEFGH23",
      p_info: { device_model: "UJI Pixel", app_version: "0.1.0" },
    });
  });

  it("reports a wrong code and a locked pairing", async () => {
    const wrong = await handlePair(
      new Request("https://example.test/api/device/pair", {
        method: "POST",
        body: JSON.stringify({ code: "ABCDE-FGH23" }),
      }),
      rpcReturning({ ok: true, data: { ok: false, error: "CODE_INVALID" } }),
    );
    expect(wrong.status).toBe(400);
    const locked = await handlePair(
      new Request("https://example.test/api/device/pair", {
        method: "POST",
        body: JSON.stringify({ code: "ABCDE-FGH23" }),
      }),
      rpcReturning({ ok: true, data: { ok: false, error: "PAIRING_LOCKED" } }),
    );
    expect(locked.status).toBe(429);
  });

  it("answers 503 when the server has no database settings", async () => {
    const response = await handlePair(
      new Request("https://example.test/api/device/pair", { method: "POST", body: "{}" }),
      null,
    );
    expect(response.status).toBe(503);
  });
});

describe("signed requests", () => {
  it("refuses a request without valid signature headers before the database", async () => {
    const rpc = rpcReturning({ ok: true, data: {} });
    const response = await handleConfig(
      signedRequest("/api/device/config", "{}", {
        [DEVICE_HEADERS.signature]: "bukan-tanda-tangan",
      }),
      rpc,
    );
    expect(response.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("refuses an oversized body", async () => {
    const rpc = rpcReturning({ ok: true, data: {} });
    const response = await handlePush(
      signedRequest("/api/device/push", "x".repeat(130 * 1024)),
      rpc,
    );
    expect(response.status).toBe(413);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps database refusals to HTTP codes and gives the server time", async () => {
    for (const [code, status] of [
      ["UNAUTHORIZED", 401],
      ["STALE_REQUEST", 401],
      ["REPLAYED_REQUEST", 409],
      ["RATE_LIMITED", 429],
      ["FORBIDDEN", 403],
    ] as const) {
      const response = await handleConfig(
        signedRequest("/api/device/config", "{}"),
        rpcReturning({ ok: false, status, code }),
      );
      expect(response.status).toBe(status);
      const body = (await response.json()) as { error: string; server_time: number };
      expect(body.error).toBe(code);
      expect(typeof body.server_time).toBe("number");
    }
  });
});

describe("push", () => {
  const body = JSON.stringify({
    v: 1,
    items: [
      {
        kind: "message",
        id: "m1",
        group: true,
        group_title: "[UJI] JETTYFLOW",
        sender: "UJI Operator",
        text: "BG UJI BG 05\n19:55 Stop Loading hujan",
        posted_at: Date.now() - 60000,
      },
      { kind: "heartbeat", id: "h1", stats: { queue_size: 0 } },
      { kind: "gap", id: "g1", reason: "SUMMARY", count: 3 },
    ],
  });

  it("reads each message with the rule reader and passes the signed body unchanged", async () => {
    const rpc = rpcReturning({ ok: true, data: { results: [], apply_mode: "AUTO" } });
    const response = await handlePush(signedRequest("/api/device/push", body), rpc);
    expect(response.status).toBe(200);
    const [fn, args] = rpc.mock.calls[0] ?? [];
    expect(fn).toBe("ingest_device_push");
    expect(args?.["p_body"]).toBe(body);
    expect(args?.["p_reader"]).toBe("rules-v2");
    const readings = args?.["p_readings"] as Record<string, Array<Record<string, unknown>>>;
    expect(Object.keys(readings)).toEqual(["m1"]);
    expect(readings["m1"]?.[0]).toMatchObject({
      event_type: "STOP_LOADING",
      time: "19:55",
      date: null,
      bg: "UJI BG 05",
      reason: "hujan",
      evidence: "19:55 Stop Loading hujan",
    });
  });

  it("refuses broken JSON and more than 25 items", async () => {
    const rpc = rpcReturning({ ok: true, data: {} });
    expect((await handlePush(signedRequest("/api/device/push", "{rusak"), rpc)).status).toBe(400);
    const many = JSON.stringify({
      v: 1,
      items: Array.from({ length: 26 }, (_, i) => ({ kind: "heartbeat", id: `h${i}` })),
    });
    expect((await handlePush(signedRequest("/api/device/push", many), rpc)).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("never applies an arrival read on the Worker automatically (no activity list there)", () => {
    const readings = readingsFor({
      items: [
        {
          kind: "message",
          id: "a1",
          text: "[UJI] JETTY 1 BBA\nBG UJI BG 05\n19-12-2026\n08:00 Arrival",
          posted_at: Date.UTC(2026, 11, 19, 1, 0),
        },
      ],
    });
    expect(readings?.["a1"]?.[0]).toMatchObject({ event_type: "ARV", confidence: "low" });
  });

  it("uses the phone's post time to refuse a written time that is later", () => {
    const readings = readingsFor({
      items: [
        {
          kind: "message",
          id: "s1",
          text: "[UJI] BG UJI BG 05\n19-12-2026 18:00 Stop loading hujan",
          posted_at: Date.UTC(2026, 11, 19, 2, 0), // 10:00 WITA
        },
      ],
    });
    expect(readings?.["s1"]?.[0]).toMatchObject({ event_type: "STOP_LOADING", confidence: "low" });
  });

  it("skips unreadable items instead of guessing", () => {
    expect(
      readingsFor({
        items: [
          { kind: "message", id: "x", text: "" },
          { kind: "message", id: "y", text: 5 },
          { kind: "gap", id: "z", text: "08:00 Alongside" },
        ],
      }),
    ).toEqual({});
  });

  // Tahap 2: readings are keyed by item id, so a missing or repeated id would leave a message
  // without its reading or hand it another message's reading. The whole batch is refused.
  it("refuses a batch with an empty, missing, too long or repeated item id", async () => {
    const message = (id: unknown, text = "19:55 Stop Loading hujan") => ({
      kind: "message",
      id,
      group: true,
      group_title: "[UJI] JETTYFLOW",
      text,
      posted_at: Date.now(),
    });
    expect(readingsFor({ items: [message("")] })).toBeNull();
    expect(readingsFor({ items: [message(undefined)] })).toBeNull();
    expect(readingsFor({ items: [message(5)] })).toBeNull();
    expect(readingsFor({ items: [message("x".repeat(65))] })).toBeNull();
    expect(
      readingsFor({ items: [message("a"), message("a", "20:10 Continue Loading Gunung 3")] }),
    ).toBeNull();
    expect(readingsFor({ items: [message("a"), { kind: "heartbeat", id: "a" }] })).toBeNull();
    expect(readingsFor({ items: [null] })).toBeNull();
    expect(Object.keys(readingsFor({ items: [message("a"), message("b")] }) ?? {})).toEqual([
      "a",
      "b",
    ]);

    const rpc = rpcReturning({ ok: true, data: {} });
    const repeated = JSON.stringify({ v: 1, items: [message("a"), message("a")] });
    const response = await handlePush(signedRequest("/api/device/push", repeated), rpc);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ ok: false, error: "BODY_INVALID" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers other methods than POST with 405 and no page", async () => {
    const response = methodNotAllowed();
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toMatchObject({ ok: false, error: "METHOD_NOT_ALLOWED" });
  });

  it("never writes message text to the logs", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    await handlePush(
      signedRequest("/api/device/push", body),
      rpcReturning({ ok: false, status: 502, code: "DATABASE_ERROR" }),
    );
    for (const spy of spies) {
      for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain("Stop Loading");
    }
  });
});

describe("database call", () => {
  it("sends a new publishable key only as apikey, a legacy key also as bearer", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    await postgrestRpc("https://db.test/", "sb_publishable_x", fetchImpl)("f", { a: 1 });
    await postgrestRpc("https://db.test", "eyJhbGciOi.legacy", fetchImpl)("f", { a: 1 });
    const [url, first] = (fetchImpl.mock.calls[0] ?? []) as unknown as [string, RequestInit];
    const [, second] = (fetchImpl.mock.calls[1] ?? []) as unknown as [string, RequestInit];
    expect(url).toBe("https://db.test/rest/v1/rpc/f");
    expect(first.headers).toMatchObject({ apikey: "sb_publishable_x" });
    expect(first.headers).not.toHaveProperty("authorization");
    expect(second.headers).toMatchObject({ authorization: "Bearer eyJhbGciOi.legacy" });
  });

  it("turns a database exception into its code", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response('{"code":"P0001","message":"REPLAYED_REQUEST"}', {
          status: 400,
        }),
    );
    await expect(postgrestRpc("https://db.test", "k", fetchImpl)("f", {})).resolves.toEqual({
      ok: false,
      status: 409,
      code: "REPLAYED_REQUEST",
    });
    const unknown = vi.fn(async () => new Response("boom", { status: 500 }));
    await expect(postgrestRpc("https://db.test", "k", unknown)("f", {})).resolves.toEqual({
      ok: false,
      status: 502,
      code: "DATABASE_ERROR",
    });
  });
});
