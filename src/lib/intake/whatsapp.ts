import type { InboundMessage } from "@/lib/intake/types";

// WhatsApp Cloud API adapter (prepared, not connected). No route uses this yet and no WhatsApp
// number is linked. When the owner approves a number, a server route will:
//   1. answer Meta's verification request (hub.verify_token),
//   2. check X-Hub-Signature-256 with verifyWhatsAppSignature before trusting the body,
//   3. turn the payload into InboundMessages with messagesFromWebhook,
//   4. pass each one to runIntake (src/lib/intake/pipeline.ts) with a server-side database client.

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Constant-time comparison of two equal-length hex strings.
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Meta signs the raw request body with the app secret: header "sha256=<hex HMAC-SHA256>".
export async function verifyWhatsAppSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): Promise<boolean> {
  if (!signatureHeader || !appSecret) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  return sameHex(toHex(signature), (match[1] ?? "").toLowerCase());
}

type WebhookText = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  context?: { forwarded?: boolean; frequently_forwarded?: boolean };
};
type WebhookValue = {
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: WebhookText[];
};
type WebhookPayload = {
  object?: string;
  entry?: { changes?: { field?: string; value?: WebhookValue }[] }[];
};

// Text messages only; status updates, media and reactions are ignored at this stage.
export function messagesFromWebhook(
  payload: unknown,
  options: { isTest: boolean },
): InboundMessage[] {
  const body = payload as WebhookPayload;
  if (body?.object !== "whatsapp_business_account") return [];
  const out: InboundMessage[] = [];
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const value = change.value ?? {};
      for (const message of value.messages ?? []) {
        const text = message.text?.body;
        if (message.type !== "text" || !text || !message.id) continue;
        const seconds = Number(message.timestamp);
        const contact = value.contacts?.find((c) => c.wa_id === message.from);
        const forwarded = message.context?.forwarded || message.context?.frequently_forwarded;
        out.push({
          channel: "WHATSAPP",
          text,
          sentAt:
            Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null,
          sourceType: "OTHER",
          chatLabel: forwarded ? "WhatsApp (diteruskan)" : "WhatsApp",
          senderLabel: contact?.profile?.name ?? message.from ?? null,
          isTest: options.isTest,
          externalId: message.id,
        });
      }
    }
  }
  return out;
}
