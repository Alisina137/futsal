# Phase 9 — Authentication reliability

Preserve stored credentials for transient HTTP, offline, rate-limited and unknown refresh failures; only authoritative invalid/revoked refresh responses clear a session. Single-flight refresh per token, actor generation guards, serialized secure-storage writes, no blind POST retry. Revalidate on foreground and network/server recovery; avoid unconditional token rotation at boot. Existing account suspension overlay and server authorization remain intact.

Verification: pnpm verify:session-recovery; pnpm verify. Device tests: launch during cold start; restore Wi-Fi; foreground; revoked/expired session; suspension; rapid revalidation; sign-out during refresh; account switch. Device acceptance pending. A lost response after successful server refresh rotation can still require sign-in; no replay token grace is introduced in this phase.
