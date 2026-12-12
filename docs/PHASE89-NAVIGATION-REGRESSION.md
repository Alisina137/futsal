# Phase 89 — Android navigation regression

Follow-up to Phase 88; scope selected as navigation reliability, not a new product feature.

- Reject stale current-route snapshots and discard origins when the native predecessor changes, without clearing completion markers for the same visit.
- Ignore completion targets resolving to the current path and route signed-out stale referee sessions toward login rather than exiting.
- Regression coverage: stale snapshots and predecessors, same-screen completion, signed-out roles, notification/deep-link semantic parents and role authorization.
- Existing form/transaction guards, directory restoration and notification routing are retained. Phase 88 release CI was successful; new release must pass current CI and compatible preview OTA verification.
- No database migration, dependency change, native runtime change or new APK required.
- Physical Android acceptance (hardware Back, gesture, forms, scroll restoration, notification entry and OTA receipt) is owner-device verification; not represented as passed by source tests.
