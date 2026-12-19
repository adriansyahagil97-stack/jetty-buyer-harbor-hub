import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { savePendingShare, sharedText } from "@/lib/intake/share";

// Target of the Android share sheet (manifest.webmanifest → share_target, GET).
// The text is held in this browser only until the Pesan Masuk page sends it through the intake pipeline,
// so a shared message survives the sign-in page and is never typed again.
type ShareSearch = { title?: string; text?: string; url?: string };

const asText = (value: unknown) => (typeof value === "string" ? value : undefined);

export const Route = createFileRoute("/share")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): ShareSearch => {
    const out: ShareSearch = {};
    const title = asText(search["title"]);
    const text = asText(search["text"]);
    const url = asText(search["url"]);
    if (title) out.title = title;
    if (text) out.text = text;
    if (url) out.url = url;
    return out;
  },
  head: () => ({
    meta: [{ title: "Menerima pesan — JETTYFLOW" }, { name: "robots", content: "noindex" }],
  }),
  component: SharePage,
});

function SharePage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const handled = useRef(false);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;
    const text = sharedText(search);
    if (!text) {
      setEmpty(true);
      return;
    }
    savePendingShare(text);
    // replace: the shared text is not kept in the history or the address bar.
    void navigate({ to: "/intake", replace: true });
  }, [search, navigate]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <Brand />
      {empty ? (
        <>
          <p className="font-medium">Tidak ada teks yang dibagikan.</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Pilih pesan teks di WhatsApp, ketuk Bagikan, lalu pilih JETTYFLOW.
          </p>
          <Button asChild>
            <Link to="/intake">Buka Pesan Masuk</Link>
          </Button>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Menerima pesan…</p>
      )}
    </main>
  );
}
