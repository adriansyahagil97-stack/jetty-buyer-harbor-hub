// End-to-end Stage 0 proof (copy kept as evidence) against the LIVE Preview Worker. Usage: node proof.mjs <pairing-code> <tag>
// Prints only results; never prints the device secret.
import crypto from "node:crypto";
const BASE = "https://jettyflow-preview.adriansyahagil97.workers.dev";
const [code, tag] = process.argv.slice(2);
const out = (label, v) => console.log(label.padEnd(34), JSON.stringify(v));
const post = async (path, body, headers = {}) => {
  const r = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
  let j;
  try {
    j = await r.json();
  } catch {
    j = { raw: "non-json" };
  }
  return { status: r.status, body: j };
};
const pair = await post(
  "/api/device/pair",
  JSON.stringify({
    code,
    info: { device_model: "UJI e2e script", app_version: "e2e", android_sdk: "35" },
  }),
);
if (!pair.body.ok) {
  out("pair", pair);
  process.exit(1);
}
out("pair", {
  status: pair.status,
  ok: pair.body.ok,
  device_id: pair.body.device_id,
  secret: "(hidden, " + Buffer.from(pair.body.secret, "base64").length + " bytes)",
});
const device = pair.body.device_id,
  secret = Buffer.from(pair.body.secret, "base64");
const sign = (ts, nonce, body) =>
  crypto.createHmac("sha256", secret).update(`${device}\n${ts}\n${nonce}\n${body}`).digest("hex");
const signed = async (path, bodyObj, opt = {}) => {
  const body = typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj);
  const ts = String(opt.ts ?? Date.now()),
    nonce = opt.nonce ?? crypto.randomBytes(12).toString("hex");
  const sig = opt.sig ?? sign(ts, nonce, body);
  return {
    req: { ts, nonce, sig, body },
    res: await post(path, body, {
      "x-jf-device": device,
      "x-jf-timestamp": ts,
      "x-jf-nonce": nonce,
      "x-jf-signature": sig,
    }),
  };
};
const cfg = await signed("/api/device/config", "{}");
out("config", {
  status: cfg.res.status,
  mode: cfg.res.body.config?.apply_mode,
  groups: cfg.res.body.config?.groups?.map((g) => g.title),
});
const now = Date.now();
const allowed = "[UJI] JETTYFLOW BUKTI";
const msgText =
  "[UJI] JETTY 1\nBBA\nTB UJI TB 08\nBG UJI BG 08\n19-12-2026\n09:15 Arrival at Jetty";
const items = [
  {
    kind: "message",
    id: "m-allowed",
    app: "com.whatsapp.w4b",
    group: true,
    group_title: allowed,
    group_key: "120363000000000088@g.us",
    sender: "UJI Operator",
    text: msgText,
    posted_at: now - 60000,
    truncated: false,
  },
  {
    kind: "message",
    id: "m-private",
    app: "com.whatsapp.w4b",
    group: false,
    group_title: allowed,
    group_key: null,
    sender: "Kontak Pribadi",
    text: `RAHASIA-PRIBADI-${tag} 10:00 Arrival BG UJI`,
    posted_at: now - 50000,
    truncated: false,
  },
  {
    kind: "message",
    id: "m-othergroup",
    app: "com.whatsapp.w4b",
    group: true,
    group_title: "Grup Keluarga",
    group_key: "120363000000000099@g.us",
    sender: "Saudara",
    text: `RAHASIA-GRUP-${tag} 11:00 Arrival`,
    posted_at: now - 40000,
    truncated: false,
  },
  {
    kind: "message",
    id: "m-renamed",
    app: "com.whatsapp.w4b",
    group: true,
    group_title: allowed,
    group_key: "120363000000000077@g.us",
    sender: "Penyusup",
    text: `RAHASIA-GANTINAMA-${tag} 12:00 Arrival`,
    posted_at: now - 35000,
    truncated: false,
  },
  {
    kind: "message",
    id: "m-chatter",
    app: "com.whatsapp.w4b",
    group: true,
    group_title: allowed,
    group_key: "120363000000000088@g.us",
    sender: "UJI Operator",
    text: "[UJI] siap, terima kasih",
    posted_at: now - 30000,
    truncated: false,
  },
  { kind: "gap", id: "g-1", reason: "SUMMARY", group_title: allowed, count: 2, at: now - 20000 },
  {
    kind: "gap",
    id: "g-2",
    reason: "SUMMARY",
    group_title: "Grup Keluarga",
    count: 3,
    at: now - 20000,
  },
  {
    kind: "heartbeat",
    id: "h-1",
    at: now,
    stats: {
      app_version: "e2e",
      queue_size: 0,
      captured: 2,
      phone_number: "RAHASIA-HP",
      contacts: "RAHASIA-KONTAK",
    },
  },
];
const push = await signed("/api/device/push", { v: 1, items });
out("push status", push.res.status);
for (const r of push.res.body.results ?? [])
  out("  item " + r.id, {
    status: r.status,
    activity: r.activity_id ? "yes" : undefined,
    events: r.events_created,
    review: r.review_tasks,
  });
const dup = await signed("/api/device/push", { v: 1, items: [{ ...items[0], id: "m-dup" }] });
out(
  "same message again",
  dup.res.body.results?.map((r) => r.status),
);
const replay = await post("/api/device/push", push.req.body, {
  "x-jf-device": device,
  "x-jf-timestamp": push.req.ts,
  "x-jf-nonce": push.req.nonce,
  "x-jf-signature": push.req.sig,
});
out("replayed request", { status: replay.status, error: replay.body.error });
const badSig = await signed("/api/device/push", { v: 1, items: [] }, { sig: "0".repeat(64) });
out("wrong signature", { status: badSig.res.status, error: badSig.res.body.error });
const stale = await signed(
  "/api/device/push",
  { v: 1, items: [] },
  { ts: Date.now() - 10 * 60000 },
);
out("10-minute-old request", { status: stale.res.status, error: stale.res.body.error });
const tampered = await signed("/api/device/push", { v: 1, items: [] });
const t2 = await post("/api/device/push", JSON.stringify({ v: 1, items: [items[1]] }), {
  "x-jf-device": device,
  "x-jf-timestamp": tampered.req.ts,
  "x-jf-nonce": crypto.randomBytes(12).toString("hex"),
  "x-jf-signature": tampered.req.sig,
});
out("body changed after signing", { status: t2.status, error: t2.body.error });
const { writeFileSync } = await import("node:fs");
writeFileSync(
  new URL("./device.json", import.meta.url),
  JSON.stringify({ device, secret: pair.body.secret }),
  { mode: 0o600 },
);
