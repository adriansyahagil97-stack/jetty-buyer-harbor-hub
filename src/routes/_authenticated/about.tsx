import { createFileRoute } from "@tanstack/react-router";
import {
  ClipboardCheck,
  FileText,
  MessageSquareText,
  ScrollText,
  Ship,
  Smartphone,
  type LucideIcon,
} from "lucide-react";

import { Brand } from "@/components/brand";
import { PRODUCT_CATEGORY, PRODUCT_NAME, PRODUCT_TAGLINE } from "@/lib/product";
import { WITA_LABEL } from "@/lib/wita";

export const Route = createFileRoute("/_authenticated/about")({
  head: () => ({
    meta: [
      { title: "About — JETTYFLOW" },
      { name: "description", content: "Tentang JETTYFLOW — Jetty Management System." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "About — JETTYFLOW" },
      { property: "og:description", content: "Tentang JETTYFLOW — Jetty Management System." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AboutPage,
});

// Only modules that exist in this version are listed.
const MODULES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Ship,
    title: "Barge Activities",
    text: "Aktivitas tongkang dari ARV, A/S, HCI & IDS, loading, Stop/Continue Loading, sampai CSOF.",
  },
  {
    icon: MessageSquareText,
    title: "Incoming Messages",
    text: "Pesan operasional ditempel atau dibagikan dari Android, disimpan apa adanya sebagai bukti, lalu dibaca sistem.",
  },
  {
    icon: ClipboardCheck,
    title: "Review Center",
    text: "Pesan yang tidak pasti tidak ditebak: masuk Review untuk disetujui, diubah, atau ditolak oleh orang.",
  },
  {
    icon: FileText,
    title: "Daily Activity Report",
    text: "Laporan disusun otomatis dari event yang benar-benar tersimpan, urut waktu, dalam WITA.",
  },
  {
    icon: ScrollText,
    title: "Jejak audit",
    text: "Setiap perubahan dan keputusan Review tercatat: siapa, kapan, nilai lama, nilai baru, dan alasan.",
  },
  {
    icon: Smartphone,
    title: "Perangkat Penerima",
    text: "Aplikasi penerima Android masih tahap uji dan belum dihubungkan ke HP operasional.",
  },
];

function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="rounded-lg border bg-card px-5 py-6 sm:px-7">
        <Brand />
        <h1 className="mt-5 font-display text-2xl font-semibold sm:text-3xl">
          {PRODUCT_NAME} — {PRODUCT_CATEGORY}
        </h1>
        <p className="mt-3 text-muted-foreground">
          {PRODUCT_NAME} adalah Jetty Management System untuk mengelola, memantau, dan
          mengotomatiskan operasional harian jetty dan tongkang: penerimaan pesan operasional,
          pelacakan aktivitas tongkang, validasi event, pemantauan jetty, pengelolaan data, dan
          Daily Activity Report otomatis.
        </p>
        <p className="mt-4 text-sm font-medium text-primary">{PRODUCT_TAGLINE}</p>
      </div>

      <section>
        <h2 className="font-display text-lg font-semibold">Modul</h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {MODULES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="rounded-lg border bg-card px-4 py-3">
              <p className="flex items-center gap-2 font-medium">
                <Icon className="size-4 text-primary" aria-hidden="true" />
                {title}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border bg-card px-5 py-4 text-sm">
        <h2 className="font-display text-lg font-semibold">Ketentuan operasional</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>
            Perusahaan: BBA (Berau Bara Abadi) dan BC (Berau Coal). Lokasi: Jetty 1 dan Jetty 2.
          </li>
          <li>Semua waktu dalam {WITA_LABEL}, format DD-MM-YYYY dan 24 jam.</li>
          <li>Perhitungan operasional memakai aturan sistem yang pasti, bukan perkiraan AI.</li>
          <li>
            ETA, rencana, dan pesan yang tidak pasti tidak dicatat sebagai event aktual, melainkan
            masuk Review.
          </li>
        </ul>
      </section>
    </div>
  );
}
