# Phase 103 — global performance completion, first integrated candidate
- A: Team Manager uses its existing live ownership proof and exact cached overview/roster to display matching content during revalidation; write controls continue to depend on canWrite. No bypass of fresh access.
- B/D: Team and competition directories fetch a previous window concurrently (maximum three requests, at most eight pages), commit the complete live result atomically, and restore scroll. Exact account token for team directory; no membership snapshots. Competition public detail displays immediately after live public visibility confirmation while private participation checks continue; writes and registration remain gated.
- B/C: Parallelize team public highlights and profile/membership requests. All private roster and previous public content remain cleared until current live checks; no offline fallback.
- E: Add deterministic bounded concurrency, deduplication, cancellation, ordering and mismatch regression test, run existing full verification and guarded release.
- Scope limits: still live-only authorization, booking, staff, protected detail and admin operations; not a claim of universal cache hits or physical-device performance. Remaining work includes broader role-specific view restoration, public/safe DTO-specific reuse and device evidence. No native or DB changes.

## Follow-up
- Public competition listing preview uses the shared bounded memory cache, exact filter/window key, 30s maximum, mutation epoch, no persistence, no private scopes. Every focus still validates publication live and revokes the preview on failure. Details remain live. Private registration and roster never use public previews.
- Same-token inbox revisits use the existing non-destructive live resume path and clear data on read failure. Venue directory and owner overview suppress automatic refresh spinners without skipping live inventory checks. Updated old competition detail test to require both live-public visibility gating and private registration guards.

## Additional role navigation integration
- Staff tab/date and assigned competition search/tab selections now restore from account-scoped memory-only UI preferences. Staff permission checks still select an allowed tab; private records and active editors are never persisted. Non-secret navigation preferences now support web as well as Android.
- Competition administrator directory and read-only overview use shared Android scroll restoration after live data is ready. Platform Admin parent no longer shows a redundant loading skeleton or remounts a child-owned section; parent-owned datasets are gated on the exact token and query, and token changes remount the workspace. Admin data remains live-only.

- Public competition directory background polls now preserve a previously confirmed exact query without a full loading skeleton, discard the preview on failure, and suppress registration shortcuts until live publication checks complete. Team detail shows only a freshly verified public projection while member-specific checks run; join/follow writes are guarded during loading.
