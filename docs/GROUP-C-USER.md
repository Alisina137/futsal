# Group C — Normal user experience

## Phase 19
Preserve social composer, moments and real feed. Account-keyed Home prevents old actor state from displaying after switching; generation guards latest responses; avoid re-fetch loop caused by loadedOnce state. One-time local account-scoped guide, real venue/reservation shortcuts. Tonight shortcut is completed in Phase 21. Device checks pending.

## Phase 20
Profile section jumps, account-check result feedback, sign-out confirmation, guide replay, and privacy/account help routed to existing real support workflow. Existing email/role eligibility and security remain authoritative. This is not self-service account deletion or export. Device acceptance pending.

## Phase 21
Unified search screen uses existing venue, team and public competition search APIs (up to 12 previews per category, not exhaustive pagination). Partial failures independently displayed. Recent submitted searches and saved venue filter preset are local to each account/device; restore always uses today's date. Tonight shortcut uses Kabul default province, evening, available-only, server results, no GPS permission. Preserve original directory filtering, map and role boundaries. No fabricated availability.

## Phase 22
Book again opens a future weekly occurrence in the existing venue slots UI; selection and live confirmation remain mandatory. Confirmed reservation sharing excludes notes, account IDs and private contact details. Google Calendar uses an explicitly tapped external event template with venue name and interval only. Receipt displays server-returned price, status and reference. Optional server quote checks reject price/duration changes for new clients; deployed API must be updated before publishing OTA. Ambiguous transport response preserves idempotency key and note in the mounted screen; process termination still requires checking My Reserves. Existing saved time and cancellation slot watch remain available. No recurring-series automation or DB migration introduced; recurring bookings require distinct policy, series conflict handling and a dedicated implementation. No native dependency. Device and real API smoke tests pending.

## Phase 20B — Privacy and data management
Password-confirmed account snapshot export, active session list and global revocation, links to existing privacy controls, and verified-email deletion requests through the real support queue. Deletion requests are blocked by active reservations, paid subscriptions, venue/team ownership and administrator roles. Requests are reviewed by operators; this is not automated account erasure. Operator must recheck obligations and define retention policy before fulfilment. Snapshot is bounded (500 rows per section, explicit truncation notice); media and full operational records require support. No migration or native dependency. Production/device validation pending.

Privacy operations use a dedicated per-account password attempt rate limit. Refresh rotation uses a database compare-and-swap with the prior hash, unrevoked state and unexpired session; a racing refresh cannot restore a revoked session. Extra paid team entitlements are checked before deletion requests. Booking notes are excluded from the snapshot because venue operators may have authored them.

## Phase 22B — Recurring reservations
Daily/weekly finite series (2–30 occurrences, same venue-local start time, inclusive end date). Each occurrence uses live availability and price, timetable/notice/advance-window rules. Preview lists conflicts and requires explicit confirmation of every quote. Atomic insertion under the existing area advisory lock; actor/key replay rejects changed payloads. Pending approval remains per occurrence. Player and venue owner can view a series, cancel one occurrence or atomically cancel all pending/confirmed future occurrences. Owners approve individual pending occurrences. Existing notifications and slot-watches fire per changed occurrence. No automatic renewals, payment collection or refunds. Migration 0045 must be applied before API rollout and OTA. Actual PostgreSQL concurrency and Android acceptance still require live testing.
