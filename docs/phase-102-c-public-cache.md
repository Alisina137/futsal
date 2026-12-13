# Phase 102 C — public cache integration (initial slice)
- Venue detail: restore only a fresh matching public snapshot before loading; clear on failure; explicit retry forces a read.
- Public venue updates: render fresh cache on return; following-only feed stays live and scoped to the exact token/filter; pull-to-refresh requests a network read.
- Public competition discovery: coalesce overlapping identical live queries without retaining results or allowing stale visibility. Private discovery remains live.
- Booking availability, venue search inventory, team memberships, player privacy, private social feed, notifications and authorization remain live. No native dependency or DB changes.
- Remaining work: additional directory/detail surfaces and end-to-end verification. This is an initial implementation slice, not a full Group C release.
