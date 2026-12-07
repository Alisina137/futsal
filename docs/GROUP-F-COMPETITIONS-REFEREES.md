# Group F — Competitions and Referees
Group E phases 36–45 are merged. Existing competition directory, public profile, registration, fees, league/group/knockout, organizer scheduling, referee assignment, match center, result review, reports and referee dashboard are the baseline. Improve existing workflows rather than create parallel ones. Preserve all approved UI, translations, role prices and rules unless explicitly approved otherwise. Use main-only merges, disposable PostgreSQL verification, Render release gate and a compatible EAS preview OTA; no routine native rebuild or manual Netlify deployment.
## Proposed implementation sequence
| Phase | Scope |
|---|---|
| 46 | Competition discovery, filters, following and My Competitions |
| 47 | Public competition profiles, media, fixtures and statistics visibility |
| 48 | Organizer competition setup, rules, registration and fee operations |
| 49 | League, group and knockout generation, advancement and standings integrity |
| 50 | Scheduling, calendar conflicts, venue reservations and referee assignment |
| 51 | Referee dashboard, availability, assignments and account eligibility |
| 52 | Match center, clock, events, score entry and report submission |
| 53 | Organizer report review, result correction, discipline, rewards and career synchronization |
| 54 | Cross-role integration, transaction security, performance and deployment |
| 55 | Group F final acceptance and release |
Roadmap may be refined from actual code findings without duplicating existing features. Each phase must preserve prior regressions.
## Phase 46
Live personalized discovery across all three endpoints: active account, active claimed team and current manager/membership. Repeatable-read discovery snapshot covers result page, counts, facets and fallback media; legacy My Competitions also uses one snapshot. Preserve status history policy (private participation may include cancelled registrations, discovery excludes cancelled competitions). No-store My Competitions; scope personalized directory and participation reads by account and screen mode, ignore stale responses, disable duplicate actions and expose independent followed-list retry. Display accumulated list position rather than restarting rank on each page. Offset pages can shift when rankings change; no claim of a cross-request stable snapshot. Existing layout, filters, debounce, quick access, RTL and locales preserved. No database migration or native runtime changes. Physical acceptance and direct production verification remain separate.

## Phase 47
Public detail, match statistics, media list and paginated media check published visibility in a single repeatable-read snapshot. Official statistics exclude rows assigned to teams outside the fixture; existing player public visibility, active account/membership and accepted registration gates remain. Match and media order has stable tie-breakers. Public detail and media requests bypass offline cache; foreground profile polling covers all tabs and clears data on explicit visibility denial. Match route loads are generation-scoped and single-flight. Home media failure has independent retry, media pages refresh on focus/resume, stale or inaccessible shares are revalidated, and follow/registration/share use duplicate-action guards. Preserve historical fixture identities, fee-reference redaction and published cancelled direct-link behavior; current media can remain visible on an already-open screen until refresh, and separate match/profile requests are not one shared snapshot. No migration or native changes. Device acceptance remains pending.

## Phase 48
Serialize registered-team applications, invitations, acceptance, rejection, seeding, withdrawals and owner removals using the existing team advisory lock followed by competition-row lock. Recheck active team/account, current organizer and premium entitlement before writes; retain prior registration-open and invitation response policies. Atomic setup validation, capacity and lifecycle compare-and-set protect concurrent edits. Preserve fee confirmation on re-entry; block changes to the fee amount or competition deletion when confirmed payments/waivers exist. Manual fee status correction remains available to authorized organizers; no payment processor or automatic refunds. Owner UI scopes loaded detail and writes, clears private data on refresh failure, prevents duplicate submissions, displays specific server errors and validates numeric/group limits. Existing offline-team direct registration remains separate; fixture generation and result atomicity are addressed in later phases. No migration/native changes; production and physical acceptance separate.
