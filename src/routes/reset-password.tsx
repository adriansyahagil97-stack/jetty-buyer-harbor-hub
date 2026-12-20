import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { AuthShell } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage } from "@/lib/account";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Kata sandi baru — JETTYFLOW" },
      { name: "description", content: "Buat kata sandi baru untuk akun JETTYFLOW Anda." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Kata sandi baru — JETTYFLOW" },
      { property: "og:description", content: "Buat kata sandi baru untuk akun JETTYFLOW Anda." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPasswordPage,
});

type LinkState = "checking" | "ready" | "invalid";

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [linkState, setLinkState] = useState<LinkState>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // The emailed link carries type=recovery; the session it opens is what allows the change.
  useEffect(() => {
    const hash = window.location.hash;
    const failed = hash.includes("error=");
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setLinkState(!failed && data.session ? "ready" : "invalid");
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Kata sandi minimal 8 karakter.");
    if (password !== confirm) return setError("Kedua kata sandi tidak sama.");
    setBusy(true);
    try {
      const { error: failure } = await supabase.auth.updateUser({ password });
      if (failure) return setError(authErrorMessage(failure.message));
      toast.success("Kata sandi berhasil diubah.");
      await navigate({ to: "/dashboard", replace: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell>
      <h1 className="font-display text-3xl font-semibold">Kata sandi baru</h1>
      {linkState === "checking" ? (
        <p className="mt-2 text-sm text-muted-foreground">Memeriksa tautan…</p>
      ) : linkState === "invalid" ? (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Tautan ini tidak berlaku atau sudah kedaluwarsa. Minta tautan baru dari halaman masuk.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link to="/auth" search={{ mode: "lupa" }}>
              Minta tautan baru
            </Link>
          </Button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-muted-foreground">
            Buat kata sandi baru untuk akun Anda.
          </p>
          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="newPassword">Kata sandi baru</Label>
              <Input
                id="newPassword"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                maxLength={72}
              />
              <p className="text-xs text-muted-foreground">Minimal 8 karakter.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirmPassword">Ulangi kata sandi</Label>
              <Input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                maxLength={72}
              />
            </div>
            {error ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Menyimpan…" : "Simpan kata sandi"}
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}
