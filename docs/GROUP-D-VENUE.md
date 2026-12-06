# Group D — Venue experience and owner operations
Baseline: 8bd5c369b3c1c642d3aa0d726b97c76729abc213. Phase numbering continues after Group C Phase 24.

| Phase | Scope |
|---|---|
| 25 | Public venue experience |
| 26 | Owner overview and action center |
| 27 | Booking lifecycle and attendance |
| 28 | Schedule and timetable operations |
| 29 | Recurring series management |
| 30 | Marketing, media and promotions |
| 31 | Reviews and reputation |
| 32 | Customer management and retention |
| 33 | Analytics and settings |
| 34 | Integration, security and deployment |
| 35 | Physical-device acceptance |

## Phase 25
Retain existing five main venue tabs and all 21 subtabs, media default, deep links, reserve flows, public review eligibility, booking status and single-court policy. Compact hero facts link to Hours, Facilities, Policies and live Slots. Real availability endpoint queried on focus, reconnect and retry; unknown, paused, no scheduled slots, no bookable remaining slots and available snapshots remain distinct. Regular hours are labeled informational, not proof of physical open/closed status; published timetable may override them. Base pricing is not a final quote. Directory results distinguish no matching filtered slots from unavailable online booking; paused cards cannot offer slot preview shortcuts. Gallery viewer honors safe areas, supports failed-image retry and localized loaded count; directory and hero image fallbacks. Valid coordinate directions use Google Maps; public call and WhatsApp remain separate and message is not a confirmed booking. Account-keyed venue content prevents old-account state reuse. Customer timetable now uses network-only availability reads before the dedicated offline snapshot fallback, labels cached and failed day states, validates requested date and prevents starting an elapsed slot. No native, database or API schema changes.

Verify: `pnpm verify:group-d-venue-experience`, existing venue/navigation and booking regression tests and full `pnpm verify`.

Manual Android acceptance (pending): live/paused/full/empty/failure cases, three languages and small-screen layout, gallery retry/safe area, external direction/call/WhatsApp launch, venue and account switches, all 21 subtabs/deep links, date/week/month, offline read-only snapshot and revalidated confirmation. Do not claim device acceptance from web export.

## Phase 26 — Owner Overview and Action Center
Keep Today, Action Center, Performance and the persistent seven-section owner shell. Next confirmed booking and next competition match use calendar data, not simulated arrival/attendance. Pending requests are deduplicated, ordered by start time and flagged within two hours. Pending shortcuts apply real Pending/date filters. Event links open the exact day and matching event only from the scoped calendar response; missing events show an error. Manual booking and block shortcuts prefill the next real unpromoted available slot, or open the calendar if no slot exists; promotions open the existing form. Nothing is created from the dashboard; entitlement, conflict and mutation validation remain server-side. Display subscription deadline, incomplete setup action, last checked time, offline warning and null unknown metrics. Validate calendar and analytics date scope and filter pending by venue. Owner onboarding, analytics, competitions and bookings reads bypass the stale in-memory fallback; foreground and reconnect refresh. Existing 7-day gross booking value is not cash collected. Attendance, review replies and financial ledgers remain future phases. No migration, API schema change or native dependency.
Verify: `pnpm verify:group-d-owner-overview` and full `pnpm verify`. Physical acceptance pending: two-hour boundary, pending/date filter and missing-event navigation, manual/block/promotion prefills, entitlement and offline behavior, foreground refresh, account switch and all three languages.

## Phase 27 — Booking lifecycle and attendance
Add an append-only attendance event table with bounded revision, owner actor, transition, timestamp and reason. UNKNOWN is the default, including historical confirmed bookings; do not derive attendance from elapsed time. Check-in only during the booking, completion explicitly recorded after end, no-show only after end with reason; corrections require reason and retain previous states. Optimistic revision check and booking-row lock protect simultaneous writes. Suspended venues cannot record attendance; existing confirmed bookings can be serviced in subscription continuity mode. Booking status, price, occupancy, series and cancellation policies remain unchanged. Owner-only history; customer sees own state and timestamp, not owner identity or internal reasons. Today queue and editable cancellation reason; pause background list polling during approval/cancellation. New attendance push notifications, dedicated approval audit rows and attendance analytics are not included in this release; existing approval/cancellation notifications are unchanged. Customer attendance is available through their personal reservation panel.
Release: migration 0046 requires explicit fixed Neon target authorization, verified journal prefix and transaction; no global migration. Group C gate accepts the validated new journal. Phase 27 API remains compatible before migration; attendance returns not-ready. Verify QA PostgreSQL, full release, then apply exact migration using Render flag FUTSAL_GROUP_D_MIGRATION=apply-0046, verify /release/group-d (0046), disable flag, only then publish EAS. Physical acceptance pending.

## Phase 28 — Schedule and timetable operations (first implementation)
Network-only owner timetable and calendar reads, scoped error handling, refresh/reconnect and foreground reconciliation, single-flight calendar writes, distinct pending legend and no elapsed available-slot actions. Read-only weekly publication preview for saved and unsaved drafts uses the same occupancy conflict calculation as publication; existing bookings, blocks and competition matches are checked; promotions remain non-blocking. Confirmation is explicit, editor preview is invalidated by draft changes, saved-version publication can check updatedAt. Existing server publication validation remains authoritative. No schema or native changes. Remaining: strengthen transactional cross-operation concurrency, special-schedule impact preview, broader calendar and pricing UX, physical acceptance. Do not equate a clear preview with a guarantee of publication.
