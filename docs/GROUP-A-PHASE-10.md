# Phase 10 — Network/API reliability

For the Render host only, coalesce first-use requests behind a bounded 65-second database-readiness gate. Healthy responses refresh readiness; a long idle period triggers a new gate. Never automatically replay a mutation; respect cancellation before sending. Keep the 12-second ordinary request timeout and safe-read retry policy. Reject malformed successful JSON responses instead of passing null as data. Cancellable queries bypass shared read cache; stale suspension responses cannot affect a different access token. Existing startup banner and booking authority remain unchanged.

Tests: pnpm verify:api-startup; pnpm verify. Physical cold-start and recovery tests pending. Render's real idle delay requires always-on hosting to eliminate.
