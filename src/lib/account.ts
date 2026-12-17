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
export const accountQuery = (userId: string) =>
  queryOptions({
    queryKey: ["account", userId],
    queryFn: async () => {
      const [profile, roles] = await Promise.all([
        supabase.from("profiles").select("email, full_name").eq("id", userId).maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", userId),
      ]);
      if (profile.error) throw new Error(profile.error.message);
      if (roles.error) throw new Error(roles.error.message);
      return {
        email: profile.data?.email ?? "",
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
  if (text.includes("password")) return "Kata sandi tidak memenuhi syarat. Gunakan minimal 8 karakter.";
  if (text.includes("fetch")) return "Tidak dapat terhubung. Periksa koneksi internet Anda.";
  return "Terjadi kesalahan. Silakan coba lagi.";
}
