# Group J — Phase 82: subscription and database foundation

## Audit and scope
- Existing role enum already includes COMPETITION_ADMIN and VENUE_STAFF; no enum changes.
- Existing paid role subscription table only allows VENUE_OWNER and TEAM_MANAGER. Migration 0051 expands the check to COMPETITION_ADMIN.
- Existing activation records, ledger receipts, venue subscriptions and roles are untouched.
- Price catalog stores 1000 AFN Venue Owner, 300 AFN Team Manager, 500 AFN Competition Admin. Existing offers still use legacy pricing until Phase 83; Phase 84 exposes profile settings. Do not edit catalog in production before wiring the pricing service.
- Staff memberships are venue-scoped, one venue per staff account, pending by default, no permissions by default, credential change required. No plaintext credentials in the table. Staff access, permission allowlists, session restrictions and one-time credential expiry are Phase 85–86 work; no route should grant access based on this table alone.
- No automatic backfill or invoices for existing competition admins. Phase 83 must define a non-disruptive cutover, preserving existing competition assignments while enforcing the new policy.
- No mobile or native runtime change. No OTA is necessary for this schema-only phase.

## Verification
Run migrations against a disposable database, then run packages/database/scripts/verify-phase82-db.mjs via the QA Competition Database Smoke workflow. Existing release readiness must pass. Before production migration, confirm current journal is 0050 and take a Neon backup; use the standard Drizzle migrator and verify exact migration history. Verify Render readiness after deploy. Do not mark the phase released without evidence.
