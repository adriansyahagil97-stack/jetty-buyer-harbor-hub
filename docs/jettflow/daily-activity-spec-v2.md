# JETTYFLOW — Daily Activity module: specification v2

Updates the earlier "Daily Activity Module: Implementation Specification" (items U-1 to U-18) with the owner's confirmed decisions,
and records what the code in this change actually does. The existing project is the source of truth.

## 1. What changed since the first specification

| Topic | v1 (before) | v2 (confirmed decision, as implemented) |
|---|---|---|
| Berthing number | Open: when assigned, own counter or not | Assigned at the first **A/S**; per company, per year and month (WITA); shared by Jetty 1 and 2; own counter table `berthing_sequences`; never reused after cancellation |
| HCI / IDS | Two separate stages | One automatic event `HCI_IDS` = A/S + 5 min, shown as `16:55 HCI & IDS` (see 4.1) |
| Commenced Loading | Manual | Automatic = A/S + 10 min; editable afterwards |
| Gunung | Meaning unknown | Recorded on **Continue Loading**; decided in the field / by Master Loading, never by JETTYFLOW |
| Daily Activity Report | Out of scope (U-13) | Core feature: generated from stored records, ready to copy for WhatsApp |
| Permissions | Proposed | As confirmed, enforced in the database (section 5) |

## 2. Status of the 18 open items

**Answered by the owner and implemented:** U-1 (at A/S), U-2 (separate counter), U-4 (seed BBA 27 / BC 3, never reuse), U-5 (auto, combined line), U-6 (CSOF = Cast Off, stored as `CSOF`), U-7 (reason recorded as free text), U-8 (Gunung on resume, from the field), U-10 (Administrator and Coordinator close; only Administrator reopens), U-11 (creator only on own activity), U-12 (dedicated correction operation with audit), U-13 (report is core), U-15 (only Administrator and Coordinator correct Remark and temperature, audited).

**Taken as proposed in v1 (not contradicted, still open for confirmation):** U-9 downtime and Ongoing/Resolved are derived on screen, not stored. U-16 change history visible to Administrator and Coordinator only (the existing database rule). U-17 and U-18 time and order problems warn but never block. U-14 Jetty is required when creating; barge shifting is not the same thing as moving to the other jetty.

**Still genuinely open** — see section 7.

## 3. Database changes (proposed migration `docs/jettflow/proposed-migrations/0004_daily_activity_module.sql`)

Additive only: nothing is dropped, no existing row is rewritten, `nomination_sequences` is untouched. AGENTS.md says Lovable owns `drizzle/`, so the file lives in `docs/` and is applied through Lovable (`lovable-prompt-migration-0004.md`).

- `activity_events`: new columns `reason` (Stop Loading) and `gunung` (Continue Loading, 1–99); event type `HCI_IDS` added; source `AUTO` added; a trigger stores any new `CAST_OFF` as `CSOF` (rows that already exist are left as they are, and the report reads both as CSOF).
- `berthing_sequences (buyer_id, year, month, last_number)` and `activities.berthing_year`, with a partial unique index that ignores legacy rows (their `berthing_year` is null).
- Functions (all `security definer`, caller checked): `add_activity_event`, `update_activity_event`, `delete_activity_event`, `set_activity_status`, `correct_activity`.
- Tighter privileges: direct insert/update/delete on `activity_events` and direct update of `bg_name`, `status` and berthing columns on `activities` are revoked from `authenticated`; remark/temperature inserts now need edit rights on the activity; update/delete on remarks and temperatures is limited to Administrator and Coordinator and is audited.
- `0004b_seed_december_2026_berthing.sql` seeds the counter (BBA 27, BC 3). Allocation also reads the highest number already stored on `activities` for that company and month, so a number at or below one in use is never handed out.

## 4. Rules as implemented

### 4.1 Berthing number and automatic times
- First `add_activity_event(... 'AS' ...)` on an activity without a berthing code allocates the next number inside the same transaction, takes the month and year from the A/S time **in WITA**, and stores `BBA-12-28` style text (month 2 digits, sequence at least 2 digits). Concurrent allocation uses a per-company-month advisory lock plus the counter row.
- The same call inserts `HCI_IDS` (A/S + 5) and `COMM` (A/S + 10) with source `AUTO`, unless those events already exist. Correcting the A/S time moves AUTO events with it; an event someone has edited by hand becomes `MANUAL` and stays put. **Since migration 0013 (owner decisions P4-4a, 23/24-12-2026):** every event time is stored on a 5-minute step in WITA (A/S rounded up, other events to the nearest step; the typed or reported time is kept in `source_occurred_at`). AUTO HCI & IDS / COMM are recalculated as rounded A/S + 5 / + 10; manual or message-reported ones are not moved. The correction is allowed while the final order A/S → HCI & IDS → COMM stays valid, otherwise it is refused as a whole (`AS_KOREKSI_KONFLIK`) and nothing changes. A message that reports HCI & IDS or COMM replaces the AUTO one in the same row. HCI & IDS can only be recorded after A/S and before COMM. A berthing number is not re-allocated when A/S moves.
- HCI & IDS is stored as **one** event. Rationale: both share one time and print as one line. **Confirmed by the owner on 23-12-2026 (decision P4-4, rule BR-T-11):** one combined event with one time, code `HCI_IDS`, shown as "HCI & IDS", order A/S → HCI & IDS → COMM; never two events.

