# Phase 102 C — public cache integration (initial slice)
- Venue detail: restore only a fresh matching public snapshot before loading; clear on failure; explicit retry forces a read.
- Public venue updates: render fresh cache on return; following-only feed stays live and scoped to the exact token/filter; pull-to-refresh requests a network read.
- Public competition discovery: coalesce overlapping identical live queries without retaining results or allowing stale visibility. Private discovery remains live.
- Booking availability, venue search inventory, team memberships, player privacy, private social feed, notifications and authorization remain live. No native dependency or DB changes.
- Remaining work: additional directory/detail surfaces and end-to-end verification. This is an initial implementation slice, not a full Group C release.

## Follow-up
- Preserved original feed regression contract and real forced refresh.
- Added exact-account live request coalescing for social feed, following feed, notification list/unread count, and private competition discovery; public competition details, team highlights/posts and non-abortable public player lookups also coalesce. No results retained for these endpoints.
- Home, updates and search remount on token change to prevent cross-session view leakage.
- Abortable directory and player requests, notification writes and booking/inventory reads stay independent and live.
- Remaining: broader UI restoration and verification; live visibility-sensitive data deliberately does not get a warm private snapshot.

## Further integration
- Search restores the fresh exact-query public venue section immediately; private team results are cleared before each live search. Other sections only display after live completion.
- Non-abortable team discovery shares simultaneous exact-token queries. Existing abortable searches retain independent cancellation.
- Venue detail rechecks freshness on focus, using the existing public policy; manual retry forces a read.
- Home's existing account-isolation regression now explicitly requires the stronger session-token key and token guard.
- Protected profile/roster, private feeds and notifications remain live. No persisted private content, no booking inventory TTL. UI-wide navigation optimization remains Group E; cross-device invalidation Group D.
