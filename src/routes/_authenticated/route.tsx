import { useSuspenseQuery } from "@tanstack/react-query";
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useLocation,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";

import { AppFooter } from "@/components/app-footer";
import { AppHeader } from "@/components/app-header";
import { AppSidebar } from "@/components/app-sidebar";
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { supabase } from "@/integrations/supabase/client";
import { accountQuery } from "@/lib/account";
import { breadcrumbFor } from "@/lib/navigation";

// Client-only gate: the session lives in the browser, so the server cannot check it.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
    return { user: { id: data.user.id, email: data.user.email ?? "" } };
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(accountQuery(context.user.id)),
  component: AppLayout,
  errorComponent: LayoutError,
  notFoundComponent: LayoutNotFound,
});

function AppLayout() {
  const { user } = Route.useRouteContext();
  const { data: account } = useSuspenseQuery(accountQuery(user.id));
  const { pathname } = useLocation();

  return (
    <SidebarProvider>
      <AppSidebar roles={account.roles} />
      <SidebarInset className="min-w-0">
        <AppHeader
          fullName={account.fullName}
          email={account.email || user.email}
          roles={account.roles}
          trail={breadcrumbFor(pathname)}
        />
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 sm:py-8">
          <Outlet />
        </main>
        <AppFooter />
      </SidebarInset>
    </SidebarProvider>
  );
}

function LayoutError({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-2xl font-semibold">Data akun gagal dimuat</h1>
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
    </div>
  );
}

function LayoutNotFound() {
  return (
    <div className="grid min-h-screen place-items-center px-4">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-2xl font-semibold">Halaman tidak ditemukan</h1>
        <Button asChild className="mt-5">
          <Link to="/dashboard">Ke beranda</Link>
        </Button>
      </div>
    </div>
  );
}
