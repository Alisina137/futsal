# Phase 102 E — navigation and rendering optimization
## Part 13: navigation state
- Shared memory-only navigation view keys are collision-safe and isolated by actor/roles/access scope, bounded to 160 entries with read recency. Hook restores on key changes and rejects callbacks from old keys. First-tab defaults and protected routes remain unchanged.
## Part 14: scroll restoration
- Shared Screen saves scroll offsets at drag/momentum end and focus exit, not on each frame. Restoration waits for layout and clamps offsets to current scrollable extent. User drag cancels pending restoration. Existing explicit scroll refs and deep links remain authoritative.
- Read-only Player/Referee/Owner overview screens opt in with live-read readiness; team-manager resource-scoped restoration remains in place. Forms and live match editors retain their existing behavior. Android only, web behavior unchanged.
## Part 15: rendering
- Shared horizontal tab focus avoids repeated identical native scroll calls; explicit animated actions remain.
- Memoize team-manager roster filtering and pending request/invitation calculations. Existing virtualized directory lists and memoized cards remain.
- Tests cover scope, late writes, LRU and scroll bounds; existing regression suite remains mandatory. Physical-device frame/memory measurements and remaining route-level optimization belong to final acceptance. No migration or native runtime change.

- Virtualized team and competition directories now use layout-clamped scroll restoration and save offsets on gesture completion/focus exit rather than every scroll event, while retaining existing filters, pagination and loading guards.
