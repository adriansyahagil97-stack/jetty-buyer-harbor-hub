import { describe, expect, it } from "vitest";

import {
  filterMasterRows,
  findDuplicates,
  parseMasterForm,
  toSaveError,
  type MasterRow,
} from "@/lib/master-data";

const row = (over: Partial<MasterRow>): MasterRow => ({
  id: "1",
  code: "BBA",
  number: null,
  name: "Berau Bara Abadi",
  is_active: true,
  created_at: "2026-12-16T16:15:00Z",
  ...over,
});

describe("Perusahaan form", () => {
  it("requires code and name", () => {
    const result = parseMasterForm("buyer", { code: "  ", number: "", name: " ", is_active: true });
    expect(result).toEqual({
      ok: false,
      errors: { code: "Kode Perusahaan wajib diisi.", name: "Nama Perusahaan wajib diisi." },
    });
  });

  it("trims whitespace and stores the code in capitals", () => {
    const result = parseMasterForm("buyer", { code: "  bba ", number: "", name: "  Bara   Berau ", is_active: false });
    expect(result).toEqual({
      ok: true,
      values: { code: "BBA", number: null, name: "Bara Berau", is_active: false },
    });
  });

  it("refuses a code another buyer already uses, but not the record's own code", () => {
    const rows = [row({ id: "1", code: "BBA" })];
    const values = { code: "BBA", number: null, name: "X", is_active: true };
    expect(findDuplicates("buyer", rows, values, null).code).toBe('Kode Perusahaan "BBA" sudah digunakan.');
    expect(findDuplicates("buyer", rows, values, "1")).toEqual({});
  });
});

describe("Jetty form", () => {
  it("requires code, number and name", () => {
    const result = parseMasterForm("jetty", { code: "", number: "", name: "", is_active: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["code", "name", "number"]);
  });

  it("accepts only whole numbers from 1", () => {
    for (const bad of ["0", "1.5", "-2", "dua"]) {
      const result = parseMasterForm("jetty", { code: "J1", number: bad, name: "Jetty 1", is_active: true });
      expect(result.ok).toBe(false);
    }
    const good = parseMasterForm("jetty", { code: "j1", number: " 2 ", name: "Jetty 2", is_active: true });
    expect(good).toEqual({ ok: true, values: { code: "J1", number: 2, name: "Jetty 2", is_active: true } });
  });

  it("refuses a duplicate code and a duplicate number", () => {
    const rows = [row({ id: "1", code: "J1", number: 1, name: "Jetty 1" })];
    const errors = findDuplicates("jetty", rows, { code: "J1", number: 1, name: "Lain", is_active: true }, null);
    expect(errors).toEqual({ code: 'Kode Jetty "J1" sudah digunakan.', number: "Nomor Jetty 1 sudah digunakan." });
  });
});

describe("Search and status filter", () => {
  const rows = [
    row({ id: "1", code: "J1", number: 1, name: "Jetty Utara", is_active: true }),
    row({ id: "2", code: "J2", number: 2, name: "Jetty Selatan", is_active: false }),
  ];

  it("searches by code, number or name", () => {
    expect(filterMasterRows(rows, { q: "j2" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterMasterRows(rows, { q: "utara" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterMasterRows(rows, { q: "2" }).map((r) => r.id)).toEqual(["2"]);
  });

  it("filters active and inactive records", () => {
    expect(filterMasterRows(rows, { status: "aktif" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterMasterRows(rows, { status: "nonaktif" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterMasterRows(rows, {})).toHaveLength(2);
  });
});

describe("Database refusals", () => {
  it("names the duplicated field", () => {
    expect(toSaveError("jetty", { code: "23505", message: 'violates unique constraint "jetties_number_key"' }).field).toBe("number");
    expect(toSaveError("buyer", { code: "23505", message: 'violates unique constraint "buyers_code_key"' }).field).toBe("code");
  });

  it("explains a refusal by the access rules", () => {
    expect(toSaveError("buyer", { code: "42501", message: "new row violates row-level security policy" }).message).toContain(
      "Hanya Administrator",
    );
  });
});
