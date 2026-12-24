import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Suspense } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RoleChange, UserRow } from "@/lib/users-api";

const api = vi.hoisted(() => ({
  setUserRole: vi.fn(),
  users: [] as UserRow[],
  history: [] as RoleChange[],
}));

vi.mock("@/lib/users-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/users-api")>();
  return {
    ...actual,
    usersQuery: () => ({ queryKey: ["users"], queryFn: async () => api.users }),
    roleHistoryQuery: () => ({ queryKey: ["users", "history"], queryFn: async () => api.history }),
    setUserRole: api.setUserRole,
  };
});

import { UsersPage } from "@/components/users/users-page";
import { MANAGED_ROLES, isManagedRole, reasonProblem, userErrorMessage } from "@/lib/users-api";
import { menuFor } from "@/lib/navigation";

const user = (over: Partial<UserRow>): UserRow => ({
  user_id: "u",
  email: "uji@example.test",
  full_name: "[UJI] Akun",
  roles: [],
  email_confirmed: true,
  created_at: "2026-12-24T01:00:00Z",
  last_sign_in_at: null,
  ...over,
});

const admin = user({
  user_id: "a",
  full_name: "[UJI] Admin",
  email: "admin@example.test",
  roles: ["admin"],
});
const fresh = user({ user_id: "n", full_name: "[UJI] Baru", email: "baru@example.test" });
const coordinator = user({
  user_id: "c",
  full_name: "[UJI] Koordinator",
  email: "koor@example.test",
  roles: ["coordinator"],
});
const unconfirmed = user({
  user_id: "x",
  full_name: "[UJI] Belum",
  email: "belum@example.test",
  email_confirmed: false,
});

function renderPage(canAdminister = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Suspense fallback={<p>memuat</p>}>
        <UsersPage canAdminister={canAdminister} />
      </Suspense>
    </QueryClientProvider>,
  );
}

const card = (name: string) => screen.findByRole("listitem", { name: `Akun ${name}` });

beforeEach(() => {
  api.setUserRole.mockReset();
  api.users = [admin, coordinator, fresh, unconfirmed];
  api.history = [];
});

