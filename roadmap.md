# JETTYFLOW roadmap

Each step starts only after the owner approves it.

- [x] 1. Bring existing work in: backend on, plan + report formats saved, database design recreated unchanged (21 tables). Old backend held no data; starting clean.
- [ ] 2. Sign-in (email + password, sign-up, forgot/reset), first Administrator assigned by the owner (no automatic admin on sign-up, security fix), app layout (Indonesian, WITA) — built; signed-in flow with a real account still to be confirmed by the owner.
- [ ] 3A. Data Master: Buyer and Jetty pages — built and checked with simulated data; live check (admin save, read-only role refused by the database) waits for the owner to sign up and approve role testing.
- [ ] 3B. User management, Settings.
- [ ] 4. Activities list + detail, manual create/edit, nomination numbers, tests.
- [ ] 5. Incoming messages: paste + AI reading.
- [ ] 6. Matching rules with tests, ETA list, pending data, Review Queue.
- [ ] 7. Dashboard, Audit Log viewer.
- [ ] 8. PRD test scenarios 1, 2, 3, 5, 6, 9, 10, 11.
- [ ] 9. Later: Daily Activity + short berthing report, then WhatsApp intake.

## Waiting on the owner
- "JETTYFLOW — Final working version, December 2026" (docs/jettflow/jettyflow-final-working-version.md) arrived cut off in section 5. Once complete, fit its additions into the steps above: per-jetty history and search, event status (Ongoing / Resolved / Needs Review), resume time and downtime, barge shifting and Gunung tracking. Any database addition needs approval first.

## Owner instructions for testing
- Never create, modify or delete user accounts or data in the live backend for testing. Role/sign-in checks need the owner's approval first.
- Ask the owner whether the previous project held accounts or Buyer/Jetty rows to import.
- First Administrator: after the owner signs up and confirms their email, assign the Administrator role to their account on their instruction.
- Activities phase: cargo, draft survey, jetty move and gap-fill can be saved only by the activity's creator or a Coordinator; design the message flow around that.
