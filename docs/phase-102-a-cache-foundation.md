# Phase 102 A — Global cache audit and foundation

## Inventory and findings
Baseline: e253f6a85b9a. Repository tree: 399 mobile files, 105 TSX route/layout files. Audit covers all mobile route/component sources via the repository-wide executable inventory (see scripts/audit-mobile-cache.mjs); categories are based on inspected implementations and existing live-only policies, not on assuming every route shares a loader.

| Surface | Existing behavior / risk | Migration |
|---|---|---|
| Player Overview | focus clears loaded actor and turns on loading; Activity and Career repeat this; directory keys include active tab/refresh | B |
| Team Manager / Referee / owner / staff / competition control | authorized workspaces, protected roster and licensing; mutable live operations | B, keep auth/live validation |
| Home/feed/search/notifications | mixed read-mostly and viewer-specific data; no cache for follower-only content | C |
| Teams/player/competition detail | membership/privacy may change remotely; TeamDetailExperience clears loaded content during load | C, revalidate access |
| Venue detail and directory | venue read cache exists, but route still clears venue and loading; search cancellation bypasses cache | C |
| Bookings, timetable, attendance, match operations | authoritative server check; dedicated availability/referee offline systems | B/C, never substitute general cache |
| Account/auth/admin | credentials, permissions, suspension and verification must be live | B/C/F |
| Navigation | bounded navigation-view-state and Screen scroll restoration already exist; no need to replace in A | E |

## Shared infrastructure
- Existing API cache remains the single network read-cache entry point, existing AsyncStorage public prefix retained for compatible upgrade. No private persistence.
- Canonical query keys for distinct parameters (repeated/malformed keys keep order), scoped account/token/epoch; no credential stored in keys.
- Memory LRU: 100 entries, 8 MiB estimated serialized budget, 512 KiB per entry; persistent public cap 50, 512 KiB each; stale maximum 15 minutes. Oversize responses still return normally. No new dependency/native runtime.
- Freshness remains endpoint-specific (venues list 5m/detail 2m, competitions list 1m, feed 45s); allowlist unchanged. Authenticated snapshots only for already approved fresh reads, no stale private fallback; live-only routes never return a snapshot.
- getApiReadSnapshot is synchronous for screen migration, apiReadPolicy exposes actual classification, cachedApiRead accepts force for a genuine refresh and deduplicates simultaneous same-key network reads. Persistence writes are serialized but do not block a network response.
- Existing broad mutation and scope invalidation remains conservative until D. Authorization errors never use stale fallback. Request generations reject writes from superseded reads.
- Later groups integrate cached data into actual UI, preserve scroll, and add remote change detection; this release alone does not remove every screen's focus-loading reset.

## Verification
Executable audit inventories all mobile TS/TSX sources and flags focus, destructive loading, fetch, cache and live bypass markers. Runtime tests exercise actual adapter with mocked AsyncStorage and clock, as well as pure cache primitives. Existing release suite must remain green. No DB schema or APK changes.
