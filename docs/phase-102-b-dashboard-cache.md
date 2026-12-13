# Phase 102 B — All role dashboards

## Delivery (parts 4–6)
The cache is memory-only, bounded by Group A, scoped to the exact token and current user, cleared on mutation or auth changes. The dashboard adapter always performs live reads for protected workspaces, coalesces overlapping identical requests and reuses equal result references. It does not persist role data or provide offline fallback. Short-lived read-only snapshots (30s) require a just-completed resource access check (5s) and exact proof object. Booking inventory and player booking reads are not retained. Existing server authorization, referee offline handling and payment/booking concurrency remain authoritative.

| Part | Surface | Warm behavior |
|---|---|---|
| 4 | Player overview | Safe own identity and career summary displayed while live membership, WhatsApp, invitations and matches revalidate. |
| 4 | Player career | Own recent in-memory career snapshot, live validation on focus; failure clears data. |
| 4 | Player activities | Coalesced authorized activity reads and live bookings; private activity data continues to require live validation. |
| 4 | Team Manager | Verify current team ownership via live mine response, restore matching overview read-only, then revalidate roster/overview and permissions. Nested competition/media/roster requests coalesce. |
| 5 | Venue Owner | Existing overview remains mounted; after live status check, read-only recent analytics/competition data can restore; calendar and pending bookings remain live. |
| 5 | Venue Staff | Preserve selected tab/date; fresh access and exact permission scope required before cached reservations, blocks, promotions or analytics; writes disabled until refresh completes; live inventory/payments. |
| 5 | Competition Admin | List remains live; detail warm snapshot requires fresh assignment list and same resource; actions disabled until refreshed. |
| 6 | Referee | Safe own name/completed summary while live assignment read runs; existing fail-closed protected and offline rules preserved. |
| 6 | Platform administration | Web-only, live authorization and current admin API state retained, no private cached snapshot. |

Protected workspaces may show a brief authorization/loading state on return. Full cross-device invalidation, screen-wide navigation state, offline behavior, performance measurements and optimization remain in Groups C–F. No database schema changes or native dependency changes.