### 4.2 Stop / Continue Loading
Repeated pairs are allowed. Stop requires a reason (free text, 200 characters). Continue requires a Gunung number 1–99. JETTYFLOW only records it. Downtime, Ongoing/Resolved and the current Gunung are derived from the stored events.

### 4.3 Events that occur once
A/S, HCI & IDS, COMM, COMP, FINAL DRAFT and CSOF can each be recorded once per activity (edit instead of adding a second). ARV and A/S cannot be deleted (ARV starts the record, A/S owns the allocated number); ARV time and BG name change only through the correction operation.

### 4.4 Daily Activity Report
Generated live from stored records by `src/lib/daily-report.ts`, following `docs/jettflow/report-formats.md`:
- Header, BARGE (berthing code), JETTY (current jetty), COB, DATE, SHIFT, TB, BG.
- `*-ARV / A/S / COMM / COMP / FINAL DRAFT / CSOF : hh:mm / dd-mm-yyyy*` from the stored events.
- REMARK: per day (`Sabtu, 19-12-2026`), time-sorted lines built from events (`16:55 HCI & IDS`, `19:00 Stop Loading Barge Shifting`, `19:10 Continue Loading Gunung ke 2`) and stored remarks; a remark that repeats an event line is printed once.
- TEMPERATURE and DRAFT (FWD / MD / AFT, empty draft = `-`) exactly as typed. Parts without data stay empty. Nothing is invented.
- The page shows "Laporan siap dikirim" once ARV, A/S, COMP and CSOF exist and no Stop Loading is open; otherwise "Laporan sementara" with what is missing. A copy button puts the text on the clipboard.

## 5. Permissions (database is the authority; the screens mirror it)

| Action | Administrator | Coordinator | Activity Creator | Staff |
|---|---|---|---|---|
| View | yes | yes | yes | yes |
| Create activity | yes | yes | yes | no |
| Add / edit / delete events, cargo, draft, TB, add remark / temperature | any activity | any activity | own activity (while ACTIVE) | no |
| Mark COMPLETED / CANCELLED | yes | yes | no | no |
| Reopen | yes | no | no | no |
| Correct BG name / ARV time | yes | yes | no | no |
| Correct or delete a Remark / temperature | yes | yes | no | no |
| Change history | yes | yes | no | no |

On a COMPLETED or CANCELLED activity only Administrator and Coordinator may change events.

## 6. Screens
`/activities` (list, filters, search, table on desktop and cards on phones), `/activities/new` (creation form), `/activities/$activityId` (timeline, cargo and draft, remarks and temperatures, report, history). All times are WITA, 24-hour, DD-MM-YYYY. White and green identity kept (existing components and tokens only).

## 7. Still open — needs the owner

1. **The actual report example.** The project only contains the approved template, not the real example report. The report tests use made-up data and check the layout against the template. Please send one real report to turn into an exact-match test.
2. **SHIFT, DATE and Master Jetty name.** The shift hours (1 SIANG / 2 MALAM), which date DATE prints, and where the Master Jetty name comes from are not defined anywhere. Today they are typed on the report page (DATE defaults to the CSOF day) and are not stored.
3. ~~**HCI & IDS as one stored event** versus two stored events printed on one line.~~ **Decided 23-12-2026 (P4-4): one stored event `HCI_IDS` with one time.** Where it is printed in the DAR (header line or REMARK only) is still open (OQ-10).
4. **Month padding** for January–September (`BBA-01-05` assumed) and BC's database name (the code `BC` is assumed to exist in `buyers`).
5. **Gunung required on every Continue Loading**, range 1–99. If a resume sometimes has no Gunung yet, the rule needs relaxing.
6. **Smaller assumptions to confirm:** one of each single event per activity; delete allowed for non-ARV/A/S events; COMPLETED ↔ CANCELLED needs a reopen first; ARV correction does not rewrite `reference_code` or the nomination number; manual override of a berthing number is not provided.
7. **Not built** (outside this stage): moving a barge to the other jetty from the screen, message paste and AI reading, ETA list, Review Queue, automatic "data complete" calculation.
