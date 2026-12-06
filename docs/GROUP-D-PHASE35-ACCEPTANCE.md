# Group D physical acceptance — Phase 35 (pending)
Use a test venue and explicitly approved test accounts, not real customer records. Record date, Android model/version, installed runtime/channel, update group, API version, language, observed result, pass/fail and evidence. Never paste passwords or session tokens. Do not make test bookings against real customers or delete production data. Repeat each applicable UI case in English, Dari and Pashto, small-screen and system navigation safe area.
| ID | Scenario | Expected |
|---|---|---|
| D35-01 | Venue search and detail, location, contact, gallery | Correct venue and safe area; offline clearly indicated |
| D35-02 | Teams/competitions/venues section separators | Thin separators, Quick Access first on Teams/Competitions, no subtitle |
| D35-03 | Public slot preview, live quote, reconnect | Price and time revalidated; stale/past/unavailable blocked |
| D35-04 | Customer booking then owner request/approval | Both accounts show same status; single reservation |
| D35-05 | Attendance check-in, completion, no-show, correction | Valid transition only; history and customer privacy |
| D35-06 | Timetable publication preview and collision | Occupied slots protected; past/unsaved drafts correct |
| D35-07 | Recurring preview and selected approvals/cancellations | No partial stale updates, exact per-slot price |
| D35-08 | Promotion create/close and post scheduling | Correct discount and status, no private publication |
| D35-09 | Verified review, edit, owner reply, report | Correct scope; no unauthorized write |
| D35-10 | Customer directory, history, loyalty and manual rows | Venue isolation, no false identity grouping |
| D35-11 | Analytics range, attendance/value | Live, explicit definitions, no fabricated revenue |
| D35-12 | Settings dirty draft, two-device conflict, pause | Revalidate before save, old booking terms unchanged |
| D35-13 | Switch accounts, revoke role, offline | No prior private state or stale cache; owner endpoints deny revoked role |
| D35-14 | Notification delivery, retries, restart | No duplicated actions; record actual delivery evidence |
| D35-15 | Production readiness + EAS preview | Exact version and migration 0047; confirm OTA on installed runtime 1.0.0 |
All rows pending until actual physical-device evidence is collected. Automated tests and release verification are supporting evidence, not physical acceptance.

## Evidence collection and verification
Copy `docs/phase35-acceptance-template.json` to a local untracked report outside the repository. Record the device's **individual running update ID**, not its EAS group ID, using Profile → App information → Support → Release diagnostics. Compare with the Android update details in Expo. Use `pnpm verify:phase35 <path-to-report>` to validate evidence completeness (exit 2 until all pass). The validator cannot independently authenticate observations. Do not commit private screenshots or account IDs. All 15 cases require evidence and all three languages for signoff; use approved test data only. No physical results are fabricated.
