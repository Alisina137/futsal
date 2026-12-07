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

## Phase 57
57A directory page and count share a read-only repeatable-read snapshot, role predicates match the existing explicit/paid/referee/active claimed-team player model, no automatic role reassignment. Normal User filter describes effective access, not referee-assignment eligibility. 57B account details use a private snapshot, exact SQL session counts, null-safe phone and field-level audit redaction; only existing account-support events expose reason/note. 57C admin writes serialize actor/target rows in stable order, verify live admin grant and reject deleted accounts; session watermark is monotonic. Login creation rechecks active account, verified credential hash and authentication time under the account lock. Issued roles may be removed on the next request but never elevated without token refresh. 57D target-scoped UI, direct detail retry and invalid-action disabling. 57E real disposable database and source regression checks. No changes to role pricing, approved entitlement rules or native runtime. No automatic conflict repair. Physical visual acceptance and production smoke are separate from automated checks.

## Phase 58
58A operational directory, details, duplicate groups and investigation pagination use read-only repeatable-read snapshots; warning counts are based on complete aggregates, not preview caps. 58B Groups E/F oversight shows active team membership, pending joins/invitations, roster/lineup counts and referee report review states, with no direct changes to rosters, official results or assignment authority. 58C investigation writes recheck live administrator authorization inside the transaction, lock targets, preserve single-open-case uniqueness, reject reverse/closed transitions and support expected-update timestamp conflict detection (optional for older clients). 58D target-safe admin screen, independent duplicate results, cleared stale rows/drafts, page recovery, and detail retry. 58E mandatory source checks, disposable PostgreSQL integration assertions and read-only /release/phase-58 deployment smoke. No native or schema changes. Operator and physical device QA remain separate from CI.

## Phase 59
59A repeatable-read moderation, reports, support, campaign and delivery list snapshots; category and search filters. 59B recheck active administrator or user authority before trust mutations, keep report duplicate prevention and terminal report states; add version-aware reviews and ticket updates (optional for old clients). 59C separate public replies from private administrative notes, protect internal notes and staff identities, make ticket histories newest-first paginated with deterministic ordering, preserve existing booking/payment dispute categories and closed-ticket rules; no automatic refunds or source-record rewrites. 59D user-owned report status history and paged tickets, abort stale mobile requests and provide clear public/private action labels in all three locales. 59E disposable database acceptance, mandatory source checks and read-only Phase 59 readiness gate. No migration or native runtime change; physical visual QA remains separate.
