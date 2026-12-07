# Group G — Administration and Business

## Baseline audit
Existing admin Phases 1–7 provide a responsive Expo web portal, aggregate analytics, server-paged user details, session revocation, operations cases, receipt ledger, moderation/support, configuration, audit exports and diagnostics. Improve existing modules rather than duplicate screens. Keep approved pricing, manual payment policy, role restrictions and English/Dari/Pashto RTL. No new native runtime or routine Netlify deploy. Merge after CI, use local admin web preview; Render backend deployment must be verified before publishing a compatible OTA.

| Phase | Scope |
|---|---|
| 56 | Dashboard, workspace, navigation, refresh and snapshot correctness |
| 57 | User lifecycle, role eligibility, session security, account management |
| 58 | Operations oversight and Groups E/F integration |
| 59 | Trust, moderation, support and dispute resolution |
| 60 | Plans, entitlement and subscription lifecycle |
| 61 | Ledger, reconciliation and financial reporting |
| 62 | Growth, engagement, revenue and business analytics |
| 63 | Cross-role acceptance, security, integration and release |

## Phase 56
56A audit existing navigation and preserve every section. 56B use one read-only repeatable-read snapshot with sequential aggregate queries; preserve existing metric definitions and bounded periods. 56C correct pending-booking navigation, display last refresh, keep period selection available after failure, compact narrow cards and RTL layout. 56D isolate workspace on account/role change, clear old list data when loading, cancel stale loads, guard confirmed actions and make explicit refresh remount child panels. 56E add source regression gate and disposable PostgreSQL aggregation assertions. Existing finance semantics unchanged; richer metrics deferred to Phase 62. Explicit refresh resets child-local filters/drafts; no automatic destructive changes. Physical browser/mobile visual acceptance and measured performance are separate from CI.
