import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { SearchX, type LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

export function EmptyState({
  icon: Icon = SearchX,
  title,
  description,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
}) {
  return (
    <div className="px-4 py-14 text-center">
      <Icon className="mx-auto size-8 text-muted-foreground" aria-hidden="true" />
      <p className="mt-3 font-medium">{title}</p>
      {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

export function PageError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="font-display text-2xl font-semibold">Data gagal dimuat</h1>
      <p className="mt-2 text-sm text-muted-foreground">Periksa koneksi Anda, lalu coba lagi.</p>
      <Button
        className="mt-5"
        onClick={() => {
          void router.invalidate();
          reset();
        }}
      >
        Coba lagi
      </Button>
    </div>
  );
}

export function PageNotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="font-display text-2xl font-semibold">Halaman tidak ditemukan</h1>
      <Button asChild className="mt-5">
        <Link to="/dashboard">Ke beranda</Link>
      </Button>
    </div>
  );
}