describe("Users & Permissions page", () => {
  it("shows a non-administrator only a notice and asks the database for nothing", () => {
    renderPage(false);
    expect(screen.getByText("Halaman ini hanya untuk Administrator.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Daftar akun" })).toBeNull();
    expect(api.setUserRole).not.toHaveBeenCalled();
  });

  it("lists every account with its roles and flags an unconfirmed email", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "Daftar akun" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    const roles = async (name: string) =>
      within(within(await card(name)).getByRole("group", { name: "Peran saat ini" }));
    expect((await roles("[UJI] Koordinator")).getByText("Coordinator")).toBeTruthy();
    expect((await roles("[UJI] Admin")).getByText("Administrator")).toBeTruthy();
    expect((await roles("[UJI] Baru")).getByText("Tanpa peran")).toBeTruthy();
    expect((await roles("[UJI] Belum")).getByText("Email belum dikonfirmasi")).toBeTruthy();
  });

  it("never offers a button for the Administrator role", async () => {
    renderPage();
    const adminCard = await card("[UJI] Admin");
    expect(within(adminCard).getByText(/tidak dapat diubah atau dicabut/)).toBeTruthy();
    const buttons = within(adminCard)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(buttons).toHaveLength(3);
    expect(buttons.some((label) => label?.includes("Administrator"))).toBe(false);
    expect(screen.queryAllByRole("button", { name: /Administrator untuk/ })).toHaveLength(0);
  });

  it("cannot give a role to an account whose email is not confirmed", async () => {
    renderPage();
    const button = await screen.findByRole("button", {
      name: "Berikan Staff Operasional untuk [UJI] Belum",
    });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });

  it("requires a reason, then gives the role with exactly that reason and shows before and after", async () => {
    api.setUserRole.mockResolvedValue({
      changed: true,
      user_id: "n",
      role: "coordinator",
      roles: ["coordinator"],
    });
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "Berikan Coordinator untuk [UJI] Baru" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("tanpa peran")).toBeTruthy();
    expect(within(dialog).getAllByText("Coordinator").length).toBeGreaterThan(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Berikan peran" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("alasan");
    expect(api.setUserRole).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText("Alasan (wajib)"), {
      target: { value: "  akun uji Coordinator  " },
    });
    // The warning goes away as soon as a reason is typed.
    expect(within(dialog).queryByRole("alert")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Berikan peran" }));
    await waitFor(() =>
      expect(api.setUserRole).toHaveBeenCalledWith(
        "n",
        "coordinator",
        true,
        "  akun uji Coordinator  ",
      ),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("takes a role away with a reason", async () => {
    api.setUserRole.mockResolvedValue({
      changed: true,
      user_id: "c",
      role: "coordinator",
      roles: [],
    });
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "Cabut Coordinator untuk [UJI] Koordinator" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByLabelText("Alasan (wajib)"), {
      target: { value: "uji selesai" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cabut peran" }));
    await waitFor(() =>
      expect(api.setUserRole).toHaveBeenCalledWith("c", "coordinator", false, "uji selesai"),
    );
  });

  it("keeps the dialog open and shows the database refusal in plain words", async () => {
    api.setUserRole.mockRejectedValue(new Error(userErrorMessage("FORBIDDEN")));
    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "Berikan Staff Operasional untuk [UJI] Baru" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.change(within(dialog).getByLabelText("Alasan (wajib)"), {
      target: { value: "akun uji staff" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Berikan peran" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Hanya Administrator yang dapat mengubah peran.",
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("shows the role history: who, whom, before, after, reason and WITA time", async () => {
    api.history = [
      {
        id: "h1",
        created_at: "2026-12-24T05:30:00Z",
        action: "ROLE_GRANT",
        role: "coordinator",
        reason: "akun uji Coordinator",
        roles_before: [],
        roles_after: ["coordinator"],
        target_id: "n",
        target_name: "[UJI] Baru",
        target_email: "baru@example.test",
        actor_id: "a",
        actor_name: "[UJI] Admin",
        actor_email: "admin@example.test",
      },
    ];
    renderPage();
    const history = await screen.findByRole("list", { name: "Riwayat perubahan peran" });
    const item = within(history).getByRole("listitem");
    expect(item.textContent).toContain("Diberikan");
    expect(item.textContent).toContain("[UJI] Baru");
    expect(item.textContent).toContain("Oleh [UJI] Admin");
    expect(item.textContent).toContain("tanpa peran → Coordinator");
    expect(item.textContent).toContain("Alasan: akun uji Coordinator");
    expect(item.textContent).toContain("13:30 WITA");
  });
});

describe("Users & Permissions rules", () => {
  it("manages only Coordinator, Activity Creator and Staff", () => {
    expect([...MANAGED_ROLES]).toEqual(["coordinator", "activity_creator", "staff"]);
    expect(isManagedRole("admin")).toBe(false);
    expect(isManagedRole("staff")).toBe(true);
  });

  it("checks the reason like the database (3 to 300 characters, trimmed)", () => {
    expect(reasonProblem("  ok ")).not.toBeNull();
    expect(reasonProblem("uji")).toBeNull();
    expect(reasonProblem("x".repeat(301))).not.toBeNull();
  });

  it("explains every database refusal", () => {
    for (const code of [
      "FORBIDDEN",
      "ROLE_NOT_ALLOWED",
      "REASON_REQUIRED",
      "REASON_TOO_LONG",
      "USER_NOT_FOUND",
      "USER_NOT_CONFIRMED",
      "LAST_ADMIN",
    ]) {
      expect(userErrorMessage(`ERROR: ${code}`)).not.toContain("Gagal");
    }
  });

  it("links Users & Permissions for the Administrator only", () => {
    const item = (roles: Parameters<typeof menuFor>[0]) =>
      menuFor(roles)
        .flatMap((group) => group.items)
        .find((entry) => entry.label === "Users & Permissions");
    expect(item(["admin"])?.to).toBe("/users");
    expect(item(["coordinator"])).toBeUndefined();
    expect(item(["activity_creator"])).toBeUndefined();
    expect(item(["staff"])).toBeUndefined();
  });
});
