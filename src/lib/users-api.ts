import { queryOptions } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";

import { supabase } from "@/integrations/supabase/client";
import type { AppRole } from "@/lib/account";

// Users & Permissions (migration 0016). Every read and change goes through Administrator-only database
// functions; the browser cannot write user_roles directly. The checks below only decide what to show.
const db = supabase as unknown as SupabaseClient;

// The roles this page may give or take away. Administrator is never changed here.
export const MANAGED_ROLES = ["coordinator", "activity_creator", "staff"] as const;
export type ManagedRole = (typeof MANAGED_ROLES)[number];

export const ROLE_DESCRIPTIONS: Record<ManagedRole, string> = {
  coordinator: "Memutuskan Review, membaca riwayat perubahan, mengelola aktivitas.",
  activity_creator:
    "Membuat dan mengisi aktivitas serta memasukkan pesan. Tidak memutuskan Review.",
  staff: "Hanya melihat aktivitas dan laporan.",
};

export const REASON_MIN = 3;
export const REASON_MAX = 300;

export function isManagedRole(role: string): role is ManagedRole {
  return (MANAGED_ROLES as readonly string[]).includes(role);
}

export type UserRow = {
  user_id: string;
  email: string;
  full_name: string;
  roles: AppRole[];
  email_confirmed: boolean;
  created_at: string;
  last_sign_in_at: string | null;
};

export type RoleChange = {
  id: string;
  created_at: string;
  action: "ROLE_GRANT" | "ROLE_REVOKE";
  role: ManagedRole;
  reason: string | null;
  roles_before: AppRole[];
  roles_after: AppRole[];
  target_id: string | null;
  target_name: string;
  target_email: string;
  actor_id: string | null;
  actor_name: string;
  actor_email: string;
};

export type RoleChangeResult = {
  changed: boolean;
  user_id: string;
  role: ManagedRole;
  roles: AppRole[];
  roles_before?: AppRole[];
};

const ERROR_TEXT: Record<string, string> = {
  FORBIDDEN: "Hanya Administrator yang dapat mengubah peran.",
  ROLE_NOT_ALLOWED: "Peran ini tidak dapat diubah dari halaman ini.",
  ACTION_INVALID: "Tindakan tidak dikenal.",
  REASON_REQUIRED: `Tuliskan alasan perubahan (minimal ${REASON_MIN} karakter).`,
  REASON_TOO_LONG: `Alasan terlalu panjang (maksimal ${REASON_MAX} karakter).`,
  USER_NOT_FOUND: "Akun tidak ditemukan.",
  USER_NOT_CONFIRMED:
    "Email akun ini belum dikonfirmasi. Peran baru bisa diberikan setelah dikonfirmasi.",
  LAST_ADMIN: "Administrator terakhir tidak dapat kehilangan aksesnya.",
};

export function userErrorMessage(message: string): string {
  const code = Object.keys(ERROR_TEXT).find((key) => message.includes(key));
  if (code) return ERROR_TEXT[code] ?? message;
  if (message.toLowerCase().includes("fetch"))
    return "Tidak dapat terhubung. Periksa koneksi internet Anda.";
  return `Gagal: ${message}`;
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(userErrorMessage(error.message));
  return data as T;
}

export const usersQuery = () =>
  queryOptions({
    queryKey: ["users"],
    queryFn: () => call<UserRow[]>("admin_list_users").then((rows) => rows ?? []),
  });

export const roleHistoryQuery = () =>
  queryOptions({
    queryKey: ["users", "history"],
    queryFn: () =>
      call<RoleChange[]>("admin_role_history", { p_limit: 50 }).then((rows) => rows ?? []),
  });

export function setUserRole(userId: string, role: ManagedRole, grant: boolean, reason: string) {
  return call<RoleChangeResult>("admin_set_user_role", {
    p_user_id: userId,
    p_role: role,
    p_grant: grant,
    p_reason: reason.trim(),
  });
}

export function reasonProblem(reason: string): string | null {
  const text = reason.trim();
  if (text.length < REASON_MIN)
    return `Tuliskan alasan perubahan (minimal ${REASON_MIN} karakter).`;
  if (text.length > REASON_MAX) return `Alasan terlalu panjang (maksimal ${REASON_MAX} karakter).`;
  return null;
}
