# JETTYFLOW — bring the existing project in, then Phase 03A (Buyer & Jetty)

## What I found

- This project is still the empty starter: one placeholder page, no backend, no sign-in.
- The PRD assumes the JETTYFLOW project already exists here. It does not yet; it is inside the ZIP you attached. So the ZIP has to be brought in first, unchanged, before Phase 03A can be built on top of it.
- The ZIP was unpacked in a scratch area and only read. None of its code was run and its `.env` was not opened.

What the ZIP contains:

- Sign-in, sign-up, forgot and reset password pages; the first person to sign up becomes Administrator.
- App layout with sidebar and header, and a Beranda (dashboard) page. "Data Master" is in the sidebar but switched off with a "Segera" badge.
- Database design in one setup file: 21 tables, the four roles (admin, coordinator, activity_creator, staff), access rules on every table, audit triggers.
- `buyers` and `jetties` already exist in that design and match the PRD, with one small difference: `jetties.name` is required and defaults to empty text.
- Access rules for both tables already match the PRD: anyone with a role can read, only admin can add or edit, and nobody can delete (no delete permission exists at all). Changes are written to the audit log automatically.

Differences from the PRD that I will resolve as below unless you say otherwise:

| Topic | In the ZIP | PRD | Plan |
|---|---|---|---|
| App name | JettFlow | JETTYFLOW | Rename everywhere |
| Colours | Navy and amber | Green #15803D / #166534 / #F0FDF4, white background | Switch the colour tokens to green; layout, fonts and components stay |
| Time label | "WITA", long date | "WITA (BERAU)", DD-MM-YYYY, 24-hour | Update the one shared time formatter |
| Old backend | Tied to the previous project | — | Not copied; a fresh Lovable Cloud backend is created here |

## Step 1 — Bring the existing project in (no redesign)

1. Enable Lovable Cloud for this project.
2. Recreate the database exactly from the ZIP's setup file as one migration (21 tables, roles, access rules, functions, triggers). You approve it before it runs.
3. Copy the app code from the ZIP: sign-in pages, layout, sidebar, header, dashboard, time helper, account helper, tests, docs, roadmap and project rules.
4. Not copied: `.env`, the old backend id, generated database types, the `drizzle/` bookkeeping and the lockfile. These are regenerated for this project.
5. Check: sign up a first account, confirm it becomes Administrator, and that the dashboard and sidebar work as before.

## Step 2 — Phase 03A: Buyer Management and Jetty Management

Pages:

- `/master/buyers` — Buyer
- `/master/jetties` — Jetty
- Sidebar: "Data Master" becomes active with two entries, Buyer and Jetty. All other "Segera" items stay switched off.

Each page has:

- Header with title, short description and a "Tambah" button (admin only).
- Three summary cards: total, aktif, nonaktif.
- Search (buyer: code or name; jetty: code, number or name), status filter (semua / aktif / nonaktif), and a clear-filter button.
- Table: code, (number for jetty), name, status badge, created date in WITA (BERAU), and an action column for admin (edit, nonaktifkan / aktifkan kembali).
- Add and edit dialogs, and a confirmation dialog before deactivating.
- Loading, empty, success (toast) and error states; works on phone and desktop.

Rules:

- Buyer: code and name required. Jetty: code, number (whole number, 1 or more) and name required.
- Whitespace is trimmed; codes are saved in capitals so "bba" and "BBA" cannot both exist.
- Duplicate code (and duplicate jetty number) is refused with a clear Indonesian message, checked before saving and again by the database.
- Deactivation only sets `is_active = false`. Nothing is ever deleted.
- Non-admin roles see the pages read-only. This is enforced by the existing database access rules, not just by hiding buttons.

Time: dates shown as DD-MM-YYYY HH:mm WITA (BERAU), independent of the device's timezone. "Asia/Makassar" is used only internally and never shown.

Checks before I report done:

- Tests for the validation rules and the WITA (BERAU) date format.
- In the running app as admin: add, edit, deactivate, search and filter on both pages; duplicate code and number are refused.
- As a second account with a read-only role: pages load, no action buttons, and a direct save attempt is refused by the database.
- Dashboard, sidebar and sign-in still work.
- Final implementation report in the PRD's section 14 format. Then I stop and wait for your approval; no next phase starts on its own.

## Not in this phase

User management, settings, activities, ETA, incoming messages, AI reading, review queue, WhatsApp, Daily Activity report, dashboard analytics. The future rules in PRD section 11 (global berthing sequence, CSOF = Cast Off, barge shifting and Gunung tracking) are saved as project notes only.

## Needed from you later

- If the previous project already had accounts or buyer/jetty rows, they are not in the ZIP. After the preview is up I will ask for an export; otherwise we start clean. Old passwords never carry over.

## Technical details

- Schema source: `drizzle/migrations/0000_jettyflow_foundation.sql` from the ZIP, applied through this project's own migration flow. No schema change is needed for Phase 03A; existing policies `buyers/jetties read`, `admin insert`, `admin update` and the `audit_buyers` / `audit_jetties` triggers are reused as they are.
- TanStack package versions stay as pinned in this project (identical to the ZIP). Added packages: `@supabase/supabase-js` only.
- New files: `src/routes/_authenticated/master/buyers.tsx`, `.../master/jetties.tsx`, a shared master-data table/dialog component, `src/lib/master-data.ts` (zod schemas, query options, duplicate-error mapping for Postgres code 23505).
- Changed files: `src/components/app-sidebar.tsx`, `src/lib/wita.ts` (+ test), `src/styles.css` colour tokens, brand and page titles for the rename.
- Data access from the browser client under RLS with TanStack Query; search and status filter kept in the URL.
- Migration ledger kept at `.lovable/migrate-external-project/ledger.json`.
