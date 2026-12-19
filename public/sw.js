// JETTYFLOW service worker. It caches nothing: every page and every piece of data comes from the network,
// so the installed app always shows the latest version and the live database. It exists so Android can
// install JETTYFLOW and list it in the share sheet, and to show a clear page when there is no connection.
const OFFLINE_PAGE = `<!doctype html><html lang="id"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>JETTYFLOW — tidak ada koneksi</title></head>
<body style="font-family:sans-serif;padding:2rem;text-align:center">
<h1 style="font-size:1.4rem">Tidak ada koneksi internet</h1>
<p>Pesan yang dibagikan belum terkirim. Periksa koneksi, lalu bagikan ulang pesannya ke JETTYFLOW.</p>
</body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(OFFLINE_PAGE, {
          status: 503,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    ),
  );
});
