// Local stand-in for the Supabase API gateway: /rest/v1/* -> PostgREST. Test use only.
const target = process.env.PGRST ?? "http://127.0.0.1:54330";
let down = false;
Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env.PORT ?? 54321),
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/__down") {
      down = true;
      return new Response("down");
    }
    if (url.pathname === "/__up") {
      down = false;
      return new Response("up");
    }
    if (down) return new Response("upstream unavailable", { status: 503 });
    if (!url.pathname.startsWith("/rest/v1")) return new Response("not found", { status: 404 });
    const headers = new Headers(req.headers);
    headers.delete("host");
    const res = await fetch(target + url.pathname.slice("/rest/v1".length) + url.search, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
    });
    return new Response(res.body, { status: res.status, headers: res.headers });
  },
});
