# Phase 84 — Profile and subscriptions

- Subscription section ahead of detailed account information; all three plans use authoritative live offers, active/pending/expired/cancelled/none states, localized Afghanistan deadlines, and refresh/retry.
- Preserve profile identity, verified-email and referee restrictions, join-team eligibility, dashboard access, navigation shortcuts, privacy and compact sign-out. Keep all existing role capabilities and platform rules.
- Subscription detail: compact price and status summary, payment actions before capability explanations, explicit renewal guidance, no assumed price if server unavailable, focus refresh with cancellation, single in-flight request and stale price protection.
- Platform Admin: live price catalog, per-role validated integer AFN editor, explicit confirmation showing old/new values, compare-and-set transaction under row lock and existing admin authorization/audit. Existing receipts and active periods are not modified; price changes affect future activations/renewals. Initial production pricing is unchanged.
- English, Dari and Pashto including RTL. No new database migration, dependency or native runtime changes. Existing preview runtime 1.1.0.
- Test: price parsing, catalog validation, stale price rejection, synthetic browser confirmation cancellation and responsive bounds, full existing regression, disposable real API and deployment smoke. Physical Android acceptance remains device-side.
