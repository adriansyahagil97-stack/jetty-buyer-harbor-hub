import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Browser security headers on every response (security audit Tahap 3, T3-02). Only rules that cannot
// break the app: no page may be shown inside another site's frame (clickjacking of buttons such as
// "Proses pesan ini"), no MIME sniffing, no plugins, no <base> rewrite, a short referrer, HTTPS only.
// A full script/style Content-Security-Policy needs the SSR inline scripts mapped first (open item).
const SECURITY_HEADERS: ReadonlyArray<[string, string]> = [
  ["content-security-policy", "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"],
  ["x-frame-options", "DENY"],
  ["x-content-type-options", "nosniff"],
  ["referrer-policy", "strict-origin-when-cross-origin"],
  ["permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()"],
  ["strict-transport-security", "max-age=31536000"],
];

export function withSecurityHeaders(response: Response): Response {
  let out = response;
  try {
    for (const [name, value] of SECURITY_HEADERS) {
      if (!out.headers.has(name)) out.headers.set(name, value);
    }
  } catch {
    // Headers of some responses are read-only: copy the response once, then set them.
    out = new Response(response.body, response);
    for (const [name, value] of SECURITY_HEADERS) {
      if (!out.headers.has(name)) out.headers.set(name, value);
    }
  }
  return out;
}

// Plain-HTTP requests are sent to HTTPS before anything runs (finding P-01): without this a page
// opened as http:// on public Wi-Fi could be read or altered in transit. 308 keeps the method and
// body, so a device POST is not turned into a GET. Local development hosts stay on HTTP.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function httpsRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.protocol !== "http:" || LOCAL_HOSTS.has(url.hostname)) return null;
  url.protocol = "https:";
  return new Response(null, { status: 308, headers: { location: url.toString() } });
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const upgrade = httpsRedirect(request);
    if (upgrade) return withSecurityHeaders(upgrade);
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
