// After the admin revokes the device: the same key must be refused. Deletes device.json at the end.
import crypto from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
const { device, secret } = JSON.parse(readFileSync(new URL("./device.json", import.meta.url)));
const body = JSON.stringify({
  v: 1,
  items: [
    {
      kind: "message",
      id: "m-after",
      app: "com.whatsapp.w4b",
      group: true,
      group_title: "[UJI] JETTYFLOW BUKTI",
      group_key: "120363000000000088@g.us",
      sender: "UJI",
      text: "[UJI] 10:00 Alongside",
      posted_at: Date.now() - 1000,
      truncated: false,
    },
  ],
});
const ts = String(Date.now()),
  nonce = crypto.randomBytes(12).toString("hex");
const sig = crypto
  .createHmac("sha256", Buffer.from(secret, "base64"))
  .update(`${device}\n${ts}\n${nonce}\n${body}`)
  .digest("hex");
const r = await fetch("https://jettyflow-preview.adriansyahagil97.workers.dev/api/device/push", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    "x-jf-device": device,
    "x-jf-timestamp": ts,
    "x-jf-nonce": nonce,
    "x-jf-signature": sig,
  },
  body,
});
console.log(
  "push after revoke".padEnd(34),
  JSON.stringify({ status: r.status, error: (await r.json()).error }),
);
rmSync(new URL("./device.json", import.meta.url));
