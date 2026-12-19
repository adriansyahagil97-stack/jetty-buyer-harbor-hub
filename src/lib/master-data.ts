import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

export type MasterKind = "buyer" | "jetty";
export type MasterRow = {
  id: string;
  code: string;
  number: number | null;
  name: string;
  is_active: boolean;
  created_at: string;
};
export type MasterValues = { code: string; number: number | null; name: string; is_active: boolean };
export type MasterFormInput = { code: string; number: string; name: string; is_active: boolean };
export type MasterField = "code" | "number" | "name";
export type FieldErrors = Partial<Record<MasterField, string>>;
export type MasterStatus = "aktif" | "nonaktif";
export type MasterSearch = { q?: string; status?: MasterStatus };

export const MASTER_LABEL: Record<MasterKind, string> = { buyer: "Perusahaan", jetty: "Jetty" };

export function validateMasterSearch(search: Record<string, unknown>): MasterSearch {
  const out: MasterSearch = {};
  const q = search["q"];
  const status = search["status"];
  if (typeof q === "string" && q.trim() !== "") out.q = q.slice(0, 100);
  if (status === "aktif" || status === "nonaktif") out.status = status;
  return out;
}

// Trims, collapses inner spaces, and stores codes in capitals so "bba" and "BBA" are one code.
export function parseMasterForm(
  kind: MasterKind,
  input: MasterFormInput,
): { ok: true; values: MasterValues } | { ok: false; errors: FieldErrors } {
  const label = MASTER_LABEL[kind];
  const errors: FieldErrors = {};
  const code = input.code.trim().replace(/\s+/g, " ").toUpperCase();
  const name = input.name.trim().replace(/\s+/g, " ");
  let number: number | null = null;

  if (code === "") errors.code = `Kode ${label} wajib diisi.`;
  else if (code.length > 20) errors.code = `Kode ${label} maksimal 20 karakter.`;

  if (name === "") errors.name = `Nama ${label} wajib diisi.`;
  else if (name.length > 120) errors.name = `Nama ${label} maksimal 120 karakter.`;

  if (kind === "jetty") {
    const raw = input.number.trim();
    if (raw === "") errors.number = "Nomor Jetty wajib diisi.";
    else if (!/^\d{1,4}$/.test(raw) || Number(raw) < 1)
      errors.number = "Nomor Jetty harus berupa angka bulat 1–9999.";
    else number = Number(raw);
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, values: { code, number, name, is_active: input.is_active } };
}

export function findDuplicates(
  kind: MasterKind,
  rows: MasterRow[],
  values: MasterValues,
  excludeId: string | null,
): FieldErrors {
  const errors: FieldErrors = {};
  const others = rows.filter((row) => row.id !== excludeId);
  if (others.some((row) => row.code.trim().toUpperCase() === values.code))
    errors.code = `Kode ${MASTER_LABEL[kind]} "${values.code}" sudah digunakan.`;
  if (kind === "jetty" && others.some((row) => row.number === values.number))
    errors.number = `Nomor Jetty ${values.number ?? ""} sudah digunakan.`;
  return errors;
}

export function filterMasterRows(rows: MasterRow[], search: MasterSearch): MasterRow[] {
  const needle = (search.q ?? "").trim().toLowerCase();
  return rows.filter((row) => {
    if (search.status === "aktif" && !row.is_active) return false;
    if (search.status === "nonaktif" && row.is_active) return false;
    if (needle === "") return true;
    return (
      row.code.toLowerCase().includes(needle) ||
      row.name.toLowerCase().includes(needle) ||
      (row.number !== null && String(row.number).includes(needle))
    );
  });
}

export class MasterSaveError extends Error {
  field: MasterField | null;
  constructor(message: string, field: MasterField | null = null) {
    super(message);
    this.field = field;
  }
}

// Turns a database refusal into a message the operator can act on.
export function toSaveError(kind: MasterKind, error: { code?: string; message: string }): MasterSaveError {
  const label = MASTER_LABEL[kind];
  if (error.code === "23505") {
    if (error.message.includes("number")) return new MasterSaveError("Nomor Jetty ini sudah digunakan.", "number");
    return new MasterSaveError(`Kode ${label} ini sudah digunakan.`, "code");
  }
  if (error.code === "42501" || error.message.toLowerCase().includes("row-level security"))
    return new MasterSaveError("Anda tidak memiliki izin. Hanya Administrator yang dapat mengubah data ini.");
  if (error.message.toLowerCase().includes("fetch"))
    return new MasterSaveError("Tidak dapat terhubung. Periksa koneksi internet Anda.");
  return new MasterSaveError("Data gagal disimpan. Silakan coba lagi.");
}

const NO_PERMISSION = { code: "42501", message: "row-level security" };

export const masterQuery = (kind: MasterKind) =>
  queryOptions({
    queryKey: ["master", kind],
    queryFn: async (): Promise<MasterRow[]> => {
      if (kind === "buyer") {
        const { data, error } = await supabase
          .from("buyers")
          .select("id, code, name, is_active, created_at")
          .order("code")
          .order("id");
        if (error) throw new Error(error.message);
        return data.map((row) => ({ ...row, number: null }));
      }
      const { data, error } = await supabase
        .from("jetties")
        .select("id, code, number, name, is_active, created_at")
        .order("number")
        .order("id");
      if (error) throw new Error(error.message);
      return data;
    },
  });

// Access rules decide who may write: a non-admin's insert is refused and their update touches no row.
export async function saveMaster(kind: MasterKind, id: string | null, values: MasterValues): Promise<void> {
  const base = { code: values.code, name: values.name, is_active: values.is_active };
  const result =
    kind === "buyer"
      ? id
        ? await supabase.from("buyers").update(base).eq("id", id).select("id")
        : await supabase.from("buyers").insert(base).select("id")
      : id
        ? await supabase.from("jetties").update({ ...base, number: values.number ?? 0 }).eq("id", id).select("id")
        : await supabase.from("jetties").insert({ ...base, number: values.number ?? 0 }).select("id");
  if (result.error) throw toSaveError(kind, result.error);
  if (result.data.length === 0) throw toSaveError(kind, NO_PERMISSION);
}

// Deactivation only flips is_active; master data is never deleted.
export async function setMasterActive(kind: MasterKind, id: string, isActive: boolean): Promise<void> {
  const result = await supabase
    .from(kind === "buyer" ? "buyers" : "jetties")
    .update({ is_active: isActive })
    .eq("id", id)
    .select("id");
  if (result.error) throw toSaveError(kind, result.error);
  if (result.data.length === 0) throw toSaveError(kind, NO_PERMISSION);
}
