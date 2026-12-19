# Working rules for JETTYFLOW

The project is developed with Claude Code. GitHub (`adriansyahagil97-stack/jetty-buyer-harbor-hub`) holds the
code, Cloudflare Workers hosts the preview. Lovable is no longer used for development; the production
backend (Supabase on Lovable Cloud, project `vmiouqpxtkzzdpwumdmb`) still runs there.

## Branches and history

- `main` is the production code. Never push to `main` directly. Work goes `feature/<name>` → `dev`;
  `dev` → `main` only through a pull request the owner approves.
- Never force-push and never rewrite history that is already pushed (rebase, amend, squash).
- One feature at a time: when it is done, run the checks below, commit with a clear message, push, and
  confirm the push reached GitHub (`git ls-remote origin <branch>`) before calling it synced.

## Checks before every commit

- `bun run test` (Vitest), `npx tsc --noEmit`, `npx eslint <changed files>`, `bun run build`.
- Database changes: run the local tests in `docs/jettflow/db-tests/README.md` on a throw-away PostgreSQL.
- If a check fails, stop and report it; do not commit around it.

## Database (production is protected)

- Never run a migration, change settings, or write data on the production backend without the owner's
  explicit approval for that specific action. This includes Auth settings and redirect URLs.
- New schema changes are proposed as SQL files in `docs/jettflow/proposed-migrations/`. They must be
  additive, must not delete or rewrite existing rows, and must be safe to run more than once.
- `drizzle/migrations/` is the history of what is already applied: never edit those files.
- The design comes from the original JETTYFLOW foundation (`docs/jettflow/0000_jettyflow_foundation.sql`);
  extend it with new migrations, never recreate or duplicate its tables. Why: the owner requires continuity
  with the earlier project.

## Connection, secrets and generated files

- Do not change the Supabase connection: `.env` and `src/integrations/supabase/*` point to production.
  The preview gets its own values from Cloudflare variables (README.md), not from code changes.
- Never commit secret values (service role keys, passwords, API tokens). `.env` holds only the public URL
  and the publishable key.
- Do not hand-edit files whose header says they are generated (`src/routeTree.gen.ts` is rewritten by the
  router plugin; `src/integrations/supabase/types.ts` is regenerated after a migration is applied).

## Deployment

- Cloudflare Worker `jettyflow-preview` (`wrangler.jsonc`) is the preview, built from `dev`; other branches
  get their own preview URL. No production deployment without the owner's approval.

## Product rules

- All dates and times are formatted through `src/lib/wita.ts` (fixed UTC+8, label "WITA (BERAU)"); never
  format with the device timezone. Why: operations run on Berau local time.
- The interface is in Indonesian.
- Do not invent answers to open owner decisions (for the Daily Activity module: section 7 of
  `docs/jettflow/daily-activity-spec-v2.md`). Keep the documented assumption and list the question.
