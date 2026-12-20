import { describe, expect, it } from "vitest";

import { httpsRedirect, withSecurityHeaders } from "@/server";

describe("security headers (Tahap 3, T3-02)", () => {
  it("adds frame, sniffing, referrer and HTTPS rules to a page", () => {
    const out = withSecurityHeaders(
      new Response("<p>ok</p>", { headers: { "content-type": "text/html" } }),
    );
    expect(out.headers.get("x-frame-options")).toBe("DENY");
    expect(out.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(out.headers.get("x-content-type-options")).toBe("nosniff");
    expect(out.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(out.headers.get("strict-transport-security")).toBe("max-age=31536000");
    expect(out.headers.get("content-type")).toBe("text/html");
  });

  it("keeps a header a route already set", () => {
    const out = withSecurityHeaders(
      new Response("", { headers: { "referrer-policy": "no-referrer" } }),
    );
    expect(out.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("copies a response whose headers are read-only, keeping status and body", async () => {
    const original = Response.redirect("https://example.test/dashboard", 307);
    const out = withSecurityHeaders(original);
    expect(out.status).toBe(307);
    expect(out.headers.get("location")).toBe("https://example.test/dashboard");
    expect(out.headers.get("x-frame-options")).toBe("DENY");
    expect(await out.text()).toBe("");
  });
});

describe("HTTPS redirect (P-01)", () => {
  it("sends a plain-HTTP page to the same address on HTTPS, keeping path and query", () => {
    const out = httpsRedirect(
      new Request("http://jettyflow-preview.example.workers.dev/activities?jetty=1"),
    );
    expect(out?.status).toBe(308);
    expect(out?.headers.get("location")).toBe(
      "https://jettyflow-preview.example.workers.dev/activities?jetty=1",
    );
  });

  it("uses 308 so a device POST stays a POST after the redirect", () => {
    const out = httpsRedirect(
      new Request("http://jettyflow-preview.example.workers.dev/api/device/push", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(out?.status).toBe(308);
  });

  it("leaves HTTPS and local development untouched", () => {
    expect(httpsRedirect(new Request("https://jettyflow-preview.example.workers.dev/"))).toBeNull();
    expect(httpsRedirect(new Request("http://localhost:8787/dashboard"))).toBeNull();
    expect(httpsRedirect(new Request("http://127.0.0.1:3000/"))).toBeNull();
  });
});
