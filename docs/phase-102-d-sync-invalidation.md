# Phase 102 D — synchronization and invalidation (first integration)
## Part 10: mutation correctness
- Public category invalidation now covers staff promotions, venue writes, social changes, booking and administrative changes. Unrelated public entries remain available; all current-user private snapshots are still conservatively cleared.
- Epoch changes detach superseded flights immediately. A new request does not join an invalidated flight; old responses cannot repopulate caches. Public mutations notify active subscribers after disk cleanup. Denied/deleted records are removed from memory and disk.
## Parts 11–12: foreground synchronization
- Shared focused-screen hook revalidates on matching successful local mutations, app foreground, connection recovery, and bounded 45s/120s timers. No polling on hidden screens or while offline. No new native runtime or database schema.
- Integrated with public updates feed and venue detail. Equal records reuse references, manual refresh remains available. Private feed, roster, booking inventory, and authorization continue to use live checks, not cached background data.
- This is polling/event-driven eventual refresh, not server push or instant cross-device invalidation. Other surfaces retain existing focus/live policies; broader integrations and end-to-end release evidence are not yet complete.
