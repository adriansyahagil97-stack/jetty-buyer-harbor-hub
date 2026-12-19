import { Link, createFileRoute, redirect, useNavigate } from "@tanstack/react-router";

import { hasPendingShare } from "@/lib/intake/share";
import { MailCheck } from "lucide-react";
import { useState, type FormEvent } from "react";

import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage } from "@/lib/account";

type Mode = "masuk" | "daftar" | "lupa";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { mode?: "daftar" | "lupa" } => {
    const mode = search["mode"];
    return mode === "daftar" || mode === "lupa" ? { mode } : {};
  },
  beforeLoad: async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session) throw redirect({ to: hasPendingShare() ? "/intake" : "/dashboard" });
  },
  head: () => ({
    meta: [
      { title: "Masuk — JETTYFLOW" },
      {
        name: "description",
        content: "Masuk ke JETTYFLOW untuk mengelola aktivitas jetty dan tongkang.",
      },
      { property: "og:title", content: "Masuk — JETTYFLOW" },
      {
        property: "og:description",
        content: "Masuk ke JETTYFLOW untuk mengelola aktivitas jetty dan tongkang.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const copy: Record<Mode, { title: string; intro: string; submit: string }> = {
  masuk: {
    title: "Masuk",
    intro: "Gunakan email dan kata sandi akun JETTYFLOW Anda.",
    submit: "Masuk",
  },
  daftar: {
    title: "Daftar akun",
    intro: "Akun baru perlu diberi peran oleh Administrator sebelum dapat melihat data.",
    submit: "Daftar",
  },
  lupa: {
    title: "Lupa kata sandi",
    intro: "Masukkan email Anda. Kami akan mengirim tautan untuk membuat kata sandi baru.",
    submit: "Kirim tautan",
  },
};

function AuthPage() {
  const search = Route.useSearch();
  const mode: Mode = search.mode ?? "masuk";
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<{ kind: "confirm" | "reset"; email: string } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const address = email.trim().toLowerCase();
    if (mode === "daftar" && fullName.trim().length < 2) {
      setError("Isi nama lengkap Anda.");
      return;
    }
    if (mode !== "lupa" && password.length < 8) {
      setError("Kata sandi minimal 8 karakter.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "masuk") {
        const { error: failure } = await supabase.auth.signInWithPassword({
          email: address,
          password,
        });
        if (failure) return setError(authErrorMessage(failure.message));
        // A message shared from WhatsApp while signed out is waiting on the Pesan Masuk page.
        await navigate({ to: hasPendingShare() ? "/intake" : "/dashboard" });
      } else if (mode === "daftar") {
        const { data, error: failure } = await supabase.auth.signUp({
          email: address,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName.trim() },
          },
        });
        if (failure) return setError(authErrorMessage(failure.message));
        // An address that already has an account comes back without identities.
        if (data.user && data.user.identities?.length === 0) {
          return setError("Email ini sudah terdaftar. Silakan masuk.");
        }
        if (data.session) await navigate({ to: "/dashboard" });
        else setSentTo({ kind: "confirm", email: address });
      } else {
        const { error: failure } = await supabase.auth.resetPasswordForEmail(address, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (failure) return setError(authErrorMessage(failure.message));
        setSentTo({ kind: "reset", email: address });
      }
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <AuthShell>
        <MailCheck className="size-10 text-primary" aria-hidden="true" />
        <h1 className="mt-4 font-display text-3xl font-semibold tracking-wide">
          Periksa email Anda
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {sentTo.kind === "confirm"
            ? "Kami mengirim tautan konfirmasi ke "
            : "Jika email terdaftar, tautan untuk membuat kata sandi baru dikirim ke "}
          <span className="font-mono text-foreground">{sentTo.email}</span>.
          {sentTo.kind === "confirm" ? " Buka tautan itu, lalu masuk." : ""}
        </p>
        <Button asChild variant="outline" className="mt-6 w-full">
          <Link to="/auth" onClick={() => setSentTo(null)}>
            Kembali ke halaman masuk
          </Link>
        </Button>
      </AuthShell>
    );
  }

  const text = copy[mode];

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-semibold tracking-wide">{text.title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{text.intro}</p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
        {mode === "daftar" ? (
          <div className="space-y-1.5">
            <Label htmlFor="fullName">Nama lengkap</Label>
            <Input
              id="fullName"
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={100}
            />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            maxLength={255}
          />
        </div>
        {mode !== "lupa" ? (
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <Label htmlFor="password">Kata sandi</Label>
              {mode === "masuk" ? (
                <Link
                  to="/auth"
                  search={{ mode: "lupa" }}
                  onClick={() => setError(null)}
                  className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
                >
                  Lupa kata sandi?
                </Link>
              ) : null}
            </div>
            <Input
              id="password"
              type="password"
              autoComplete={mode === "masuk" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              maxLength={72}
            />
            {mode === "daftar" ? (
              <p className="text-xs text-muted-foreground">Minimal 8 karakter.</p>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}

        <Button type="submit" className="w-full" disabled={busy || email.trim() === ""}>
          {busy ? "Memproses…" : text.submit}
        </Button>
      </form>

      <p className="mt-6 text-sm text-muted-foreground">
        {mode === "masuk" ? (
          <>
            Belum punya akun?{" "}
            <Link
              to="/auth"
              search={{ mode: "daftar" }}
              onClick={() => setError(null)}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Daftar
            </Link>
          </>
        ) : (
          <>
            {mode === "daftar" ? "Sudah punya akun? " : "Ingat kata sandi Anda? "}
            <Link
              to="/auth"
              onClick={() => setError(null)}
              className="font-medium text-foreground underline underline-offset-4"
            >
              Masuk
            </Link>
          </>
        )}
      </p>
    </AuthShell>
  );
}
