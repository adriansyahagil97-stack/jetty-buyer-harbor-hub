import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { messagesFromWebhook, verifyWhatsAppSignature } from "@/lib/intake/whatsapp";

// A made-up payload in the documented webhook shape; no real number or message.
const payload = {
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          field: "messages",
          value: {
            contacts: [{ wa_id: "620000000000", profile: { name: "UJI PENGIRIM" } }],
            messages: [
              {
                id: "wamid.UJI-1",
                from: "620000000000",
                timestamp: "1797638400",
                type: "text",
                text: { body: "[UJI] BG UJI BG 01\n08:30 Alongside" },
                context: { forwarded: true },
              },
              { id: "wamid.UJI-2", from: "620000000000", timestamp: "1797638460", type: "image" },
            ],
          },
        },
        { field: "statuses", value: {} },
      ],
    },
  ],
};

describe("WhatsApp adapter (prepared, not connected)", () => {
  const secret = "uji-app-secret";
  const body = JSON.stringify(payload);
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

  it("accepts a body signed with the app secret", async () => {
    expect(await verifyWhatsAppSignature(body, signature, secret)).toBe(true);
  });

  it("rejects a changed body, a wrong secret or a missing header", async () => {
    expect(await verifyWhatsAppSignature(body + " ", signature, secret)).toBe(false);
    expect(await verifyWhatsAppSignature(body, signature, "other")).toBe(false);
    expect(await verifyWhatsAppSignature(body, null, secret)).toBe(false);
    expect(await verifyWhatsAppSignature(body, "sha1=abc", secret)).toBe(false);
  });

  it("turns text messages into intake messages and skips the rest", () => {
    expect(messagesFromWebhook(payload, { isTest: true })).toEqual([
      {
        channel: "WHATSAPP",
        text: "[UJI] BG UJI BG 01\n08:30 Alongside",
        sentAt: new Date(1797638400 * 1000).toISOString(),
        sourceType: "OTHER",
        chatLabel: "WhatsApp (diteruskan)",
        senderLabel: "UJI PENGIRIM",
        isTest: true,
        externalId: "wamid.UJI-1",
      },
    ]);
  });

  it("ignores payloads that are not WhatsApp messages", () => {
    expect(messagesFromWebhook({ object: "page" }, { isTest: true })).toEqual([]);
    expect(messagesFromWebhook(null, { isTest: true })).toEqual([]);
  });
});
