import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type AppRole = Database["public"]["Enums"]["app_role"];

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Administrator",
  coordinator: "Coordinator",
  activity_creator: "Activity Creator",
  staff: "Staff Operasional",
};

// The signed-in person's own profile and roles; access rules let everyone read their own rows.
// The e-mail address comes from the login session: the API does not hand out profiles.email
// (migration 0017), and the session holds the signed-in person's own address anyway.
export const accountQuery = (userId: string) =>
  queryOptions({
    queryKey: ["account", userId],
    queryFn: async () => {
      const [profile, roles, session] = await Promise.all([
        supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", userId),
        supabase.auth.getSession(),
      ]);
      if (profile.error) throw new Error(profile.error.message);
      if (roles.error) throw new Error(roles.error.message);
      const sessionUser = session.data.session?.user;
      return {
        email: sessionUser?.id === userId ? (sessionUser.email ?? "") : "",
        fullName: profile.data?.full_name ?? "",
        roles: roles.data.map((row) => row.role),
      };
    },
  });

export function authErrorMessage(message: string): string {
  const text = message.toLowerCase();
  if (text.includes("invalid login credentials")) return "Email atau kata sandi salah.";
  if (text.includes("email not confirmed"))
    return "Email belum dikonfirmasi. Buka tautan konfirmasi di kotak masuk Anda.";
  if (text.includes("already registered")) return "Email ini sudah terdaftar. Silakan masuk.";
  if (text.includes("rate limit") || text.includes("security purposes"))
    return "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.";
  if (text.includes("password"))
    return "Kata sandi tidak memenuhi syarat. Gunakan minimal 8 karakter.";
  if (text.includes("fetch")) return "Tidak dapat terhubung. Periksa koneksi internet Anda.";
  return "Terjadi kesalahan. Silakan coba lagi.";
}
